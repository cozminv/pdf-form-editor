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
from collections import Counter
from io import BytesIO
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from pypdf import PdfReader
from PyPDFForm import Fields, PdfWrapper

logger = logging.getLogger(__name__)


def _patch_pypdfform_watermark_widget_clone() -> None:
    """
    Work around PyPDFForm watermark._clone_page_widgets: it assumes every /Annots
    entry resolves to a dict. Null or dangling refs make get_object() return None,
    then get_widget_key calls .items() on None.

    Upstream should handle this (see chinapandaman/PyPDFForm). Until then we only
    skip null-reference cases and log them at WARNING; unexpected widget parsing
    failures are re-raised so the request still fails loudly.
    """
    try:
        from PyPDFForm import watermark as ppdf_watermark
        from PyPDFForm.constants import Annots
        from PyPDFForm.patterns import get_widget_key
        from pypdf.errors import LimitReachedError
        from pypdf.generic import DictionaryObject
    except ImportError:
        return

    if getattr(ppdf_watermark._clone_page_widgets, "_vot_null_annot_safe", False):
        return

    def _safe_clone_page_widgets(writer, page, keys):
        cloned_widgets = []
        for idx, annot in enumerate(page.get(Annots, []) or []):
            wobj = None
            try:
                wobj = annot.get_object() if hasattr(annot, "get_object") else annot
            except Exception as exc:
                logger.warning(
                    "[PDF_FORM_EDITOR] Skipping /Annots[%s]: could not resolve object (%s)",
                    idx,
                    exc,
                )
                continue
            if wobj is None:
                logger.warning(
                    "[PDF_FORM_EDITOR] Skipping /Annots[%s]: null or missing indirect object",
                    idx,
                )
                continue
            if not isinstance(wobj, (dict, DictionaryObject)):
                logger.warning(
                    "[PDF_FORM_EDITOR] Skipping /Annots[%s]: expected widget dict, got %s",
                    idx,
                    type(wobj).__name__,
                )
                continue
            try:
                key = get_widget_key(wobj, False)
            except Exception as exc:
                logger.error(
                    "[PDF_FORM_EDITOR] Unexpected widget-key failure for /Annots[%s]",
                    idx,
                    exc_info=True,
                )
                raise
            if keys is None or key in keys:
                try:
                    cloned_widgets.append(annot.clone(writer))
                except LimitReachedError as exc:
                    logger.warning(
                        "[PDF_FORM_EDITOR] Skipping /Annots[%s]: self-referential widget clone failed (%s)",
                        idx,
                        exc,
                    )
                    continue
        return cloned_widgets

    _safe_clone_page_widgets._vot_null_annot_safe = True  # type: ignore[attr-defined]
    ppdf_watermark._clone_page_widgets = _safe_clone_page_widgets


_patch_pypdfform_watermark_widget_clone()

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


def _count_fields_by_name(pdf_bytes: bytes) -> Counter[str]:
    reader = PdfReader(BytesIO(pdf_bytes))
    pages = _extract_page_dims(reader)
    fields = _extract_existing_fields(reader, pages)
    return Counter(str(field["name"]) for field in fields if field.get("name"))


def _verify_generated_fields_present(
    source_pdf_bytes: bytes,
    output_pdf_bytes: bytes,
    requested_field_names: list[str],
) -> None:
    source_counts = _count_fields_by_name(source_pdf_bytes)
    output_counts = _count_fields_by_name(output_pdf_bytes)
    requested_counts = Counter(name for name in requested_field_names if name)

    missing_fields = [
        name
        for name, requested_count in requested_counts.items()
        if output_counts.get(name, 0) < source_counts.get(name, 0) + requested_count
    ]
    if missing_fields:
        logger.error(
            "[PDF_FORM_EDITOR] Generated PDF is missing requested fields: %s",
            ", ".join(sorted(missing_fields)),
        )
        raise RuntimeError("Generated PDF is missing requested form fields")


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

    requested_field_names = [field.name for field in field_objects]

    try:
        wrapper = PdfWrapper(pdf_bytes)
        wrapper.bulk_create_fields(field_objects)
        output_bytes = wrapper.read()
        _verify_generated_fields_present(pdf_bytes, output_bytes, requested_field_names)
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
