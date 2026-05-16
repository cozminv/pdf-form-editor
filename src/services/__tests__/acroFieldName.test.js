import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { analyzePdf, canonicaliseAcroFieldName } from '../pdfFormService.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FOCG_PDF = join(
  __dirname,
  '../../../../backend/pdf_form_templates/focg/default.pdf',
);
const FOCG_MAPPING = join(
  __dirname,
  '../../../../backend/pdf_form_templates/focg/default.mapping.json',
);

describe('canonicaliseAcroFieldName', () => {
  it('collapses duplicate segments', () => {
    expect(canonicaliseAcroFieldName('judet.judet')).toBe('judet');
    expect(canonicaliseAcroFieldName('cnp_0.cnp_0')).toBe('cnp_0');
  });

  it('keeps distinct path segments', () => {
    expect(canonicaliseAcroFieldName('parent.child')).toBe('parent.child');
  });

  it('returns simple names unchanged', () => {
    expect(canonicaliseAcroFieldName('nr_inregistrare_sc')).toBe('nr_inregistrare_sc');
  });
});

describe('analyzePdf field names vs mapping keys', () => {
  it('matches FOCG mapping keys after canonicalisation', async () => {
    const buf = readFileSync(FOCG_PDF);
    const mapping = JSON.parse(readFileSync(FOCG_MAPPING, 'utf8'));
    const { fields } = await analyzePdf(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    );
    const names = new Set(fields.map((f) => f.name));
    const mapKeys = Object.keys(mapping.fields);
    const missing = mapKeys.filter((k) => !names.has(k));
    expect(missing).toEqual([]);
  });
});
