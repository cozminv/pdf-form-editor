"""
PDF Form Editor — standalone FastAPI application.

Exposes two stateless endpoints under /api/v1/pdf-form-editor:
  POST /analyze  — extract page dimensions and existing AcroForm fields from a PDF
  POST /generate — embed form fields into a PDF and stream the result back
"""

import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from pdf_form_editor import router as pdf_form_editor_router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s — %(message)s",
)

app = FastAPI(
    title="PDF Form Editor",
    description="Standalone PDF form field editor API",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# ---------------------------------------------------------------------------
# CORS — allow the origins that need to call this API:
#   • the PDF Form Editor frontend (same container, proxied)
#   • the main VOT frontend (for PdfFormTemplatesPage.analyzePdf cross-call)
# In dev the main frontend runs on localhost:3000; in prod it is controlled
# by the CORS_ORIGINS environment variable.
# ---------------------------------------------------------------------------
_raw_origins = os.getenv(
    "CORS_ORIGINS",
    "https://localhost:3000,http://localhost:3000,https://localhost:3001,http://localhost:3001",
)
cors_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

app.include_router(pdf_form_editor_router, prefix="/api/v1/pdf-form-editor")


@app.get("/health", tags=["health"])
async def health() -> dict:
    return {"status": "ok", "service": "pdf-form-editor"}
