/**
 * Round-trip fidelity tests for pdfFormService.
 *
 * Two test suites:
 *
 * 1. Single-page — one field of every supported type plus text-field variants.
 * 2. Multi-page  — more fields on page 1 than page 2; verifies that per-page
 *    placement is preserved across the analyze → generate cycle.
 *
 * Both suites follow the same pattern:
 *   fixture PDF → generatePdf → analyzePdf (baseline)
 *               → generatePdf (no changes) → analyzePdf (round-trip)
 *
 * Geometry tolerance: ±0.01 pt.  Colors: exact equality.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll } from 'vitest';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { analyzePdf, generatePdf } from '../pdfFormService.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Repo template with page /Annots widgets but empty AcroForm /Fields. */
const ADMISSION_DEFAULT_PDF = join(
  __dirname,
  '../../../../backend/pdf_form_templates/admission/default.pdf',
);

// ─── Fixture ─────────────────────────────────────────────────────────────────
//
// One field of every supported type, plus edge-case text-field variants.
// Font alias "Helv" intentionally uses the short form; after one generate
// pass it round-trips as "Helvetica" (pdf-lib's canonical name for the same
// standard font).  Positions are chosen so no two fields overlap.

const FIXTURE_SPECS = [
  // Plain single-line text — font, color, alignment, border
  {
    widget_type:  'text',
    name:         'field_text_plain',
    page_number:  1,
    x: 50, y: 710, width: 200, height: 20,
    font: 'Helv', font_size: 10,
    font_color:   [0, 0, 0],
    alignment:    0,              // left
    bg_color:     [1, 1, 1],
    border_color: [0, 0, 0],
    border_width: 1,
  },
  // Multiline text with max-length cap
  {
    widget_type: 'text',
    name:        'field_text_multiline',
    page_number: 1,
    x: 50, y: 640, width: 200, height: 60,
    font: 'Helv', font_size: 9,
    multiline:   true,
    max_length:  500,
  },
  // Center-aligned text
  {
    widget_type: 'text',
    name:        'field_text_centered',
    page_number: 1,
    x: 50, y: 600, width: 200, height: 20,
    font: 'Helv', font_size: 11,
    alignment:   1,               // center
  },
  // Comb field (4 cells) — baked per-character appearances
  {
    widget_type: 'text',
    name:        'field_text_comb',
    page_number: 1,
    x: 50, y: 560, width: 80, height: 20,
    font: 'Helv', font_size: 12,
    comb:        true,
    max_length:  4,
  },
  // Checkbox
  {
    widget_type: 'checkbox',
    name:        'field_checkbox',
    page_number: 1,
    x: 50, y: 565, size: 15,
  },
  // Dropdown with three options
  {
    widget_type: 'dropdown',
    name:        'field_dropdown',
    page_number: 1,
    x: 50, y: 530, width: 200, height: 20,
    font: 'Helv', font_size: 10,
    options:     ['Alpha', 'Beta', 'Gamma'],
  },
  // Radio group — three buttons on the same row
  {
    widget_type: 'radio',
    name:        'field_radio',
    page_number: 1,
    x:    [50, 80, 110],
    y:    [490, 490, 490],
    size: 15,
  },
  // Signature placeholder
  {
    widget_type: 'signature',
    name:        'field_signature',
    page_number: 1,
    x: 50, y: 410, width: 200, height: 60,
  },
];

const EXPECTED_TYPE_COUNTS = {
  text:      4,  // plain, multiline, centered, comb
  checkbox:  1,
  dropdown:  1,
  radio:     1,
  signature: 1,
};

const EPSILON = 0.01; // tolerance for position/size comparisons (PDF points)

// ─── Setup ────────────────────────────────────────────────────────────────────

let baseFields;   // analyzePdf output after the first generate pass
let rtFields;     // analyzePdf output after the round-trip generate

beforeAll(async () => {
  // Create a minimal single-page blank PDF
  const blankDoc = await PDFDocument.create();
  blankDoc.addPage([612, 792]);
  const blankBytes = await blankDoc.save();

  // First pass: generate the template PDF from the fixture specs
  const templateBytes = await generatePdf(blankBytes, FIXTURE_SPECS);

  // Baseline: analyze the generated template
  const baseResult = await analyzePdf(templateBytes);
  baseFields = baseResult.fields;

  // Round-trip: regenerate with the analyzed fields (no manual changes)
  const roundTrippedBytes = await generatePdf(templateBytes, baseFields);

  // Second analysis: what comes back after the round-trip?
  const rtResult = await analyzePdf(roundTrippedBytes);
  rtFields = rtResult.fields;
}, 30_000);

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Find a field by name in a fields array; throws clearly if not found. */
function field(fields, name) {
  const f = fields.find((x) => x.name === name);
  expect(f, `field "${name}" not found`).toBeDefined();
  return f;
}

/** Assert two values are within EPSILON. */
function near(a, b, label = '') {
  expect(
    Math.abs(a - b),
    `${label}: |${a} - ${b}| = ${Math.abs(a - b)} > ${EPSILON}`,
  ).toBeLessThanOrEqual(EPSILON);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('pdfFormService — analyze → generate round-trip', () => {

  // ── Total field count ────────────────────────────────────────────────────

  it('preserves total field count', () => {
    expect(rtFields.length).toBe(baseFields.length);
    expect(baseFields.length).toBe(FIXTURE_SPECS.length);
  });

  // ── Field type breakdown ─────────────────────────────────────────────────

  it('preserves the count of fields per widget_type', () => {
    for (const [type, expectedCount] of Object.entries(EXPECTED_TYPE_COUNTS)) {
      const base = baseFields.filter((f) => f.widget_type === type).length;
      const rt   = rtFields.filter((f) => f.widget_type === type).length;
      expect(base, `baseline count for type "${type}"`).toBe(expectedCount);
      expect(rt,   `round-trip count for type "${type}"`).toBe(expectedCount);
    }
  });

  // ── Field names ──────────────────────────────────────────────────────────

  it('preserves all field names', () => {
    const baseNames = new Set(baseFields.map((f) => f.name));
    const rtNames   = new Set(rtFields.map((f) => f.name));
    for (const spec of FIXTURE_SPECS) {
      expect(baseNames.has(spec.name), `baseline missing "${spec.name}"`).toBe(true);
      expect(rtNames.has(spec.name),   `round-trip missing "${spec.name}"`).toBe(true);
    }
  });

  // ── Per-field widget_type ─────────────────────────────────────────────────

  it('each field keeps its widget_type after round-trip', () => {
    for (const b of baseFields) {
      const r = field(rtFields, b.name);
      expect(r.widget_type).toBe(b.widget_type);
    }
  });

  // ── Geometry: text / dropdown / signature ────────────────────────────────

  it('preserves x, y, width, height for non-radio non-checkbox fields', () => {
    const names = ['field_text_plain', 'field_text_multiline', 'field_text_centered',
                   'field_dropdown', 'field_signature'];
    for (const name of names) {
      const b = field(baseFields, name);
      const r = field(rtFields, name);
      near(r.x,      b.x,      `${name}.x`);
      near(r.y,      b.y,      `${name}.y`);
      near(r.width,  b.width,  `${name}.width`);
      near(r.height, b.height, `${name}.height`);
    }
  });

  // ── Geometry: checkbox ────────────────────────────────────────────────────

  it('preserves x, y, size for checkbox', () => {
    const b = field(baseFields, 'field_checkbox');
    const r = field(rtFields,   'field_checkbox');
    near(r.x,    b.x,    'checkbox.x');
    near(r.y,    b.y,    'checkbox.y');
    near(r.size, b.size, 'checkbox.size');
  });

  // ── Geometry: radio group ────────────────────────────────────────────────

  it('preserves button count, positions and size for radio group', () => {
    const b = field(baseFields, 'field_radio');
    const r = field(rtFields,   'field_radio');

    expect(r.x).toHaveLength(b.x.length);
    expect(r.y).toHaveLength(b.y.length);
    near(r.size, b.size, 'radio.size');

    for (let i = 0; i < b.x.length; i++) {
      near(r.x[i], b.x[i], `radio.x[${i}]`);
      near(r.y[i], b.y[i], `radio.y[${i}]`);
    }
  });

  // ── Text field: alignment ────────────────────────────────────────────────

  it('preserves text alignment', () => {
    for (const name of ['field_text_plain', 'field_text_centered']) {
      const b = field(baseFields, name);
      const r = field(rtFields,   name);
      expect(r.alignment).toBe(b.alignment);
    }
  });

  // ── Text field: multiline flag ────────────────────────────────────────────

  it('preserves multiline flag', () => {
    const b = field(baseFields, 'field_text_multiline');
    const r = field(rtFields,   'field_text_multiline');
    expect(r.multiline).toBe(true);
    expect(b.multiline).toBe(true);
  });

  it('plain text field has no multiline flag', () => {
    const b = field(baseFields, 'field_text_plain');
    const r = field(rtFields,   'field_text_plain');
    expect(b.multiline).toBeFalsy();
    expect(r.multiline).toBeFalsy();
  });

  // ── Text field: max_length ────────────────────────────────────────────────

  it('preserves max_length', () => {
    const b = field(baseFields, 'field_text_multiline');
    const r = field(rtFields,   'field_text_multiline');
    expect(b.max_length).toBe(500);
    expect(r.max_length).toBe(500);
  });

  it('preserves comb flag and max_length on comb field', () => {
    const b = field(baseFields, 'field_text_comb');
    const r = field(rtFields,   'field_text_comb');
    expect(b.comb).toBe(true);
    expect(r.comb).toBe(true);
    expect(b.max_length).toBe(4);
    expect(r.max_length).toBe(4);
    expect(r.font_size).toBeGreaterThan(0);
  });

  it('generates comb fields with non-zero /DA, widget MaxLen, and comb flags', async () => {
    const blankDoc = await PDFDocument.create();
    blankDoc.addPage([612, 792]);
    const blankBytes = await blankDoc.save();
    const combSpec = FIXTURE_SPECS.find((s) => s.name === 'field_text_comb');
    const bytes = await generatePdf(blankBytes, [combSpec]);
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const tf = doc.getForm().getTextField('field_text_comb');
    expect(tf.isCombed()).toBe(true);
    expect(tf.getMaxLength()).toBe(4);
    const widget = tf.acroField.getWidgets()[0];
    const da = widget.getDefaultAppearance() ?? '';
    expect(da).not.toMatch(/\/\S+\s+0\s+Tf/);
    expect(widget.dict.get(PDFName.of('MaxLen'))?.asNumber?.()).toBe(4);
    expect(tf.getText() ?? '').toBe('');
    tf.setText('2025');
    expect(tf.getText()).toBe('2025');
    expect(tf.isCombed()).toBe(true);
  });

  // ── Font and size (text / dropdown) ──────────────────────────────────────

  it('preserves font name and font size for text and dropdown fields', () => {
    for (const name of ['field_text_plain', 'field_text_multiline',
                        'field_text_centered', 'field_dropdown']) {
      const b = field(baseFields, name);
      const r = field(rtFields,   name);
      expect(r.font,      `${name}.font`).toBeDefined();
      expect(r.font,      `${name}.font`).toBe(b.font);
      expect(r.font_size, `${name}.font_size`).toBe(b.font_size);
    }
  });

  // ── Font color ────────────────────────────────────────────────────────────

  it('preserves font_color for fields where it was set', () => {
    const b = field(baseFields, 'field_text_plain');
    const r = field(rtFields,   'field_text_plain');
    expect(b.font_color).toBeDefined();
    expect(r.font_color).toEqual(b.font_color);
  });

  // ── Background and border colors ──────────────────────────────────────────

  it('preserves bg_color and border_color', () => {
    const b = field(baseFields, 'field_text_plain');
    const r = field(rtFields,   'field_text_plain');
    expect(b.bg_color).toBeDefined();
    expect(r.bg_color).toEqual(b.bg_color);
    expect(b.border_color).toBeDefined();
    expect(r.border_color).toEqual(b.border_color);
  });

  // ── Border width ─────────────────────────────────────────────────────────

  it('preserves border_width', () => {
    const b = field(baseFields, 'field_text_plain');
    const r = field(rtFields,   'field_text_plain');
    expect(b.border_width).toBe(1);
    expect(r.border_width).toBe(b.border_width);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Multi-page round-trip suite
// ─────────────────────────────────────────────────────────────────────────────
//
// Fixture: 2 pages.  5 fields on page 1, 2 fields on page 2.
// After analyze → generate (no changes) → analyze:
//   • total field count is identical
//   • per-page field count is identical
//   • each field stays on its original page
//   • positions/sizes remain stable

const MP_SPECS = [
  // Page 1 — five fields (text × 3, checkbox, dropdown)
  { widget_type: 'text',     name: 'mp_p1_text1',    page_number: 1, x: 50,  y: 700, width: 200, height: 20, font: 'Helv', font_size: 10 },
  { widget_type: 'text',     name: 'mp_p1_text2',    page_number: 1, x: 50,  y: 660, width: 200, height: 20, font: 'Helv', font_size: 10, multiline: true },
  { widget_type: 'text',     name: 'mp_p1_text3',    page_number: 1, x: 50,  y: 620, width: 150, height: 20, font: 'Helv', font_size: 9,  alignment: 1 },
  { widget_type: 'checkbox', name: 'mp_p1_check',    page_number: 1, x: 50,  y: 585, size: 14 },
  { widget_type: 'dropdown', name: 'mp_p1_dropdown', page_number: 1, x: 50,  y: 550, width: 200, height: 20, font: 'Helv', font_size: 10, options: ['X', 'Y'] },
  // Page 2 — two fields (radio, signature)
  { widget_type: 'radio',    name: 'mp_p2_radio',    page_number: 2, x: [50, 80], y: [700, 700], size: 14 },
  { widget_type: 'signature',name: 'mp_p2_sig',      page_number: 2, x: 50,  y: 620, width: 200, height: 60 },
];

const MP_PAGE1_NAMES = MP_SPECS.filter((s) => s.page_number === 1).map((s) => s.name);
const MP_PAGE2_NAMES = MP_SPECS.filter((s) => s.page_number === 2).map((s) => s.name);

let mpBaseFields;
let mpRtFields;

beforeAll(async () => {
  const blankDoc = await PDFDocument.create();
  blankDoc.addPage([612, 792]);
  blankDoc.addPage([612, 792]);
  const blankBytes = await blankDoc.save();

  const templateBytes    = await generatePdf(blankBytes, MP_SPECS);
  const baseResult       = await analyzePdf(templateBytes);
  mpBaseFields = baseResult.fields;

  const rtBytes    = await generatePdf(templateBytes, mpBaseFields);
  const rtResult   = await analyzePdf(rtBytes);
  mpRtFields = rtResult.fields;
}, 30_000);

describe('pdfFormService — multi-page analyze → generate round-trip', () => {

  it('preserves total field count', () => {
    expect(mpBaseFields.length).toBe(MP_SPECS.length);
    expect(mpRtFields.length).toBe(mpBaseFields.length);
  });

  it('has more fields on page 1 than page 2 (baseline)', () => {
    const p1 = mpBaseFields.filter((f) => f.page_number === 1).length;
    const p2 = mpBaseFields.filter((f) => f.page_number === 2).length;
    expect(p1).toBeGreaterThan(p2);
    expect(p1).toBe(MP_PAGE1_NAMES.length);
    expect(p2).toBe(MP_PAGE2_NAMES.length);
  });

  it('preserves per-page field count after round-trip', () => {
    const basePage1 = mpBaseFields.filter((f) => f.page_number === 1).length;
    const basePage2 = mpBaseFields.filter((f) => f.page_number === 2).length;
    const rtPage1   = mpRtFields.filter((f)   => f.page_number === 1).length;
    const rtPage2   = mpRtFields.filter((f)   => f.page_number === 2).length;
    expect(rtPage1).toBe(basePage1);
    expect(rtPage2).toBe(basePage2);
  });

  it('each field stays on its original page', () => {
    for (const name of MP_PAGE1_NAMES) {
      expect(field(mpRtFields, name).page_number, `${name} should be page 1`).toBe(1);
    }
    for (const name of MP_PAGE2_NAMES) {
      expect(field(mpRtFields, name).page_number, `${name} should be page 2`).toBe(2);
    }
  });

  it('preserves positions and sizes across pages', () => {
    for (const b of mpBaseFields) {
      const r = field(mpRtFields, b.name);
      if (b.widget_type === 'radio') {
        for (let i = 0; i < b.x.length; i++) {
          near(r.x[i], b.x[i], `${b.name}.x[${i}]`);
          near(r.y[i], b.y[i], `${b.name}.y[${i}]`);
        }
        near(r.size, b.size, `${b.name}.size`);
      } else if (b.widget_type === 'checkbox') {
        near(r.x,    b.x,    `${b.name}.x`);
        near(r.y,    b.y,    `${b.name}.y`);
        near(r.size, b.size, `${b.name}.size`);
      } else {
        near(r.x,      b.x,      `${b.name}.x`);
        near(r.y,      b.y,      `${b.name}.y`);
        near(r.width,  b.width,  `${b.name}.width`);
        near(r.height, b.height, `${b.name}.height`);
      }
    }
  });

  it('preserves field names on both pages', () => {
    const rtNames = new Set(mpRtFields.map((f) => f.name));
    for (const spec of MP_SPECS) {
      expect(rtNames.has(spec.name), `round-trip missing "${spec.name}"`).toBe(true);
    }
  });

  it('preserves widget_type for all fields', () => {
    for (const b of mpBaseFields) {
      expect(field(mpRtFields, b.name).widget_type).toBe(b.widget_type);
    }
  });
});

describe('pdfFormService — orphan widget PDFs (empty AcroForm Fields)', () => {
  it('does not accumulate dangling annotations on repeated re-export', async () => {
    if (!existsSync(ADMISSION_DEFAULT_PDF)) return;

    const bytes = readFileSync(ADMISSION_DEFAULT_PDF);
    const { fields } = await analyzePdf(bytes);
    const specs = fields.map(({ id, ...rest }) => rest);

    const firstPass  = await generatePdf(bytes, specs);
    const secondPass = await generatePdf(firstPass, specs);
    const { fields: afterSecond } = await analyzePdf(secondPass);

    expect(afterSecond.length).toBe(fields.length);
    expect(secondPass.length).toBeLessThanOrEqual(firstPass.length * 1.05 + 16_384);
  }, 60_000);

  it('extracts admission default.pdf via page annotation scan', async () => {
    if (!existsSync(ADMISSION_DEFAULT_PDF)) return;

    const bytes = readFileSync(ADMISSION_DEFAULT_PDF);
    const { fields } = await analyzePdf(bytes);

    expect(fields.length).toBe(314);
    const byType = {};
    for (const f of fields) {
      byType[f.widget_type] = (byType[f.widget_type] || 0) + 1;
    }
    expect(byType.text).toBe(297);
    expect(byType.checkbox).toBe(17);
  });
});
