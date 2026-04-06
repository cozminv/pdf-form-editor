/**
 * PDF standard 14 Type 1 fonts (ISO 32000): built into PDF viewers, no embedding.
 * Values are BaseFont / DA names used by PyPDFForm and the generate post-processor.
 */

/** @type {{ value: string, spacingLabel: string }[]} */
export const STANDARD_PDF_FONT_OPTIONS = [
  { value: 'Helvetica', spacingLabel: 'proportional' },
  { value: 'Helvetica-Bold', spacingLabel: 'proportional' },
  { value: 'Helvetica-Oblique', spacingLabel: 'proportional' },
  { value: 'Helvetica-BoldOblique', spacingLabel: 'proportional' },
  { value: 'Times-Roman', spacingLabel: 'proportional' },
  { value: 'Times-Bold', spacingLabel: 'proportional' },
  { value: 'Times-Italic', spacingLabel: 'proportional' },
  { value: 'Times-BoldItalic', spacingLabel: 'proportional' },
  { value: 'Courier', spacingLabel: 'monospace' },
  { value: 'Courier-Bold', spacingLabel: 'monospace' },
  { value: 'Courier-Oblique', spacingLabel: 'monospace' },
  { value: 'Courier-BoldOblique', spacingLabel: 'monospace' },
  { value: 'Symbol', spacingLabel: 'symbol font' },
  { value: 'ZapfDingbats', spacingLabel: 'symbol font' },
];

const CANONICAL_VALUES = new Set(STANDARD_PDF_FONT_OPTIONS.map((o) => o.value));

/**
 * Common short names in /DA strings (e.g. Adobe Helv, TiRo, Cour) → canonical BaseFont label.
 */
export const PDF_FONT_ALIASES_TO_CANONICAL = {
  Helv: 'Helvetica',
  HeBo: 'Helvetica-Bold',
  HeOb: 'Helvetica-Oblique',
  HeBO: 'Helvetica-BoldOblique',
  TiRo: 'Times-Roman',
  TiBo: 'Times-Bold',
  TiIt: 'Times-Italic',
  TiBI: 'Times-BoldItalic',
  Cour: 'Courier',
  CoBo: 'Courier-Bold',
  CoOb: 'Courier-Oblique',
  CoBO: 'Courier-BoldOblique',
  Symbol: 'Symbol',
  ZaDb: 'ZapfDingbats',
};

/**
 * Non-empty font face string from the field spec, or null if unset / whitespace-only.
 * @param {unknown} font
 * @returns {string | null}
 */
export function explicitPdfFontFace(font) {
  if (font == null) return null;
  const s = typeof font === 'string' ? font.trim() : String(font).trim();
  return s === '' ? null : s;
}

/**
 * @param {string | undefined | null} font
 * @returns {string | undefined} Canonical standard font value, or undefined if absent / non-standard
 */
export function canonicalStandardPdfFont(font) {
  const face = explicitPdfFontFace(font);
  if (face == null) return undefined;

  if (CANONICAL_VALUES.has(face)) return face;

  // Case-insensitive match (PDF tools vary in casing)
  const byLower = face.toLowerCase();
  for (const v of CANONICAL_VALUES) {
    if (v.toLowerCase() === byLower) return v;
  }

  const hyphenFromComma = face.replace(/,/g, '-');
  const mapped =
    PDF_FONT_ALIASES_TO_CANONICAL[face]
    ?? PDF_FONT_ALIASES_TO_CANONICAL[hyphenFromComma];
  if (mapped) return mapped;

  // e.g. "helvetica,bold" → try Helvetica-Bold
  const commaHyphen = face.replace(/,/g, '-');
  if (commaHyphen !== face && CANONICAL_VALUES.has(commaHyphen)) return commaHyphen;
  for (const v of CANONICAL_VALUES) {
    if (v.toLowerCase() === commaHyphen.toLowerCase()) return v;
  }

  return undefined;
}

/**
 * @param {string | undefined | null} font
 * @returns {boolean}
 */
export function isNonStandardPdfFontInField(font) {
  return explicitPdfFontFace(font) != null && canonicalStandardPdfFont(font) === undefined;
}
