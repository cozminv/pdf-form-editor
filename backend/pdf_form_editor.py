"""
PDF Form Editor API Endpoints

Provides two stateless endpoints:
  POST /analyze  — upload a PDF, receive page dimensions + existing field specs
  POST /generate — upload a PDF + field definitions, receive a new PDF with
                   all specified form fields embedded

All coordinates are in PDF points (origin = bottom-left of page).
"""

import json
import logging
from io import BytesIO
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from pypdf import PdfReader, PdfWriter
from pypdf.generic import (
    ArrayObject,
    DictionaryObject,
    FloatObject,
    NameObject,
    NumberObject,
    create_string_object,
)
from PyPDFForm import Fields, PdfWrapper

logger = logging.getLogger(__name__)


def _patch_pypdfform_bulk_watermarks() -> None:
    """
    Fix a PyPDFForm bug where bulk_watermarks reuses a single BytesIO buffer
    across all pages without truncating it.

    The original code does:
        watermark = BytesIO()           # created once, outside the page loop
        for i, page in ...:
            watermark.seek(0)           # resets cursor but does NOT truncate
            watermark.flush()           # no-op on BytesIO
            canvas = Canvas(watermark, ...)
            canvas.save()               # writes new PDF starting at position 0
            watermark.seek(0)
            result.append(watermark.read())  # reads to end-of-buffer, which
                                              # still contains stale bytes from
                                              # the previous (longer) page render

    When the PDF for page N is smaller than the one for page N-1, the tail of
    page N-1's bytes remain in the buffer.  pypdf parses the corrupted stream
    and finds ghost widget annotations from earlier renders, producing duplicate
    fields in the output (588 specs → 1217 widgets, ~2× inflated file size).

    Fix: create a fresh BytesIO() inside the loop so each page gets a clean
    buffer.  This is patched on the base Widget class once; all concrete widget
    subclasses inherit the corrected method.
    """
    from reportlab.pdfgen.canvas import Canvas as RLCanvas
    from PyPDFForm.widgets.base import Widget as _BaseWidget

    if getattr(_patch_pypdfform_bulk_watermarks, "_applied", False):
        return

    @staticmethod  # type: ignore[misc]
    def _fixed_bulk_watermarks(widgets, stream):
        result = []
        pdf = PdfReader(BytesIO(stream))

        widgets_by_page: dict = {}
        for widget in widgets:
            widgets_by_page.setdefault(widget.page_number, []).append(widget)

        for i, page in enumerate(pdf.pages):
            page_num = i + 1
            if page_num not in widgets_by_page:
                result.append(b"")
                continue

            watermark = BytesIO()  # fresh buffer per page — this is the fix
            canvas = RLCanvas(
                watermark,
                pagesize=(float(page.mediabox[2]), float(page.mediabox[3])),
            )
            for widget in widgets_by_page[page_num]:
                getattr(widget, "_required_handler")(canvas)
                widget.canvas_operations(canvas)
            canvas.showPage()
            canvas.save()
            watermark.seek(0)
            result.append(watermark.read())

        return result

    _BaseWidget.bulk_watermarks = _fixed_bulk_watermarks  # type: ignore[method-assign]
    _patch_pypdfform_bulk_watermarks._applied = True  # type: ignore[attr-defined]
    logger.info("[PDF_FORM_EDITOR] Applied bulk_watermarks BytesIO fix to PyPDFForm.widgets.base.Widget")


_patch_pypdfform_bulk_watermarks()


router = APIRouter()

# ---------------------------------------------------------------------------
# Allowed upload types
# ---------------------------------------------------------------------------

ALLOWED_PDF_MIME_TYPES = {"application/pdf", "application/x-pdf"}
MAX_PDF_SIZE_BYTES = 50 * 1024 * 1024  # 50 MB


# ---------------------------------------------------------------------------
# Field type mapping: PDF /FT → editor widget_type
# ---------------------------------------------------------------------------

_PDF_FT_MAP = {
    "/Tx": "text",
    "/Ch": "dropdown",
}


def _widget_type_from_annot(annot: dict) -> str:
    ft = str(annot.get("/FT", ""))
    if ft in _PDF_FT_MAP:
        return _PDF_FT_MAP[ft]
    if ft == "/Btn":
        flags = annot.get("/Ff", 0)
        flags = int(flags) if flags is not None else 0
        if flags & (1 << 15):  # PDF radio-button flag
            return "radio"
        return "checkbox"
    if ft == "/Sig":
        return "signature"
    return "text"


# ---------------------------------------------------------------------------
# Appearance / style extraction helpers
# ---------------------------------------------------------------------------

def _parse_default_appearance(da_raw: Any) -> dict:
    """
    Parse a PDF Default Appearance string (/DA) into font name, font size,
    and font color.

    The /DA value is a PDF content-stream token sequence, e.g.:
        /Helv 8 Tf 0 0 0 rg
        /Arial,Bold 10 Tf 0.2 0.2 0.2 rg
        /Helv 0 Tf 0 g           ← size 0 means "auto"; gray color

    Operators we care about:
        Tf  — <font-name> <font-size> Tf
        rg  — <r> <g> <b> rg       (DeviceRGB, values 0–1)
        g   — <gray> g             (DeviceGray, value 0–1)
        RG  — <r> <g> <b> RG       (stroke RGB, occasionally used)
    """
    result: dict = {}
    if da_raw is None:
        return result

    # pypdf may return bytes, NameObject, or str
    if isinstance(da_raw, bytes):
        da_str = da_raw.decode("latin-1", errors="replace")
    else:
        da_str = str(da_raw)

    tokens = da_str.strip().split()
    for i, tok in enumerate(tokens):
        if tok == "Tf" and i >= 2:
            font_name = tokens[i - 2].lstrip("/")
            try:
                font_size = float(tokens[i - 1])
                if font_name:
                    result["font"] = font_name
                if font_size > 0:  # 0 means auto-size — omit so PyPDFForm picks
                    result["font_size"] = font_size
            except ValueError:
                pass
        elif tok in ("rg", "RG") and i >= 3:
            try:
                result["font_color"] = [
                    float(tokens[i - 3]),
                    float(tokens[i - 2]),
                    float(tokens[i - 1]),
                ]
            except ValueError:
                pass
        elif tok == "g" and i >= 1:
            try:
                gray = float(tokens[i - 1])
                result["font_color"] = [gray, gray, gray]
            except ValueError:
                pass

    return result


def _parse_mk(mk_raw: Any) -> dict:
    """
    Extract background color and border color from a /MK (Mark) dict.

    /MK is an optional dictionary on widget annotations:
        /BG — background color as a PDF array, e.g. [1 1 1] (white) or [0.9]
        /BC — border color array, same format
    """
    result: dict = {}
    if mk_raw is None:
        return result
    try:
        mk = mk_raw.get_object() if hasattr(mk_raw, "get_object") else mk_raw

        def _color_array(key: str) -> list[float] | None:
            raw = mk.get(key)
            if raw is None:
                return None
            try:
                arr = [float(v) for v in raw]
            except (TypeError, ValueError):
                return None
            if len(arr) == 3:
                return arr
            if len(arr) == 1:
                return [arr[0], arr[0], arr[0]]
            if len(arr) == 4:  # CMYK — convert to approximate RGB
                c, m, y, k = arr
                return [
                    round((1 - c) * (1 - k), 4),
                    round((1 - m) * (1 - k), 4),
                    round((1 - y) * (1 - k), 4),
                ]
            return None

        bg = _color_array("/BG")
        if bg is not None:
            result["bg_color"] = bg
        bc = _color_array("/BC")
        if bc is not None:
            result["border_color"] = bc
    except Exception:
        pass
    return result


def _parse_bs(bs_raw: Any) -> dict:
    """
    Extract border width from a /BS (Border Style) dict.

    /BS keys we care about:
        /W — border width in points (float)
    """
    result: dict = {}
    if bs_raw is None:
        return result
    try:
        bs = bs_raw.get_object() if hasattr(bs_raw, "get_object") else bs_raw
        w = bs.get("/W")
        if w is not None:
            result["border_width"] = float(w)
    except Exception:
        pass
    return result


# ---------------------------------------------------------------------------
# Page dimension extraction
# ---------------------------------------------------------------------------

def _extract_page_dims(reader: PdfReader) -> list[dict]:
    pages = []
    for i, page in enumerate(reader.pages, start=1):
        mb = page.mediabox
        pages.append(
            {
                "page_number": i,
                "width_pt": float(mb[2]),
                "height_pt": float(mb[3]),
            }
        )
    return pages


# ---------------------------------------------------------------------------
# Existing AcroForm field extraction
# ---------------------------------------------------------------------------

def _extract_existing_fields(reader: PdfReader, pages: list[dict]) -> list[dict]:
    """Walk widget annotations on every page and return FieldSpec dicts.

    Style properties are extracted from each widget's PDF dictionary so that
    a generate round-trip reproduces the original field appearance:
      - /DA  → font, font_size, font_color  (Default Appearance stream)
      - /Q   → alignment
      - /MaxLen → max_length
      - /Ff  → multiline, comb (text fields); handled separately for buttons
      - /MK  → bg_color, border_color  (appearance characteristics)
      - /BS  → border_width  (border style)

    The AcroForm-level /DA (inherited default) is used as a fallback when the
    widget itself does not carry its own /DA entry.
    """
    height_by_page = {p["page_number"]: p["height_pt"] for p in pages}
    fields: list[dict] = []

    # Resolve the AcroForm-level /DA for inheritance fallback
    acroform_da: dict = {}
    try:
        root = reader.trailer["/Root"]
        acroform_raw = root.get("/AcroForm")
        if acroform_raw is not None:
            acroform = acroform_raw.get_object() if hasattr(acroform_raw, "get_object") else acroform_raw
            acroform_da = _parse_default_appearance(acroform.get("/DA"))
    except Exception:
        pass

    for page_num, page in enumerate(reader.pages, start=1):
        annots = page.get("/Annots")
        if not annots:
            continue

        for annot_ref in annots:
            try:
                annot = annot_ref.get_object() if hasattr(annot_ref, "get_object") else annot_ref
            except Exception:
                continue

            if str(annot.get("/Subtype", "")) != "/Widget":
                continue

            name_raw = annot.get("/T")
            rect_raw = annot.get("/Rect")
            if name_raw is None or rect_raw is None:
                continue

            try:
                x1, y1, x2, y2 = (float(v) for v in rect_raw)
            except (TypeError, ValueError):
                continue

            x = min(x1, x2)
            y = min(y1, y2)
            width = abs(x2 - x1)
            height = abs(y2 - y1)
            widget_type = _widget_type_from_annot(annot)

            # Strip PDF string delimiters if present
            name = str(name_raw)
            for delim in ("(", ")", "/"):
                name = name.strip(delim)

            spec: dict[str, Any] = {
                "widget_type": widget_type,
                "name": name,
                "page_number": page_num,
                "x": round(x, 3),
                "y": round(y, 3),
            }

            if widget_type in ("text", "dropdown", "image", "signature"):
                spec["width"] = round(width, 3)
                spec["height"] = round(height, 3)
            elif widget_type in ("checkbox", "radio"):
                spec["size"] = round(min(width, height), 3)

            # --- Appearance / style ---

            # /DA: widget-level takes precedence; fall back to AcroForm-level
            da = _parse_default_appearance(annot.get("/DA"))
            merged_da = {**acroform_da, **da}
            if "font" in merged_da:
                spec["font"] = merged_da["font"]
            if "font_size" in merged_da:
                spec["font_size"] = merged_da["font_size"]
            if "font_color" in merged_da:
                spec["font_color"] = merged_da["font_color"]

            # /Q — text quadding / alignment (0=left, 1=center, 2=right)
            q = annot.get("/Q")
            if q is not None:
                try:
                    spec["alignment"] = int(q)
                except (TypeError, ValueError):
                    pass

            # /Ff — field flags
            ff = annot.get("/Ff")
            if ff is not None:
                try:
                    flags = int(ff)
                    if widget_type == "text":
                        if flags & (1 << 12):  # bit 13: Multiline
                            spec["multiline"] = True
                        if flags & (1 << 24):  # bit 25: Comb
                            spec["comb"] = True
                except (TypeError, ValueError):
                    pass

            # /MaxLen — max character length for text fields
            if widget_type == "text":
                maxlen = annot.get("/MaxLen")
                if maxlen is not None:
                    try:
                        spec["max_length"] = int(maxlen)
                    except (TypeError, ValueError):
                        pass

            # /MK — appearance characteristics (bg_color, border_color)
            mk = _parse_mk(annot.get("/MK"))
            spec.update(mk)

            # /BS — border style (border_width)
            bs = _parse_bs(annot.get("/BS"))
            spec.update(bs)

            fields.append(spec)

    return fields


# ---------------------------------------------------------------------------
# Document style inference
# ---------------------------------------------------------------------------

def _derive_document_style(fields: list[dict]) -> dict:
    """
    Infer the dominant visual style from existing text/dropdown fields.

    Returned as `document_style` in the /analyze response so the frontend
    can seed new-field defaults with the same style as the document's
    existing fields, ensuring visual consistency.

    Each attribute uses the most common (modal) value across all text/
    dropdown fields.  Background, border color and border width are only
    included when a majority of fields carry that attribute (i.e. the
    document intentionally uses it rather than relying on viewer defaults).
    """
    from collections import Counter

    text_fields = [f for f in fields if f.get("widget_type") in ("text", "dropdown")]
    if not text_fields:
        return {}

    style: dict = {}
    n = len(text_fields)

    # ── Always-present attributes (present on virtually every text field) ──────

    fonts = [f["font"] for f in text_fields if "font" in f]
    if fonts:
        style["font"] = Counter(fonts).most_common(1)[0][0]

    sizes = [round(f["font_size"], 1) for f in text_fields if "font_size" in f]
    if sizes:
        style["font_size"] = Counter(sizes).most_common(1)[0][0]

    colors = [tuple(round(c, 4) for c in f["font_color"]) for f in text_fields if "font_color" in f]
    if colors:
        style["font_color"] = list(Counter(colors).most_common(1)[0][0])

    alignments = [f["alignment"] for f in text_fields if "alignment" in f]
    if alignments:
        style["alignment"] = Counter(alignments).most_common(1)[0][0]

    # ── Majority-gated attributes (/MK → bg/border colors, /BS → border width)
    #
    # These come from optional PDF dictionary entries.  We only include them
    # when more than half the text fields carry them so that a document whose
    # fields have no explicit background or border does not seed new fields
    # with a spurious colour.  The test PDF (all /Helv 0 Tf, no /MK, no /BS)
    # correctly produces a document_style with none of these keys.
    bg_colors = [tuple(round(c, 4) for c in f["bg_color"]) for f in text_fields if "bg_color" in f]
    if len(bg_colors) > n / 2:
        style["bg_color"] = list(Counter(bg_colors).most_common(1)[0][0])

    bc_colors = [tuple(round(c, 4) for c in f["border_color"]) for f in text_fields if "border_color" in f]
    if len(bc_colors) > n / 2:
        style["border_color"] = list(Counter(bc_colors).most_common(1)[0][0])

    bws = [round(f["border_width"], 2) for f in text_fields if "border_width" in f]
    if len(bws) > n / 2:
        style["border_width"] = Counter(bws).most_common(1)[0][0]

    return style


# ---------------------------------------------------------------------------
# Field builder — JSON spec → PyPDFForm Fields object
# ---------------------------------------------------------------------------

def _color(value: Any) -> tuple[float, ...] | None:
    if not isinstance(value, list) or len(value) != 3:
        return None
    return tuple(float(c) for c in value)


def _opt(raw: dict, key: str, cast=None) -> Any:
    val = raw.get(key)
    return (cast(val) if cast is not None else val) if val is not None else None


def _build_field(spec: dict, idx: int) -> Any:
    wt = spec.get("widget_type", "text").lower()
    name = spec["name"]
    page = int(spec["page_number"])

    if wt == "text":
        return Fields.TextField(
            name=name,
            page_number=page,
            x=float(spec["x"]),
            y=float(spec["y"]),
            required=_opt(spec, "required", bool),
            tooltip=_opt(spec, "tooltip", str),
            width=_opt(spec, "width", float),
            height=_opt(spec, "height", float),
            max_length=_opt(spec, "max_length", int),
            comb=_opt(spec, "comb", bool),
            font=_opt(spec, "font", str),
            font_size=_opt(spec, "font_size", float),
            font_color=_color(spec.get("font_color")),
            bg_color=_color(spec.get("bg_color")),
            border_color=_color(spec.get("border_color")),
            border_width=_opt(spec, "border_width", float),
            alignment=_opt(spec, "alignment", int),
            multiline=_opt(spec, "multiline", bool),
        )
    if wt == "checkbox":
        return Fields.CheckBoxField(
            name=name,
            page_number=page,
            x=float(spec["x"]),
            y=float(spec["y"]),
            required=_opt(spec, "required", bool),
            tooltip=_opt(spec, "tooltip", str),
            size=_opt(spec, "size", float),
            button_style=_opt(spec, "button_style", str),
            tick_color=_color(spec.get("tick_color")),
            bg_color=_color(spec.get("bg_color")),
            border_color=_color(spec.get("border_color")),
            border_width=_opt(spec, "border_width", float),
        )
    if wt == "dropdown":
        options_raw = spec.get("options")
        options = None
        if options_raw:
            options = [tuple(o) if isinstance(o, list) and len(o) == 2 else str(o) for o in options_raw]
        return Fields.DropdownField(
            name=name,
            page_number=page,
            x=float(spec["x"]),
            y=float(spec["y"]),
            required=_opt(spec, "required", bool),
            tooltip=_opt(spec, "tooltip", str),
            options=options,
            width=_opt(spec, "width", float),
            height=_opt(spec, "height", float),
            font=_opt(spec, "font", str),
            font_size=_opt(spec, "font_size", float),
            font_color=_color(spec.get("font_color")),
            bg_color=_color(spec.get("bg_color")),
            border_color=_color(spec.get("border_color")),
            border_width=_opt(spec, "border_width", float),
        )
    if wt == "radio":
        x_list = spec.get("x", [])
        y_list = spec.get("y", [])
        if not isinstance(x_list, list):
            x_list = [float(x_list)]
        if not isinstance(y_list, list):
            y_list = [float(y_list)]
        return Fields.RadioGroup(
            name=name,
            page_number=page,
            x=[float(v) for v in x_list],
            y=[float(v) for v in y_list],
            required=_opt(spec, "required", bool),
            tooltip=_opt(spec, "tooltip", str),
            size=_opt(spec, "size", float),
            button_style=_opt(spec, "button_style", str),
            shape=_opt(spec, "shape", str),
            tick_color=_color(spec.get("tick_color")),
            bg_color=_color(spec.get("bg_color")),
            border_color=_color(spec.get("border_color")),
            border_width=_opt(spec, "border_width", float),
        )
    if wt == "image":
        return Fields.ImageField(
            name=name,
            page_number=page,
            x=float(spec["x"]),
            y=float(spec["y"]),
            required=_opt(spec, "required", bool),
            tooltip=_opt(spec, "tooltip", str),
            width=_opt(spec, "width", float),
            height=_opt(spec, "height", float),
        )
    if wt == "signature":
        return Fields.SignatureField(
            name=name,
            page_number=page,
            x=float(spec["x"]),
            y=float(spec["y"]),
            required=_opt(spec, "required", bool),
            tooltip=_opt(spec, "tooltip", str),
            width=_opt(spec, "width", float),
            height=_opt(spec, "height", float),
        )
    raise ValueError(f"Field #{idx}: unsupported widget_type '{wt}'")


# ---------------------------------------------------------------------------
# Validation helper
# ---------------------------------------------------------------------------

async def _read_validated_pdf(file: UploadFile) -> bytes:
    content_type = file.content_type or ""
    if content_type not in ALLOWED_PDF_MIME_TYPES and not file.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF files are accepted",
        )
    pdf_bytes = await file.read()
    if len(pdf_bytes) > MAX_PDF_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"PDF exceeds the maximum allowed size of {MAX_PDF_SIZE_BYTES // (1024*1024)} MB",
        )
    if not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file does not appear to be a valid PDF",
        )
    return pdf_bytes



# ---------------------------------------------------------------------------
# Field style post-processor
# ---------------------------------------------------------------------------

def _apply_field_styles_from_specs(output_bytes: bytes, field_specs: list[dict]) -> bytes:
    """
    Overwrite style-related PDF dictionary entries on every widget annotation
    with the exact values from the field specs.

    PyPDFForm hardcodes its own appearance defaults (blue background, 1pt
    border, 12pt font) for every new field regardless of the arguments
    passed.  This step runs after bulk_create_fields and replaces those
    defaults with the correct values sourced from the field specs.

    Entries handled per widget:
        /DA  — Default Appearance string (font, size, color)
        /Q   — text alignment
        /MK  — appearance characteristics (background/border colors)
        /BS  — border style (border width)

    If the spec does not carry a given property (e.g. the original field had
    no background color), the entry PyPDFForm added is deleted so the viewer
    uses its own neutral default instead of PyPDFForm's blue highlight.

    For ``font``: when absent or empty, the widget-level ``/DA`` entry is
    removed so default appearance is inherited (e.g. from AcroForm ``/DA``).
    """
    spec_by_name: dict[str, dict] = {s["name"]: s for s in field_specs}

    reader = PdfReader(BytesIO(output_bytes))
    writer = PdfWriter()
    writer.append(reader)

    for page in writer.pages:
        annots = page.get("/Annots")
        if not annots:
            continue
        for ref in annots:
            try:
                a = ref.get_object()
            except Exception:
                continue
            if str(a.get("/Subtype", "")) != "/Widget":
                continue
            name_raw = a.get("/T")
            if name_raw is None:
                continue
            name = str(name_raw).strip("()/")

            spec = spec_by_name.get(name)
            if spec is None:
                continue

            wt = spec.get("widget_type", "text")

            # /DA — Default Appearance (text and dropdown only)
            if wt in ("text", "dropdown"):
                explicit_font = spec.get("font")
                if explicit_font not in (None, ""):
                    font = str(explicit_font)
                    font_size = spec.get("font_size", 0)  # 0 = auto-fit; preserve it
                    fc = spec.get("font_color") or [0, 0, 0]
                    da_str = f"/{font} {font_size} Tf {fc[0]} {fc[1]} {fc[2]} rg"
                    a[NameObject("/DA")] = create_string_object(da_str)
                else:
                    # Inherit default appearance from AcroForm (or viewer defaults)
                    if NameObject("/DA") in a:
                        del a[NameObject("/DA")]
                    elif "/DA" in a:
                        del a["/DA"]

            # /Q — text alignment
            if wt == "text" and "alignment" in spec:
                a[NameObject("/Q")] = NumberObject(int(spec["alignment"]))

            # /MK — background + border colors
            has_bg = "bg_color" in spec
            has_bc = "border_color" in spec
            if has_bg or has_bc:
                mk = DictionaryObject()
                if has_bg:
                    mk[NameObject("/BG")] = ArrayObject(
                        [FloatObject(v) for v in spec["bg_color"]]
                    )
                if has_bc:
                    mk[NameObject("/BC")] = ArrayObject(
                        [FloatObject(v) for v in spec["border_color"]]
                    )
                a[NameObject("/MK")] = mk
            elif "/MK" in a:
                del a[NameObject("/MK")]

            # /BS — border width
            bw = spec.get("border_width")
            if bw is not None:
                bs = DictionaryObject()
                bs[NameObject("/W")] = FloatObject(bw)
                a[NameObject("/BS")] = bs
            elif "/BS" in a:
                del a[NameObject("/BS")]

    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# AcroForm strip helper
# ---------------------------------------------------------------------------

def _drop_widget_appearance_streams(pdf_bytes: bytes) -> bytes:
    """
    Remove /AP (appearance stream) entries from every widget annotation, garbage-
    collect the now-orphaned AP stream objects, and set /NeedAppearances=True.

    PyPDFForm's bulk_create_fields generates a pre-rendered appearance stream
    for every field (one PDF stream object per field).  Removing the /AP key
    from each widget dict makes those stream objects unreferenced, but they
    still occupy space until explicitly garbage-collected.

    pypdf's compress_identical_objects(remove_orphans=True) walks the object
    graph from the document root and discards every object that is no longer
    reachable — eliminating all orphaned AP streams in one pass.
    """
    reader = PdfReader(BytesIO(pdf_bytes))
    writer = PdfWriter()
    writer.append(reader)

    # Remove /AP references from every widget annotation
    for page in writer.pages:
        annots = page.get("/Annots")
        if not annots:
            continue
        for annot_ref in annots:
            try:
                annot = annot_ref.get_object()
            except Exception:
                continue
            if str(annot.get("/Subtype", "")) != "/Widget":
                continue
            if "/AP" in annot:
                del annot["/AP"]

    writer.set_need_appearances_writer(True)

    # Garbage-collect orphaned AP stream objects so they don't waste space
    writer.compress_identical_objects(remove_identicals=True, remove_orphans=True)

    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _strip_acroform_fields(pdf_bytes: bytes) -> bytes:
    """
    Return a copy of the PDF with all existing AcroForm widget annotations
    and field entries removed.

    This must be called before bulk_create_fields when the source PDF already
    contains form fields.  Without stripping, PyPDFForm appends the new fields
    on top of the originals, which:
      - doubles every field (original + recreated copy)
      - embeds PyPDFForm's font resources alongside the original fonts
    Both effects inflate the output size by ~3x and cause the new fields to
    render with PyPDFForm's default styling instead of the template's styling.
    """
    reader = PdfReader(BytesIO(pdf_bytes))
    writer = PdfWriter()
    writer.append(reader)

    # Remove all /Widget annotations from every page
    writer.remove_annotations("/Widget")

    # Clear the /Fields array in /AcroForm so no orphaned field references remain
    root = writer._root_object
    if "/AcroForm" in root:
        acroform = root["/AcroForm"].get_object()
        if "/Fields" in acroform:
            acroform[NameObject("/Fields")] = ArrayObject()

    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post(
    "/analyze",
    summary="Analyze a PDF — return page dimensions and existing form fields",
)
async def analyze_pdf(
    file: UploadFile = File(..., description="PDF file to analyze"),
):
    """
    Upload a PDF and receive:
    - pages: list of {page_number, width_pt, height_pt}
    - fields: list of existing AcroForm field specs in PDF coordinates
    """
    pdf_bytes = await _read_validated_pdf(file)

    try:
        reader = PdfReader(BytesIO(pdf_bytes))
        pages = _extract_page_dims(reader)
        fields = _extract_existing_fields(reader, pages)
    except Exception as exc:
        logger.error("[PDF_FORM_EDITOR] analyze failed: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Failed to parse PDF. The file may be encrypted or corrupted.",
        )

    document_style = _derive_document_style(fields)
    logger.info(
        "[PDF_FORM_EDITOR] analyze: %d pages, %d existing fields, document_style=%s",
        len(pages),
        len(fields),
        document_style,
    )
    return {"pages": pages, "fields": fields, "document_style": document_style}


@router.post(
    "/generate",
    summary="Embed form fields into a PDF and return the result",
    response_class=StreamingResponse,
)
async def generate_pdf(
    file: UploadFile = File(..., description="Source PDF file"),
    fields: str = Form(..., description="JSON array of field definition objects"),
):
    """
    Upload a PDF together with a JSON array of field definitions.
    Returns the PDF with all specified AcroForm fields embedded.

    All coordinates are in PDF points (bottom-left origin).
    """
    pdf_bytes = await _read_validated_pdf(file)

    try:
        field_specs: list[dict] = json.loads(fields)
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid JSON in 'fields' parameter: {exc}",
        )

    if not isinstance(field_specs, list):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="'fields' must be a JSON array",
        )

    # Build PyPDFForm field objects
    field_objects = []
    for idx, spec in enumerate(field_specs, start=1):
        try:
            field_objects.append(_build_field(spec, idx))
        except (KeyError, ValueError, TypeError) as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            )

    try:
        # Strip any pre-existing form fields before creating the new ones.
        # Without this, bulk_create_fields appends on top of existing fields,
        # duplicating every field and inflating file size ~3x.
        clean_pdf_bytes = _strip_acroform_fields(pdf_bytes)
        wrapper = PdfWrapper(clean_pdf_bytes)
        wrapper.bulk_create_fields(field_objects)
        output_bytes = wrapper.read()
        # Override PyPDFForm's hardcoded defaults with the correct styles from
        # the field specs before stripping appearance streams.
        output_bytes = _apply_field_styles_from_specs(output_bytes, field_specs)
        output_bytes = _drop_widget_appearance_streams(output_bytes)
        output = BytesIO()
        output.write(output_bytes)
        output.seek(0)
    except Exception as exc:
        logger.error("[PDF_FORM_EDITOR] generate failed: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate PDF with form fields.",
        )

    filename = (file.filename or "document").rsplit(".", 1)[0] + ".pdf"
    logger.info(
        "[PDF_FORM_EDITOR] generate: %d fields embedded",
        len(field_objects),
    )
    return StreamingResponse(
        output,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
