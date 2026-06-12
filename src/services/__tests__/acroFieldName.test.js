import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  analyzePdf,
  canonicaliseAcroFieldName,
  getWidgetPageNumber,
} from '../pdfFormService.js';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';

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

describe('getWidgetPageNumber', () => {
  it('returns null when /P is absent (orphan widget after page split)', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const form = doc.getForm();
    const field = form.createTextField('orphan_test');
    field.addToPage(page, { x: 10, y: 10, width: 80, height: 20 });
    const widget = field.acroField.getWidgets()[0];
    widget.dict.delete(PDFName.of('P'));

    const pageRefMap = new Map([[page.ref.toString(), 1]]);
    expect(getWidgetPageNumber(widget, pageRefMap, doc.getPages())).toBeNull();
  });

  it('resolves page when /P is set', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const form = doc.getForm();
    const field = form.createTextField('bound_test');
    field.addToPage(page, { x: 10, y: 10, width: 80, height: 20 });
    const widget = field.acroField.getWidgets()[0];
    const pageRefMap = new Map([[page.ref.toString(), 1]]);

    expect(getWidgetPageNumber(widget, pageRefMap, doc.getPages())).toBe(1);
  });
});

describe('analyzePdf field names vs mapping keys', () => {
  it('includes every FOCG mapping key as an analyzed widget', async () => {
    if (!existsSync(FOCG_PDF) || !existsSync(FOCG_MAPPING)) return;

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
