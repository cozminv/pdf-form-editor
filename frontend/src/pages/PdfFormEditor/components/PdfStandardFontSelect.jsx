import React, { useMemo } from 'react';
import { inputStyle } from './FieldPropertyInputs';
import {
  STANDARD_PDF_FONT_OPTIONS,
  canonicalStandardPdfFont,
  explicitPdfFontFace,
  isNonStandardPdfFontInField,
} from '../utils/pdfStandardFonts';

const INHERIT_VALUE = '__inherit__';

/**
 * Select a PDF standard Type 1 font, or inherit default appearance (/DA) from the document.
 */
export default function PdfStandardFontSelect({
  font,
  onChange,
  isDark,
  disabled,
  mixed,
}) {
  const explicitFace = explicitPdfFontFace(font);
  const canonical = explicitFace ? canonicalStandardPdfFont(explicitFace) : null;

  const options = useMemo(() => {
    const head = [
      ...(mixed ? [{ v: '', label: 'Mixed' }] : []),
      { v: INHERIT_VALUE, label: 'Default (inherit /DA)' },
    ];
    const nonStandard =
      !mixed && explicitFace && canonical == null
        ? [{ v: explicitFace, label: `${explicitFace} (from PDF, non-standard)` }]
        : [];
    const standard = STANDARD_PDF_FONT_OPTIONS.map(({ value, spacingLabel }) => ({
      v: value,
      label: `${value} (${spacingLabel})`,
    }));
    return [...head, ...nonStandard, ...standard];
  }, [mixed, explicitFace, canonical]);

  // No face on field → inherit; otherwise match canonical standard or exact PDF face
  const selectValue = mixed
    ? ''
    : explicitFace == null
      ? INHERIT_VALUE
      : (canonical ?? explicitFace);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <select
        value={selectValue}
        onChange={(e) => {
          const raw = e.target.value;
          if (mixed && raw === '') return;
          if (raw === INHERIT_VALUE || raw === '') onChange(undefined);
          else {
            const canon = canonicalStandardPdfFont(raw);
            onChange(canon ?? raw);
          }
        }}
        disabled={disabled}
        style={{ ...inputStyle(isDark), cursor: disabled ? 'not-allowed' : undefined }}
      >
        {options.map(({ v, label }) => (
          <option key={v === '' ? 'mixed' : v} value={v}>
            {label}
          </option>
        ))}
      </select>
      {!mixed && isNonStandardPdfFontInField(font) && (
        <span
          style={{
            fontSize: 10,
            lineHeight: 1.35,
            color: isDark ? '#94a3b8' : '#64748b',
          }}
        >
          Non-standard PDF font. Choose a standard font or Default (inherit /DA) to replace on export.
        </span>
      )}
    </div>
  );
}
