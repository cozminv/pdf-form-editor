/**
 * Comb text-field helpers for PDF generation.
 *
 * AcroForm comb fields (/Ff bit 25 + /MaxLen) need:
 *   - a positive font size in /DA (not "0 Tf" autosize),
 *   - /MaxLen on each widget annotation (pypdf reads the widget, not the parent),
 *   - /DoNotScroll for predictable layout (PDF 1.7 §12.7.4.3),
 *   - baked /AP streams with per-character positioning (pdf-lib layoutCombedText).
 *
 * Without baked appearances, NeedAppearances-only PDFs often show blank comb
 * cells in Chrome and in the backend fill service (pypdf skips comb layout when
 * font size is 0).
 */

import { PDFName, PDFNumber, TextAlignment } from 'pdf-lib';
import {
  DEFAULT_TEXT_FIELD_FONT_SIZE_PT,
  TEXT_FIELD_LINE_LEADING_RATIO,
} from '../pages/PdfFormEditor/utils/textFieldLayout.js';

/**
 * @param {object} spec
 * @returns {boolean}
 */
export function isCombTextFieldSpec(spec) {
  return !!spec?.comb && typeof spec.max_length === 'number' && spec.max_length > 0;
}

/**
 * Derive a positive font size (pt) for comb fields when the spec omits one.
 *
 * @param {object} spec
 * @param {number} heightPt  — user-facing field height (before border inset)
 * @returns {number}
 */
export function resolveCombFontSizePt(spec, heightPt) {
  const fromSpec = spec?.font_size;
  if (typeof fromSpec === 'number' && fromSpec > 0) return fromSpec;

  const h = typeof heightPt === 'number' && heightPt > 0 ? heightPt : 20;
  const derived = h / TEXT_FIELD_LINE_LEADING_RATIO;
  return Math.max(8, Math.round(Math.min(derived, h * 0.75) * 10) / 10);
}

/**
 * Copy /MaxLen onto the field dict and every widget so downstream fillers
 * (pypdf) can compute comb cell width from the widget annotation.
 *
 * @param {import('pdf-lib').PDFTextField} field
 * @param {number} maxLength
 */
export function syncMaxLenToWidgets(field, maxLength) {
  const maxLenObj = PDFNumber.of(maxLength);
  field.acroField.dict.set(PDFName.of('MaxLen'), maxLenObj);
  for (const widget of field.acroField.getWidgets()) {
    widget.dict.set(PDFName.of('MaxLen'), maxLenObj);
  }
}

/**
 * Configure comb flags, /DA font size, widget MaxLen, and bake appearance streams.
 *
 * Call after addToPage() so /DA exists. Requires an embedded PDFFont for AP generation.
 *
 * @param {import('pdf-lib').PDFTextField} field
 * @param {object} spec
 * @param {{ height: number }} geo  — fieldGeometry() result (user height)
 * @param {import('pdf-lib').PDFFont} font
 * @param {import('pdf-lib').PDFForm} form
 */
export function finalizeCombTextField(field, spec, geo, font, form) {
  if (!isCombTextFieldSpec(spec)) return;

  const maxLen = spec.max_length;
  const fontSize = resolveCombFontSizePt(spec, geo.height);

  field.setMaxLength(maxLen);
  if (!field.isCombed()) {
    field.enableCombing();
  }
  field.disableScrolling();
  field.setAlignment(TextAlignment.Left);
  field.setFontSize(fontSize);
  syncMaxLenToWidgets(field, maxLen);

  // Bake comb-aware /AP (one glyph per cell). Mark clean so a later global
  // updateFieldAppearances pass does not overwrite with a non-comb layout.
  field.defaultUpdateAppearances(font);
  form.markFieldAsClean(field.ref);
}

/**
 * When analyzing, infer a display font size for comb fields that use /Helv 0 Tf.
 *
 * @param {object} spec — field spec from analyzePdf (mutated in place)
 */
export function enrichCombFieldSpecFromLayout(spec) {
  if (!spec?.comb || spec.font_size > 0) return;
  const h = typeof spec.height === 'number' && spec.height > 0 ? spec.height : 20;
  spec.font_size = resolveCombFontSizePt(spec, h);
}
