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
from pypdf.generic import ArrayObject, NameObject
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
    """Walk widget annotations on every page and return FieldSpec dicts."""
    height_by_page = {p["page_number"]: p["height_pt"] for p in pages}
    fields: list[dict] = []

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

            fields.append(spec)

    return fields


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

    logger.info(
        "[PDF_FORM_EDITOR] analyze: %d pages, %d existing fields",
        len(pages),
        len(fields),
    )
    return {"pages": pages, "fields": fields}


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
        output_bytes = _drop_widget_appearance_streams(wrapper.read())
        output = BytesIO()
        output.write(output_bytes)
        output.seek(0)
    except Exception as exc:
        logger.error("[PDF_FORM_EDITOR] generate failed: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate PDF with form fields.",
        )

    filename = (file.filename or "document").rsplit(".", 1)[0] + ".with-fields.pdf"
    logger.info(
        "[PDF_FORM_EDITOR] generate: %d fields embedded",
        len(field_objects),
    )
    return StreamingResponse(
        output,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
