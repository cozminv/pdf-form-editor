/**
 * Helpers for text field height vs. approximate line counts (PDF points).
 * PDF AcroForm has no "rows" key; visual capacity follows font size + box height.
 */

/** Default line count for new / empty height (single-line box). */
export const DEFAULT_MULTILINE_TARGET_LINES = 1;

/** Default font size (pt) when the field / document has no font_size yet. */
export const DEFAULT_TEXT_FIELD_FONT_SIZE_PT = 12;

/** Leading multiplier: em-height to vertical line spacing in pt (browser-ish). */
export const TEXT_FIELD_LINE_LEADING_RATIO = 1.35;

/** Document-level default before the built-in 12pt fallback. */
export function resolveDocumentDefaultFontSizePt(documentStyle = {}) {
  const fromDoc = documentStyle?.font_size;
  if (typeof fromDoc === 'number' && fromDoc > 0) return fromDoc;
  return DEFAULT_TEXT_FIELD_FONT_SIZE_PT;
}

/** True when the field spec stores its own font size (not inheriting document/default). */
export function hasExplicitTextFieldFontSize(field) {
  return typeof field?.font_size === 'number' && field.font_size > 0;
}

/**
 * Approximate field height (pt) to fit `lineCount` lines at `fontSizePt`.
 */
export function suggestedTextFieldHeightPt(fontSizePt, lineCount) {
  const fs = typeof fontSizePt === 'number' && fontSizePt > 0 ? fontSizePt : DEFAULT_TEXT_FIELD_FONT_SIZE_PT;
  const n = typeof lineCount === 'number' && lineCount >= 1 ? Math.floor(lineCount) : 1;
  const raw = fs * n * TEXT_FIELD_LINE_LEADING_RATIO;
  return Math.max(Math.round(raw * 10) / 10, fs * TEXT_FIELD_LINE_LEADING_RATIO);
}

/**
 * Effective font size from a field object (and optional document-level default).
 */
export function resolveTextFieldFontSizePt(field, documentStyle = {}) {
  if (hasExplicitTextFieldFontSize(field)) return field.font_size;
  return resolveDocumentDefaultFontSizePt(documentStyle);
}

/**
 * Approximate how many lines fit in the current box height (inverse of suggestedTextFieldHeightPt).
 * Used to keep "Target lines" aligned with the drawn rectangle after select/resize.
 */
export function estimatedLineCountFromHeightPt(heightPt, fontSizePt) {
  const fs =
    typeof fontSizePt === 'number' && fontSizePt > 0
      ? fontSizePt
      : DEFAULT_TEXT_FIELD_FONT_SIZE_PT;
  const h = typeof heightPt === 'number' && heightPt > 0 ? heightPt : 0;
  if (h <= 0) return DEFAULT_MULTILINE_TARGET_LINES;
  const lineH = fs * TEXT_FIELD_LINE_LEADING_RATIO;
  const n = Math.round(h / lineH);
  return Math.min(50, Math.max(1, n));
}
