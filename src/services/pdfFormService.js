/**
 * pdfFormService.js
 *
 * Browser-side PDF form analysis and generation using @cantoo/pdf-lib.
 * Replaces the standalone Python/FastAPI pdf-form-editor-backend.
 *
 * Public API:
 *   analyzePdf(arrayBuffer)           → { pages, fields, document_style }
 *   generatePdf(arrayBuffer, fields)  → Uint8Array
 *
 * Coordinate system: PDF points, origin = bottom-left of page (same as the
 * Python backend — no change needed in calling code).
 */

import {
  enrichCombFieldSpecFromLayout,
  finalizeCombTextField,
  isCombTextFieldSpec,
} from './combFieldPdf.js';
import {
  PDFDocument,
  PDFName,
  PDFBool,
  PDFTextField,
  PDFCheckBox,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFAnnotation,
  PDFDict,
  PDFRef,
  StandardFonts,
  rgb,
} from '@cantoo/pdf-lib';

// ─── Helpers: low-level dict access (read-only use in analyzePdf) ─────────────
//
// pdf-lib does not expose high-level getters for /DA (font/color), /MK
// (background/border color) or /BS (border width), so these helpers are
// limited to the analyze path where we read existing PDF field metadata.

/** Safe low-level get from a PDFDict by name string. Returns null on any miss. */
function dictGet(dict, name) {
  if (!dict) return null;
  try {
    return dict.get(PDFName.of(name)) ?? null;
  } catch {
    return null;
  }
}

/** Read a numeric value from a dict entry. Returns null if absent or not numeric. */
function dictGetNum(dict, name) {
  const val = dictGet(dict, name);
  if (val == null) return null;
  try {
    return typeof val.asNumber === 'function' ? val.asNumber() : null;
  } catch {
    return null;
  }
}

// ─── Helpers: /DA parsing ─────────────────────────────────────────────────────

/**
 * Parse a PDF Default Appearance string → { font?, font_size?, font_color? }.
 * Format: "/<font> <size> Tf <r> <g> <b> rg"
 */
function parseDA(daValue) {
  if (daValue == null) return {};

  let daStr;
  try {
    daStr = typeof daValue.decodeText === 'function'
      ? daValue.decodeText()
      : String(daValue);
  } catch {
    return {};
  }

  const result = {};
  const tokens = daStr.trim().split(/\s+/);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'Tf' && i >= 2) {
      const fontName = tokens[i - 2].replace(/^\//, '');
      const fontSize = parseFloat(tokens[i - 1]);
      if (fontName) result.font = fontName;
      if (!isNaN(fontSize)) {
        if (fontSize > 0) result.font_size = fontSize;
        else result.autosize = true;
      }
    } else if ((tok === 'rg' || tok === 'RG') && i >= 3) {
      const r = parseFloat(tokens[i - 3]);
      const g = parseFloat(tokens[i - 2]);
      const b = parseFloat(tokens[i - 1]);
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
        result.font_color = [r, g, b];
      }
    } else if (tok === 'g' && i >= 1) {
      const gray = parseFloat(tokens[i - 1]);
      if (!isNaN(gray)) {
        result.font_color = [gray, gray, gray];
      }
    }
  }

  return result;
}

/** Merge /DA layers; explicit widget autosize (0 Tf) must not inherit catalog font_size. */
function mergeAppearanceDa(...layers) {
  const merged = {};
  for (const layer of layers) {
    Object.assign(merged, layer);
    if (layer?.autosize) delete merged.font_size;
    delete merged.autosize;
  }
  return merged;
}

// ─── Helpers: /MK + /BS parsing ───────────────────────────────────────────────

function colorArrayFromPDFArray(arr) {
  if (!arr) return null;
  try {
    const vals = arr.asArray().map((v) => v.asNumber());
    if (vals.length === 3) return vals;
    if (vals.length === 1) return [vals[0], vals[0], vals[0]];
    if (vals.length === 4) {
      const [c, m, y, k] = vals;
      return [
        Math.round((1 - c) * (1 - k) * 10000) / 10000,
        Math.round((1 - m) * (1 - k) * 10000) / 10000,
        Math.round((1 - y) * (1 - k) * 10000) / 10000,
      ];
    }
  } catch {
    /* ignore */
  }
  return null;
}

function parseMK(mkValue) {
  if (mkValue == null) return {};
  const result = {};
  try {
    const mk = typeof mkValue.get === 'function' ? mkValue : null;
    if (!mk) return {};
    const bg = colorArrayFromPDFArray(dictGet(mk, 'BG'));
    if (bg) result.bg_color = bg;
    const bc = colorArrayFromPDFArray(dictGet(mk, 'BC'));
    if (bc) result.border_color = bc;
  } catch {
    /* ignore */
  }
  return result;
}

function parseBS(bsValue) {
  if (bsValue == null) return {};
  try {
    const bs = typeof bsValue.get === 'function' ? bsValue : null;
    if (!bs) return {};
    const w = dictGetNum(bs, 'W');
    if (w != null) return { border_width: w };
  } catch {
    /* ignore */
  }
  return {};
}

// ─── Helpers: widget geometry ─────────────────────────────────────────────────

function getWidgetRect(widget) {
  try {
    return widget.getRectangle(); // { x, y, width, height } — bottom-left origin
  } catch {
    return null;
  }
}

/**
 * Resolve 1-based page index for a widget annotation (/P).
 * Returns null when /P is missing or points at a page not in this document
 * (common after a page split leaves stale AcroForm widgets). Callers must
 * skip or warn — never default orphans to page 1.
 */
export function getWidgetPageNumber(widget, pageRefMap, docPages) {
  try {
    const pRef = dictGet(widget.dict, 'P');
    if (!pRef) return null;
    const key = typeof pRef.toString === 'function' ? pRef.toString() : null;
    if (key != null) {
      const num = pageRefMap.get(key);
      if (num != null) return num;
    }
    if (pRef.objectNumber != null && docPages?.length) {
      for (let i = 0; i < docPages.length; i++) {
        const pr = docPages[i].ref;
        if (
          pr
          && pr.objectNumber === pRef.objectNumber
          && pr.generationNumber === pRef.generationNumber
        ) {
          return i + 1;
        }
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Classify field from /FT and /Ff when instanceof checks fail (e.g. duplicate
 * pdf-lib bundles) or for types we map to editor widgets.
 * Bit positions match PDF 32000 and pdf-lib AcroButtonFlags / AcroTextFlags.
 */
function widgetTypeFromAcroDict(dict) {
  const ft = dictGet(dict, 'FT');
  if (!ft) return null;
  const fts = ft.toString();
  if (fts === '/Tx') return 'text';
  if (fts === '/Sig') return 'signature';
  if (fts === '/Ch') return 'dropdown';
  if (fts === '/Btn') {
    const ff = dictGetNum(dict, 'Ff') ?? 0;
    if (ff & (1 << 16)) return null; // PushButton — no data field
    if (ff & (1 << 15)) return 'radio';
    return 'checkbox';
  }
  return null;
}

// ─── Helpers: field type ──────────────────────────────────────────────────────

function getWidgetType(pdfField) {
  if (pdfField instanceof PDFTextField) return 'text';
  if (pdfField instanceof PDFCheckBox) return 'checkbox';
  if (pdfField instanceof PDFDropdown) return 'dropdown';
  if (pdfField instanceof PDFOptionList) return 'dropdown';
  if (pdfField instanceof PDFRadioGroup) return 'radio';
  if (pdfField instanceof PDFSignature) return 'signature';
  return widgetTypeFromAcroDict(pdfField.acroField.dict);
}

// ─── Helpers: document style inference ───────────────────────────────────────

function modeOf(arr) {
  if (arr.length === 0) return undefined;
  const counts = new Map();
  let bestKey, bestCount = 0;
  for (const v of arr) {
    const key = JSON.stringify(v);
    const n   = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > bestCount) { bestCount = n; bestKey = key; }
  }
  return JSON.parse(bestKey);
}

/**
 * Port of Python _derive_document_style.
 * Returns the dominant visual style inferred from text/dropdown fields.
 * Optional style properties are only included when they appear on more
 * than half the text/dropdown fields.
 */
function deriveDocumentStyle(fields) {
  const textFields = fields.filter(
    (f) => f.widget_type === 'text' || f.widget_type === 'dropdown',
  );
  if (textFields.length === 0) return {};

  const n = textFields.length;
  const style = {};

  const fonts = textFields.filter((f) => f.font).map((f) => f.font);
  if (fonts.length) style.font = modeOf(fonts);

  const sizes = textFields
    .filter((f) => f.font_size != null)
    .map((f) => Math.round(f.font_size * 10) / 10);
  if (sizes.length) style.font_size = modeOf(sizes);

  const colors = textFields
    .filter((f) => f.font_color)
    .map((f) => f.font_color.map((c) => Math.round(c * 10000) / 10000));
  if (colors.length) style.font_color = modeOf(colors);

  const alignments = textFields
    .filter((f) => f.alignment != null)
    .map((f) => f.alignment);
  if (alignments.length) style.alignment = modeOf(alignments);

  const bgColors = textFields
    .filter((f) => f.bg_color)
    .map((f) => f.bg_color.map((c) => Math.round(c * 10000) / 10000));
  if (bgColors.length > n / 2) style.bg_color = modeOf(bgColors);

  const borderColors = textFields
    .filter((f) => f.border_color)
    .map((f) => f.border_color.map((c) => Math.round(c * 10000) / 10000));
  if (borderColors.length > n / 2) style.border_color = modeOf(borderColors);

  const borderWidths = textFields
    .filter((f) => f.border_width != null)
    .map((f) => Math.round(f.border_width * 100) / 100);
  if (borderWidths.length > n / 2) style.border_width = modeOf(borderWidths);

  return style;
}

// ─── Orphan widgets (empty AcroForm /Fields) ──────────────────────────────────
//
// Some PDF producers attach /Subtype /Widget annotations under each page's
// /Annots array but never populate the catalog AcroForm /Fields array.  pdf-lib
// (and pypdf) then report zero fields even though the widgets are valid.  We scan
// page annotations as a fallback when getFields() yields nothing.

/** Decode /T (partial field name) from a field or widget dictionary. */
function decodePartialFieldName(entry) {
  if (!entry) return '';
  try {
    if (typeof entry.decodeText === 'function') return entry.decodeText();
  } catch {
    /* ignore */
  }
  return '';
}

/**
 * Build a fully qualified field name by walking /Parent chain (PDF 32000).
 */
function fullyQualifiedNameFromWidgetDict(startDict, context) {
  const parts = [];
  let current = startDict;
  const seen = new Set();
  while (current instanceof PDFDict && !seen.has(current)) {
    seen.add(current);
    const t = current.get(PDFName.of('T'));
    if (t) {
      const p = decodePartialFieldName(t);
      if (p) parts.unshift(p);
    }
    const pRef = current.get(PDFName.of('Parent'));
    if (!pRef) break;
    current = pRef instanceof PDFRef ? context.lookup(pRef, PDFDict) : pRef;
    if (!(current instanceof PDFDict)) break;
  }
  return parts.join('.');
}

/**
 * Collapse pdf-lib-style duplicate segments (e.g. "cnp_0.cnp_0" → "cnp_0").
 * Must match backend ``_canonicalise`` in pdf_form_audit.py so editor field
 * names align with mapping JSON keys and pypdf fill.
 *
 * @param {string} qualified
 * @returns {string}
 */
export function canonicaliseAcroFieldName(qualified) {
  if (!qualified || typeof qualified !== 'string') return qualified ?? '';
  if (!qualified.includes('.')) return qualified;
  const parts = qualified.split('.');
  const out = [];
  for (const p of parts) {
    if (!out.length || out[out.length - 1] !== p) out.push(p);
  }
  return out.join('.');
}

function rectFromAnnotationDict(dict) {
  try {
    return new PDFAnnotation(dict).getRectangle();
  } catch {
    return null;
  }
}

/** Apply /DA, /MK, /BS from a widget dict into a plain field spec. */
function applyWidgetDictAppearance(spec, widgetDict, acroFormDA) {
  const widgetDA = parseDA(dictGet(widgetDict, 'DA'));
  const da       = mergeAppearanceDa(acroFormDA, widgetDA);
  if (da.font)       spec.font       = da.font;
  if (da.font_size)  spec.font_size  = da.font_size;
  if (da.font_color) spec.font_color = da.font_color;
  const mk = parseMK(dictGet(widgetDict, 'MK'));
  Object.assign(spec, mk);
  const bs = parseBS(dictGet(widgetDict, 'BS'));
  Object.assign(spec, bs);
}

function extractOrphanWidgetSpecs(doc, docPages, acroFormDA) {
  const ctx          = doc.context;
  const radioBuckets = new Map();
  const specs        = [];
  let syntheticIdx   = 0;

  for (let pi = 0; pi < docPages.length; pi++) {
    const page        = docPages[pi];
    const pageNum     = pi + 1;
    const annotsArray = page.node.Annots();
    if (!annotsArray) continue;

    for (let i = 0; i < annotsArray.size(); i++) {
      let annotEntry;
      try {
        annotEntry = annotsArray.get(i);
      } catch {
        continue;
      }
      let dict;
      try {
        dict = annotEntry instanceof PDFRef
          ? ctx.lookup(annotEntry, PDFDict)
          : annotEntry;
      } catch {
        continue;
      }
      if (!(dict instanceof PDFDict)) continue;

      const subtype = dictGet(dict, 'Subtype');
      if (!subtype || subtype.toString() !== '/Widget') continue;

      const ft = dictGet(dict, 'FT');
      if (!ft) continue;
      const fts = ft.toString();

      const rect = rectFromAnnotationDict(dict);
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;

      let name = canonicaliseAcroFieldName(fullyQualifiedNameFromWidgetDict(dict, ctx));
      if (!name) {
        name = `unnamed_widget_${pageNum}_${syntheticIdx}`;
        syntheticIdx += 1;
      }

      const ff = dictGetNum(dict, 'Ff') ?? 0;

      if (fts === '/Btn') {
        if (ff & (1 << 16)) continue; // PushButton
        if (ff & (1 << 15)) {
          if (!radioBuckets.has(name)) {
            radioBuckets.set(name, {
              pageNum,
              xs:   [],
              ys:   [],
              size: Math.min(rect.width, rect.height),
            });
          }
          const b = radioBuckets.get(name);
          b.xs.push(Math.round(rect.x * 1000) / 1000);
          b.ys.push(Math.round(rect.y * 1000) / 1000);
          b.size = Math.min(b.size, Math.min(rect.width, rect.height));
          b.pageNum = pageNum;
          continue;
        }
        const spec = {
          widget_type: 'checkbox',
          name,
          page_number: pageNum,
          x:           Math.round(rect.x * 1000) / 1000,
          y:           Math.round(rect.y * 1000) / 1000,
          size:        Math.round(Math.min(rect.width, rect.height) * 1000) / 1000,
        };
        applyWidgetDictAppearance(spec, dict, acroFormDA);
        specs.push(spec);
        continue;
      }

      if (fts === '/Tx') {
        const spec = {
          widget_type: 'text',
          name,
          page_number: pageNum,
          x:           Math.round(rect.x * 1000) / 1000,
          y:           Math.round(rect.y * 1000) / 1000,
          width:       Math.round(rect.width * 1000) / 1000,
          height:      Math.round(rect.height * 1000) / 1000,
        };
        applyWidgetDictAppearance(spec, dict, acroFormDA);
        const q = dictGetNum(dict, 'Q');
        if (q != null && q >= 0 && q <= 2) spec.alignment = q;
        const ffn = dictGetNum(dict, 'Ff');
        if (ffn != null && (ffn & (1 << 12))) spec.multiline = true;
        const ml = dictGetNum(dict, 'MaxLen');
        if (ml != null && ml > 0) spec.max_length = ml;
        if (ffn != null && (ffn & (1 << 24))) spec.comb = true;
        enrichCombFieldSpecFromLayout(spec);
        specs.push(spec);
        continue;
      }

      if (fts === '/Ch') {
        const spec = {
          widget_type: 'dropdown',
          name,
          page_number: pageNum,
          x:           Math.round(rect.x * 1000) / 1000,
          y:           Math.round(rect.y * 1000) / 1000,
          width:       Math.round(rect.width * 1000) / 1000,
          height:      Math.round(rect.height * 1000) / 1000,
        };
        applyWidgetDictAppearance(spec, dict, acroFormDA);
        specs.push(spec);
        continue;
      }

      if (fts === '/Sig') {
        const spec = {
          widget_type: 'signature',
          name,
          page_number: pageNum,
          x:           Math.round(rect.x * 1000) / 1000,
          y:           Math.round(rect.y * 1000) / 1000,
          width:       Math.round(rect.width * 1000) / 1000,
          height:      Math.round(rect.height * 1000) / 1000,
        };
        applyWidgetDictAppearance(spec, dict, acroFormDA);
        specs.push(spec);
      }
    }
  }

  for (const [name, b] of radioBuckets) {
    if (b.xs.length === 0) continue;
    specs.push({
      widget_type: 'radio',
      name,
      page_number: b.pageNum,
      x:           b.xs,
      y:           b.ys,
      size:        Math.round(b.size * 1000) / 1000,
    });
  }

  return specs;
}

// ─── analyzePdf ───────────────────────────────────────────────────────────────

/**
 * Extract page dimensions and existing AcroForm field specs from a PDF.
 *
 * @param {ArrayBuffer|Uint8Array} arrayBuffer
 * @returns {{ pages: object[], fields: object[], document_style: object }}
 */
export async function analyzePdf(arrayBuffer) {
  const bytes = arrayBuffer instanceof Uint8Array
    ? arrayBuffer
    : new Uint8Array(arrayBuffer);

  const doc      = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const docPages = doc.getPages();

  const pages = docPages.map((page, i) => ({
    page_number: i + 1,
    width_pt:    page.getWidth(),
    height_pt:   page.getHeight(),
  }));

  const pageRefMap = new Map();
  docPages.forEach((page, i) => {
    pageRefMap.set(page.ref.toString(), i + 1);
  });

  const form        = doc.getForm();
  const acroFormDA  = parseDA(dictGet(form.acroForm.dict, 'DA'));
  const extractedFields = [];

  for (const pdfField of form.getFields()) {
    try {
      const widgetType = getWidgetType(pdfField);
      if (widgetType === null) continue;

      const acroField = pdfField.acroField;
      const fieldName = canonicaliseAcroFieldName(acroField.getFullyQualifiedName() ?? '');
      const fieldDA   = parseDA(dictGet(acroField.dict, 'DA'));
      const mergedDA  = mergeAppearanceDa(acroFormDA, fieldDA);

      if (widgetType === 'radio') {
        const xArr = [], yArr = [];
        let size = 14, pageNum = 1;

        for (const widget of acroField.getWidgets()) {
          const rect = getWidgetRect(widget);
          if (!rect) continue;
          const widgetPage = getWidgetPageNumber(widget, pageRefMap, docPages);
          if (widgetPage == null) {
            console.warn(
              `[pdf-form] skipped radio "${fieldName}": widget has no resolvable page (/P)`,
            );
            continue;
          }
          pageNum = widgetPage;
          size    = Math.min(rect.width, rect.height);
          xArr.push(Math.round(rect.x * 1000) / 1000);
          yArr.push(Math.round(rect.y * 1000) / 1000);
        }
        if (xArr.length === 0) continue;

        extractedFields.push({
          widget_type:  'radio',
          name:         fieldName,
          page_number:  pageNum,
          x:            xArr,
          y:            yArr,
          size:         Math.round(size * 1000) / 1000,
        });
        continue;
      }

      const widgets = acroField.getWidgets();
      if (widgets.length === 0) continue;
      const widget = widgets[0];
      const rect   = getWidgetRect(widget);
      if (!rect) continue;

      const pageNum = getWidgetPageNumber(widget, pageRefMap, docPages);
      if (pageNum == null) {
        console.warn(
          `[pdf-form] skipped field "${fieldName}": widget has no resolvable page (/P)`,
        );
        continue;
      }
      const spec    = {
        widget_type:  widgetType,
        name:         fieldName,
        page_number:  pageNum,
        x:            Math.round(rect.x * 1000) / 1000,
        y:            Math.round(rect.y * 1000) / 1000,
      };

      if (widgetType === 'checkbox') {
        spec.size = Math.round(Math.min(rect.width, rect.height) * 1000) / 1000;
      } else {
        spec.width  = Math.round(rect.width  * 1000) / 1000;
        spec.height = Math.round(rect.height * 1000) / 1000;
      }

      // /DA — no high-level getter in pdf-lib; parsed from dict directly
      const widgetDA = parseDA(dictGet(widget.dict, 'DA'));
      const da = mergeAppearanceDa(mergedDA, widgetDA);
      if (da.font)       spec.font       = da.font;
      if (da.font_size)  spec.font_size  = da.font_size;
      if (da.font_color) spec.font_color = da.font_color;

      if (widgetType === 'text') {
        if (pdfField instanceof PDFTextField) {
          try { spec.alignment = pdfField.getAlignment(); } catch { /* ignore */ }
          try {
            if (pdfField.isMultiline()) spec.multiline = true;
          } catch { /* ignore */ }
          try {
            const maxLen = pdfField.getMaxLength();
            if (maxLen != null) spec.max_length = maxLen;
          } catch { /* ignore */ }
        } else {
          const q = dictGetNum(acroField.dict, 'Q');
          if (q != null && q >= 0 && q <= 2) spec.alignment = q;
          const ffn = dictGetNum(acroField.dict, 'Ff');
          if (ffn != null && (ffn & (1 << 12))) spec.multiline = true;
          const ml = dictGetNum(acroField.dict, 'MaxLen');
          if (ml != null && ml > 0) spec.max_length = ml;
        }
        const ffText = dictGetNum(acroField.dict, 'Ff');
        if (ffText != null && ffText & (1 << 24)) spec.comb = true;
      }

      if (widgetType === 'dropdown') {
        try {
          if (pdfField instanceof PDFDropdown || pdfField instanceof PDFOptionList) {
            const opts = pdfField.getOptions();
            if (opts?.length) spec.options = opts;
          }
        } catch { /* ignore */ }
      }

      // /MK + /BS — no high-level getters in pdf-lib
      const mk = parseMK(dictGet(widget.dict, 'MK'));
      Object.assign(spec, mk);
      const bs = parseBS(dictGet(widget.dict, 'BS'));
      Object.assign(spec, bs);

      if (widgetType === 'text') {
        enrichCombFieldSpecFromLayout(spec);
      }

      extractedFields.push(spec);
    } catch (err) {
      console.warn(`[pdf-form] analyze skipped a field: ${err?.message ?? err}`);
    }
  }

  if (extractedFields.length === 0) {
    try {
      extractedFields.push(...extractOrphanWidgetSpecs(doc, docPages, acroFormDA));
    } catch (err) {
      console.warn(`[pdf-form] orphan widget scan failed: ${err?.message ?? err}`);
    }
  }

  if (extractedFields.length === 0 && form.hasXFA()) {
    console.warn(
      '[pdf-form] This PDF includes XFA data. The editor only reads AcroForm fields; '
      + 'XFA-only forms will appear empty until the template is converted or flattened.',
    );
  }

  return {
    pages,
    fields:         extractedFields,
    document_style: deriveDocumentStyle(extractedFields),
  };
}

// ─── generatePdf ──────────────────────────────────────────────────────────────

/**
 * Remove every /Subtype /Widget entry from each page's /Annots array.
 *
 * Required for templates whose widgets live only on page /Annots (empty or
 * missing AcroForm /Fields).  form.removeField() cannot touch those annotations;
 * leaving them in place duplicates widgets when fieldSpecs are re-embedded.
 */
function stripWidgetAnnotationsFromPages(doc) {
  const ctx = doc.context;

  for (const page of doc.getPages()) {
    const annotsArray = page.node.Annots();
    if (!annotsArray) continue;

    const kept = [];
    for (let i = 0; i < annotsArray.size(); i++) {
      let annotEntry;
      try {
        annotEntry = annotsArray.get(i);
      } catch {
        continue;
      }

      let dict;
      try {
        dict = annotEntry instanceof PDFRef
          ? ctx.lookup(annotEntry, PDFDict)
          : annotEntry;
      } catch {
        continue;
      }
      if (!(dict instanceof PDFDict)) continue;

      const subtype = dictGet(dict, 'Subtype');
      if (subtype && subtype.toString() === '/Widget') continue;

      kept.push(annotEntry);
    }

    if (kept.length === 0) {
      try { page.node.delete(PDFName.of('Annots')); } catch { /* ignore */ }
    } else {
      page.node.set(PDFName.of('Annots'), ctx.obj(kept));
    }
  }
}

/**
 * Map from user-facing font alias → pdf-lib StandardFonts constant.
 * Covers all 14 standard PDF Type1 fonts plus common short aliases.
 */
const STD_FONT_MAP = {
  Helv:                    StandardFonts.Helvetica,
  Helvetica:               StandardFonts.Helvetica,
  HeBo:                    StandardFonts.HelveticaBold,
  'Helvetica-Bold':        StandardFonts.HelveticaBold,
  HeOb:                    StandardFonts.HelveticaOblique,
  'Helvetica-Oblique':     StandardFonts.HelveticaOblique,
  HeBO:                    StandardFonts.HelveticaBoldOblique,
  'Helvetica-BoldOblique': StandardFonts.HelveticaBoldOblique,
  TiRo:                    StandardFonts.TimesRoman,
  'Times-Roman':           StandardFonts.TimesRoman,
  TiBo:                    StandardFonts.TimesBold,
  'Times-Bold':            StandardFonts.TimesBold,
  TiIt:                    StandardFonts.TimesItalic,
  'Times-Italic':          StandardFonts.TimesItalic,
  TiBI:                    StandardFonts.TimesBoldItalic,
  'Times-BoldItalic':      StandardFonts.TimesBoldItalic,
  Cour:                    StandardFonts.Courier,
  Courier:                 StandardFonts.Courier,
  CoBo:                    StandardFonts.CourierBold,
  'Courier-Bold':          StandardFonts.CourierBold,
  CoOb:                    StandardFonts.CourierOblique,
  'Courier-Oblique':       StandardFonts.CourierOblique,
  CoBO:                    StandardFonts.CourierBoldOblique,
  'Courier-BoldOblique':   StandardFonts.CourierBoldOblique,
  Symbol:                  StandardFonts.Symbol,
  ZaDb:                    StandardFonts.ZapfDingbats,
  ZapfDingbats:            StandardFonts.ZapfDingbats,
};

/** Embed a standard font once per generatePdf call; non-standard names → null. */
async function getOrEmbedFont(doc, cache, fontAlias) {
  if (!fontAlias) return null;
  if (cache.has(fontAlias)) return cache.get(fontAlias);
  const stdFont = STD_FONT_MAP[fontAlias];
  if (!stdFont) return null;
  const font = await doc.embedFont(stdFont);
  cache.set(fontAlias, font);
  return font;
}

/** Convert a [r, g, b] float array to a pdf-lib rgb Color. */
function toRgb(arr) {
  return arr ? rgb(arr[0], arr[1], arr[2]) : undefined;
}

/**
 * Return geometry values corrected for pdf-lib's border-width inset.
 *
 * pdf-lib stores the widget /Rect shifted inward by borderWidth/2:
 *   x_stored = user_x - bw/2,  width_stored = user_width + bw
 *
 * analyzePdf reads /Rect directly (stored values), so we must invert that
 * relationship when writing: user_x = spec.x + bw/2, user_width = spec.width - bw.
 * This keeps coordinates stable across round-trips.
 *
 * Radio groups always default to bw=1 inside pdf-lib even when borderWidth is
 * passed as undefined; every other type is given bw=0 explicitly so there is
 * no inset and no drift when no border is set in the spec.
 */
function fieldGeometry(spec, wt) {
  const bw   = spec.border_width ?? (wt === 'radio' ? 1 : 0);
  const half = bw / 2;
  return {
    x:           spec.x + half,
    y:           spec.y + half,
    width:       (spec.width  ?? 100) - bw,
    height:      (spec.height ?? 20)  - bw,
    size:        (spec.size   ?? 14)  - bw,
    borderWidth: bw,
  };
}

/**
 * Create a signature field by repurposing createTextField and patching /FT.
 * @cantoo/pdf-lib has no public createSignature() method; patch /FT after
 * createTextField using the high-level API for everything except /FT /Sig.
 */
function createSignatureField(doc, form, page, spec) {
  const geo   = fieldGeometry(spec, 'signature');
  const field = form.createTextField(spec.name);
  field.addToPage(page, {
    x:           geo.x,
    y:           geo.y,
    width:       geo.width,
    height:      geo.height,
    borderWidth: geo.borderWidth,
  });
  // Patch /FT on both the acroField dict and each widget dict.
  // This single low-level write is unavoidable: pdf-lib exposes no
  // createSignature() and therefore no other way to produce /FT /Sig.
  field.acroField.dict.set(PDFName.of('FT'), PDFName.of('Sig'));
  for (const widget of field.acroField.getWidgets()) {
    widget.dict.set(PDFName.of('FT'), PDFName.of('Sig'));
    try { widget.dict.delete(PDFName.of('DA')); } catch { /* no-op */ }
  }
  try { field.acroField.dict.delete(PDFName.of('DA')); } catch { /* no-op */ }
  return field;
}

/**
 * Embed form fields defined by fieldSpecs into the PDF and return the
 * modified PDF bytes.
 *
 * The output PDF has NeedAppearances=true so that PDF viewers and the fill
 * service regenerate field appearances from /DA strings on open.
 *
 * Page content is copied into a fresh PDFDocument before fields are rebuilt.
 * In-place save on large templates appends orphaned AcroForm revisions and
 * grows the file on every re-export; copying pages avoids that accumulation.
 *
 * Existing /Widget annotations are stripped before removeField + re-create so
 * orphan page widgets (empty AcroForm /Fields) are not duplicated.  Registered
 * fields are pruned from /Annots by @cantoo/pdf-lib removeField().
 *
 * Note: rebuilding every field can still grow large templates versus the
 * original producer objects; prefer in-place /Rect patches when only positions
 * change on bundled lean templates.
 *
 * @param {ArrayBuffer|Uint8Array} arrayBuffer  — original PDF bytes
 * @param {object[]}               fieldSpecs   — field definition objects
 * @returns {Uint8Array}
 */
export async function generatePdf(arrayBuffer, fieldSpecs) {
  const bytes = arrayBuffer instanceof Uint8Array
    ? arrayBuffer
    : new Uint8Array(arrayBuffer);

  const srcDoc      = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const doc         = await PDFDocument.create();
  const copiedPages = await doc.copyPages(srcDoc, srcDoc.getPageIndices());
  copiedPages.forEach((page) => doc.addPage(page));

  stripWidgetAnnotationsFromPages(doc);

  const form     = doc.getForm();
  const docPages = doc.getPages();

  for (const f of form.getFields()) {
    try { form.removeField(f); } catch { /* ignore individual failures */ }
  }

  // Cache embedded fonts within this call to avoid duplicating font objects.
  const fontCache = new Map();
  /** @type {import('@cantoo/pdf-lib').PDFFont | null} */
  let defaultCombFont = null;

  for (const spec of fieldSpecs) {
    const wt      = (spec.widget_type ?? 'text').toLowerCase();
    const name    = spec.name;
    const pageIdx = Math.max(0, (spec.page_number ?? 1) - 1);
    const page    = docPages[Math.min(pageIdx, docPages.length - 1)];

    try {
      const font = await getOrEmbedFont(doc, fontCache, spec.font);

      if (wt === 'text') {
        const geo   = fieldGeometry(spec, wt);
        const field = form.createTextField(name);
        const isComb = isCombTextFieldSpec(spec);
        // Flags and geometry that don't require /DA can be set before addToPage.
        if (spec.alignment != null && !isComb) field.setAlignment(spec.alignment);
        if (spec.multiline)         field.enableMultiline();
        // MaxLen must exist before enableCombing (PDF + pdf-lib requirement).
        if (spec.max_length > 0)    field.setMaxLength(spec.max_length);
        if (isComb)                 field.enableCombing();
        // addToPage creates /DA; setFontSize requires /DA to already exist.
        field.addToPage(page, {
          x:               geo.x,
          y:               geo.y,
          width:           geo.width,
          height:          geo.height,
          font:            font ?? undefined,
          textColor:       toRgb(spec.font_color),
          backgroundColor: toRgb(spec.bg_color),
          borderColor:     toRgb(spec.border_color),
          borderWidth:     geo.borderWidth,
        });
        if (spec.font_size > 0 && !isComb) field.setFontSize(spec.font_size);
        if (spec.required)      field.enableRequired();
        if (isComb) {
          const combFont = font ?? defaultCombFont ?? await getOrEmbedFont(doc, fontCache, 'Helv');
          if (!defaultCombFont && combFont) defaultCombFont = combFont;
          if (combFont) {
            finalizeCombTextField(field, spec, geo, combFont, form);
          }
        }

      } else if (wt === 'checkbox') {
        const geo   = fieldGeometry(spec, wt);
        const field = form.createCheckBox(name);
        field.addToPage(page, {
          x:               geo.x,
          y:               geo.y,
          width:           geo.size,
          height:          geo.size,
          backgroundColor: toRgb(spec.bg_color),
          borderColor:     toRgb(spec.border_color),
          borderWidth:     geo.borderWidth,
        });
        if (spec.required) field.enableRequired();

      } else if (wt === 'dropdown') {
        const geo   = fieldGeometry(spec, wt);
        const field = form.createDropdown(name);
        if (spec.options?.length) {
          field.setOptions(spec.options.map((o) =>
            Array.isArray(o) ? (o[1] ?? o[0]) : String(o),
          ));
        }
        field.addToPage(page, {
          x:               geo.x,
          y:               geo.y,
          width:           geo.width,
          height:          geo.height,
          font:            font ?? undefined,
          textColor:       toRgb(spec.font_color),
          backgroundColor: toRgb(spec.bg_color),
          borderColor:     toRgb(spec.border_color),
          borderWidth:     geo.borderWidth,
        });
        // setFontSize requires /DA to exist (created by addToPage above)
        if (spec.font_size > 0) field.setFontSize(spec.font_size);
        if (spec.required)      field.enableRequired();

      } else if (wt === 'radio') {
        const geo   = fieldGeometry(spec, wt);
        const xArr  = Array.isArray(spec.x) ? spec.x : [spec.x];
        const yArr  = Array.isArray(spec.y) ? spec.y : [spec.y];
        const group = form.createRadioGroup(name);
        for (let i = 0; i < xArr.length; i++) {
          group.addOptionToPage(`option_${i + 1}`, page, {
            x:               xArr[i] + geo.borderWidth / 2,
            y:               (yArr[i] ?? yArr[0]) + geo.borderWidth / 2,
            width:           geo.size,
            height:          geo.size,
            backgroundColor: toRgb(spec.bg_color),
            borderColor:     toRgb(spec.border_color),
            borderWidth:     geo.borderWidth,
          });
        }
        if (spec.required) group.enableRequired();

      } else if (wt === 'signature') {
        createSignatureField(doc, form, page, spec);

      } else {
        continue; // skip unknown / removed types (e.g. lingering 'image')
      }

    } catch (err) {
      console.warn(`[pdf-form] skipped field "${name}": ${err.message}`);
    }
  }

  // Set NeedAppearances=true — instructs viewers and the fill service to
  // regenerate field appearances from /DA rather than using pdf-lib's
  // pre-rendered appearance streams.  No high-level API exists for this in
  // @cantoo/pdf-lib, so a single low-level dict write is unavoidable here.
  form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True);

  // Skip pdf-lib's automatic appearance rebuild on save; NeedAppearances
  // delegates rendering to the viewer instead.
  return doc.save({ updateFieldAppearances: false });
}
