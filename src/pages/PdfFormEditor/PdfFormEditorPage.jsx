/**
 * PdfFormEditorPage
 *
 * Visual PDF form field editor.
 *
 * Flow:
 *  1. User drops / selects a PDF (and when field mapping is enabled, a mapping JSON too)
 *     → backend analyze call → pages + existing fields loaded; mapping JSON pre-fills bindings
 *  2. Pages rendered via pdfjs-dist; fields overlaid as draggable/resizable boxes
 *  3. User adds, edits, deletes, merges, splits fields
 *  4. Download → backend generate call → returns PDF with all fields embedded
 *
 * Field state is kept in PDF coordinate space (origin = bottom-left, unit = points).
 *
 * Field mapping (optional feature):
 *  Enabled only when VITE_ENABLE_FIELD_MAPPING=true (default: false).
 *  When enabled:
 *  - Embedded in the host SPA: pass `hostIntegration` props (registry, optional PDF + mapping).
 *  - Standalone page inside an iframe: parent can push registry via postMessage:
 *    parent → iframe:  { channel: 'pdf-form-editor', type: 'INIT_MAPPING', registry: {...} }
 *    iframe → parent:  { channel: 'pdf-form-editor', type: 'EDITOR_READY' }
 */

import React, {
  useState,
  useCallback,
  useRef,
  useEffect,
} from 'react';
import PropTypes from 'prop-types';
import * as pdfjsLib from 'pdfjs-dist';
import { configurePdfjsWorker } from '../../utils/configurePdfjsWorker';
import { analyzePdf, generatePdf } from '../../services/pdfFormService';
import { useTheme } from '../../hooks/useTheme';
import { usePdfFormEditorKeyboard } from '../../hooks/usePdfFormEditorKeyboard';
import FieldTypeToolbar from './components/FieldTypeToolbar';
import PdfPageCanvas from './components/PdfPageCanvas';
import FieldPropertiesPanel from './components/FieldPropertiesPanel';
import { isBulkEditableKey } from './utils/bulkFieldProperties';
import { DEFAULT_TEXT_FIELD_FONT_SIZE_PT } from './utils/textFieldLayout';
import SplitFieldModal from './components/SplitFieldModal';
import KeyboardShortcutsFloating from './components/KeyboardShortcutsFloating';
import {
  buildProviderArgsPlaceholdersByName,
  normalizeMappingsForEditor,
  stringifyMappingDownloadPayload,
} from './utils/mappingDownloadSerialization';

// ── Utilities ─────────────────────────────────────────────────────────────────

function uid() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Build a new field object, seeding style properties from the document's
 * dominant style so new fields visually match the existing ones by default.
 * Any explicit style the user later sets in the properties panel overwrites
 * these defaults because the field object is mutated via handleFieldChange.
 */
function defaultField(widget_type, page_number, x, y, width, height, documentStyle = {}) {
  // Do not seed `font` from document_style — new fields inherit AcroForm /DA until the user picks a font.
  const documentStyleNoFont = { ...documentStyle };
  delete documentStyleNoFont.font;
  const base = {
    id: uid(),
    widget_type,
    name: `${widget_type}_${Date.now()}`,
    page_number,
    required: false,
    tooltip: '',
    ...documentStyleNoFont,
  };
  if (widget_type === 'checkbox') return { ...base, x, y, size: Math.min(width, height) };
  if (widget_type === 'radio')    return { ...base, x: [x], y: [y], size: Math.min(width, height) };
  return { ...base, x, y, width, height };
}

/**
 * Same rule as backend `_mapping_key_from_pdf`: replace trailing `.pdf` with `.mapping.json`
 * (e.g. Form.pdf → Form.mapping.json). If there is no `.pdf` suffix, append `.mapping.json`.
 */
function mappingDownloadFilename(pdfFileName) {
  if (!pdfFileName || typeof pdfFileName !== 'string') return 'document.mapping.json';
  const name = pdfFileName.trim();
  if (!name) return 'document.mapping.json';
  if (/\.pdf$/i.test(name)) {
    return name.replace(/\.pdf$/i, '.mapping.json');
  }
  return `${name}.mapping.json`;
}

/**
 * Parse mapping JSON (same shape as download: { version: 1, fields: { [name]: FieldBinding } }).
 */
function parseMappingJsonFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Mapping file is not valid JSON.' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Mapping file must be a JSON object.' };
  }
  const { fields } = data;
  if (fields == null || typeof fields !== 'object' || Array.isArray(fields)) {
    return { ok: false, error: 'Mapping file must include a "fields" object (same format as Download mapping).' };
  }
  return { ok: true, data: { version: data.version ?? 1, fields: normalizeMappingsForEditor(fields) } };
}

function isPdfFile(file) {
  return file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || ''));
}

function isJsonMappingFile(file) {
  return file && (file.type === 'application/json' || /\.json$/i.test(file.name || ''));
}

/** Dark-mode friendly upload card (color-scheme helps native controls in supporting browsers). */
function uploadDropCardStyle(isDark, extra = {}) {
  return {
    border: `2px dashed ${isDark ? '#64748b' : '#cbd5e1'}`,
    borderRadius: 12,
    textAlign: 'center',
    background: isDark ? '#1e293b' : '#fff',
    colorScheme: isDark ? 'dark' : 'light',
    boxShadow: isDark ? 'inset 0 1px 0 rgba(255,255,255,0.04)' : '0 1px 3px rgba(15,23,42,0.06)',
    ...extra,
  };
}

function filePickerRowStyle(isDark) {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
    padding: '10px 12px',
    borderRadius: 8,
    border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`,
    background: isDark ? '#0f172a' : '#f8fafc',
    minHeight: 44,
  };
}

function fileChooseControlStyle(isDark) {
  return {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '8px 16px',
    borderRadius: 6,
    fontSize: 12,
    fontWeight: 600,
    flexShrink: 0,
    background: isDark ? '#334155' : '#e2e8f0',
    color: isDark ? '#f8fafc' : '#1e293b',
    border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
    cursor: 'pointer',
    userSelect: 'none',
  };
}

function hiddenFileInputOverlayStyle() {
  return {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    opacity: 0,
    cursor: 'pointer',
    fontSize: 0,
  };
}

function helpCodeStyle(isDark) {
  return {
    fontSize: 11,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    padding: '2px 6px',
    borderRadius: 4,
    background: isDark ? '#0f172a' : '#f1f5f9',
    color: isDark ? '#7dd3fc' : '#0c4a6e',
    border: `1px solid ${isDark ? '#1e3a5f' : '#e2e8f0'}`,
  };
}

function boundingUnion(fields) {
  const xs    = fields.map((f) => f.x);
  const ys    = fields.map((f) => f.y);
  const x2s   = fields.map((f) => f.x + (f.width ?? f.size ?? 14));
  const y2s   = fields.map((f) => f.y + (f.height ?? f.size ?? 14));
  const x     = Math.min(...xs);
  const y     = Math.min(...ys);
  const width  = Math.max(...x2s) - x;
  const height = Math.max(...y2s) - y;
  return { x, y, width, height };
}

// ── Data mapping UI (single switch; Vite injects at build time) ────────────────
const MAPPING_ENABLED = import.meta.env.VITE_ENABLE_FIELD_MAPPING === 'true';

// Detect whether the page is embedded inside an iframe.
function isEmbedded() {
  try { return window.self !== window.top; } catch { return true; }
}

const POSTMESSAGE_CHANNEL = 'pdf-form-editor';

// ── Component ─────────────────────────────────────────────────────────────────

export default function PdfFormEditorPage({ hostIntegration, workerSrc } = {}) {
  useEffect(() => {
    configurePdfjsWorker(workerSrc);
  }, [workerSrc]);

  const { isDark } = useTheme();

  // Raw file + pdfjs document
  const [pdfFile, setPdfFile]     = useState(null);
  const [pdfDoc, setPdfDoc]       = useState(null);
  const [pdfBytes, setPdfBytes]   = useState(null);

  // Pages and fields
  const [pages, setPages]               = useState([]);
  const [fields, setFields]             = useState([]);
  // Dominant style inferred from the document's existing fields — used as
  // defaults when the user adds a new field so it matches the document.
  const [documentStyle, setDocumentStyle] = useState({});

  // Selection
  const [selectedIds, setSelectedIds] = useState(new Set());

  // Active tool (field type to place, or null)
  const [activeTool, setActiveTool] = useState(null);

  /** True while user drags a region on the PDF to set background color from averaged pixels */
  const [bgColorSampling, setBgColorSampling] = useState(false);

  // End sampling if the user picks a field type from the toolbar (placement mode)
  useEffect(() => {
    if (bgColorSampling && activeTool != null) {
      setBgColorSampling(false);
    }
  }, [activeTool, bgColorSampling]);

  // Split modal
  const [splitTarget, setSplitTarget] = useState(null);

  // Keyboard shortcuts floating panel (PDF canvas area; open by default when a PDF is shown)
  const [keyboardShortcutsOpen, setKeyboardShortcutsOpen] = useState(false);

  // Loading / error states
  const [analyzing, setAnalyzing]   = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError]           = useState('');

  // ── Mapping state (only relevant when MAPPING_ENABLED) ────────────────────
  // mappings: { [fieldName: string]: FieldBinding }
  const [mappings, setMappings]     = useState({});
  // Registry pushed from parent via postMessage
  const [registry, setRegistry]     = useState(null);
  // whether we are running inside an iframe (determined once on mount)
  const embedded = useRef(isEmbedded());

  const dropRef = useRef(null);
  const canvasAreaRef = useRef(null);
  /** When mapping upload is enabled: companion file ready before combined load */
  const pendingPdfForMappingRef = useRef(null);
  const pendingMappingPayloadRef = useRef(null);
  const pendingMappingFileNameRef = useRef('');
  const [mappingUploadFileName, setMappingUploadFileName] = useState('');
  const [pendingPdfLabel, setPendingPdfLabel] = useState('');
  const [pendingMappingLabel, setPendingMappingLabel] = useState('');
  const [uploadInputsKey, setUploadInputsKey] = useState(0);
  const [pendingEmbeddedInit, setPendingEmbeddedInit] = useState(null);

  // ── Host SPA integration (same React tree; replaces postMessage for init) ─

  useEffect(() => {
    if (hostIntegration === undefined) return;

    setRegistry(hostIntegration.registry ?? { expressions: [], providers: [] });
    setMappings(normalizeMappingsForEditor(hostIntegration.mapping?.fields));

    if (hostIntegration.pdfBytes && hostIntegration.pdfFileName) {
      setPendingEmbeddedInit({
        pdfBytes: hostIntegration.pdfBytes,
        pdfFileName: hostIntegration.pdfFileName,
        mapping: hostIntegration.mapping ?? null,
        mappingFileName: hostIntegration.mappingFileName || '',
      });
    } else {
      setPendingEmbeddedInit(null);
    }
  }, [hostIntegration]);

  // ── postMessage bridge (standalone app embedded in a foreign iframe) ────

  useEffect(() => {
    if (hostIntegration !== undefined || !MAPPING_ENABLED) return;

    function handleMessage(event) {
      const msg = event.data;
      if (!msg || msg.channel !== POSTMESSAGE_CHANNEL) return;
      if (msg.type === 'INIT_MAPPING') {
        setRegistry(
          msg.registry ?? { expressions: [], providers: [] },
        );
        if (msg.mapping) {
          setMappings(normalizeMappingsForEditor(msg.mapping.fields));
        }
        if (msg.pdfBytes && msg.pdfFileName) {
          setPendingEmbeddedInit({
            pdfBytes: msg.pdfBytes,
            pdfFileName: msg.pdfFileName,
            mapping: msg.mapping ?? null,
            mappingFileName: msg.mappingFileName || '',
          });
        }
      }
    }

    window.addEventListener('message', handleMessage);

    if (embedded.current) {
      window.parent.postMessage(
        { channel: POSTMESSAGE_CHANNEL, type: 'EDITOR_READY' },
        '*',
      );
    }

    return () => window.removeEventListener('message', handleMessage);
  }, [hostIntegration]);

  const handleBindingChange = useCallback((fieldName, binding) => {
    setMappings((prev) => ({ ...prev, [fieldName]: binding }));
  }, []);

  // ── Load PDF ───────────────────────────────────────────────────────────────

  const loadPdf = useCallback(async (file, mappingPayload = null) => {
    setError('');
    setAnalyzing(true);
    setFields([]);
    setPages([]);
    setDocumentStyle({});
    setSelectedIds(new Set());
    setActiveTool(null);
    setMappings({});

    try {
      // Read bytes for pdfjs rendering + pdf-lib analysis.
      // pdf.js transfers the underlying ArrayBuffer to the worker, which
      // detaches it on this thread — the same Uint8Array must not be reused
      // for PDFDocument.load (pdf-lib) or it sees empty data ("No PDF header").
      const arrayBuffer = await file.arrayBuffer();
      const bytesForPdfjs = new Uint8Array(arrayBuffer);
      const bytesForLib = bytesForPdfjs.slice();
      setPdfBytes(bytesForLib);

      const doc = await pdfjsLib.getDocument({ data: bytesForPdfjs }).promise;
      setPdfDoc(doc);

      // Analyze page dims + existing fields in-browser (no backend required)
      const result = await analyzePdf(bytesForLib);
      setPages(result.pages);
      setFields(result.fields.map((f) => ({ ...f, id: uid() })));
      setDocumentStyle(result.document_style || {});
      if (mappingPayload?.fields && typeof mappingPayload.fields === 'object') {
        setMappings(normalizeMappingsForEditor(mappingPayload.fields));
      }
    } catch (err) {
      setError(err?.response?.data?.detail ?? err.message ?? 'Failed to analyze PDF.');
      setPdfFile(null);
      setPdfDoc(null);
      setMappings({});
      if (MAPPING_ENABLED) {
        pendingPdfForMappingRef.current = null;
        pendingMappingPayloadRef.current = null;
        pendingMappingFileNameRef.current = '';
        setMappingUploadFileName('');
        setPendingPdfLabel('');
        setPendingMappingLabel('');
        setUploadInputsKey((k) => k + 1);
      }
    } finally {
      setAnalyzing(false);
    }
  }, []);

  const tryLoadWithMappingPair = useCallback(async (pdfFile, mappingPayload, mappingFileName) => {
    if (!isPdfFile(pdfFile)) {
      setError('Please select a valid PDF file.');
      return;
    }
    setPdfFile(pdfFile);
    setMappingUploadFileName(mappingFileName || '');
    await loadPdf(pdfFile, mappingPayload);
  }, [loadPdf]);

  const handleFileChange = useCallback(async (file) => {
    if (!file || file.type !== 'application/pdf') {
      setError('Please select a valid PDF file.');
      return;
    }
    setPdfFile(file);
    await loadPdf(file);
  }, [loadPdf]);

  const handleMappingUploadPdfPick = useCallback(async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isPdfFile(file)) {
      setError('Please select a valid PDF file.');
      return;
    }
    setError('');
    pendingPdfForMappingRef.current = file;
    setPendingPdfLabel(file.name);
    const mappingPayload = pendingMappingPayloadRef.current;
    if (mappingPayload) {
      await tryLoadWithMappingPair(file, mappingPayload, pendingMappingFileNameRef.current);
    }
  }, [tryLoadWithMappingPair]);

  const handleMappingUploadJsonPick = useCallback(async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isJsonMappingFile(file)) {
      setError('Please select a JSON mapping file (e.g. .mapping.json).');
      return;
    }
    setError('');
    let text;
    try {
      text = await file.text();
    } catch (err) {
      setError(err?.message ?? 'Could not read mapping file.');
      return;
    }
    const parsed = parseMappingJsonFile(text);
    if (!parsed.ok) {
      setError(parsed.error);
      pendingMappingPayloadRef.current = null;
      pendingMappingFileNameRef.current = '';
      setPendingMappingLabel('');
      return;
    }
    pendingMappingPayloadRef.current = parsed.data;
    pendingMappingFileNameRef.current = file.name;
    setPendingMappingLabel(file.name);
    const pdfFile = pendingPdfForMappingRef.current;
    if (pdfFile) {
      await tryLoadWithMappingPair(pdfFile, parsed.data, file.name);
    }
  }, [tryLoadWithMappingPair]);

  useEffect(() => {
    if (!pendingEmbeddedInit) return;

    const preloadPdfFile = new File(
      [pendingEmbeddedInit.pdfBytes],
      pendingEmbeddedInit.pdfFileName,
      { type: 'application/pdf' },
    );
    setPdfFile(preloadPdfFile);
    setMappingUploadFileName(pendingEmbeddedInit.mappingFileName || '');
    setPendingPdfLabel(preloadPdfFile.name);
    setPendingMappingLabel(pendingEmbeddedInit.mappingFileName || '');
    pendingPdfForMappingRef.current = preloadPdfFile;
    pendingMappingPayloadRef.current = pendingEmbeddedInit.mapping;
    pendingMappingFileNameRef.current = pendingEmbeddedInit.mappingFileName || '';
    loadPdf(preloadPdfFile, pendingEmbeddedInit.mapping);
    setPendingEmbeddedInit(null);
  }, [loadPdf, pendingEmbeddedInit]);

  // ── Drag-and-drop on upload zone ───────────────────────────────────────────

  useEffect(() => {
    const el = dropRef.current;
    if (!el) return;
    function prevent(ev) { ev.preventDefault(); ev.stopPropagation(); }
    function onDrop(ev) {
      prevent(ev);
      if (MAPPING_ENABLED) {
        const files = Array.from(ev.dataTransfer?.files || []);
        const pdfs = files.filter((f) => isPdfFile(f));
        const jsons = files.filter((f) => isJsonMappingFile(f));
        if (pdfs.length !== 1 || jsons.length !== 1) {
          setError('Drop exactly one PDF file and one mapping JSON file.');
          return;
        }
        (async () => {
          let text;
          try {
            text = await jsons[0].text();
          } catch (err) {
            setError(err?.message ?? 'Could not read mapping file.');
            return;
          }
          const parsed = parseMappingJsonFile(text);
          if (!parsed.ok) {
            setError(parsed.error);
            return;
          }
          pendingPdfForMappingRef.current = pdfs[0];
          pendingMappingPayloadRef.current = parsed.data;
          setPendingPdfLabel(pdfs[0].name);
          setPendingMappingLabel(jsons[0].name);
          await tryLoadWithMappingPair(pdfs[0], parsed.data, jsons[0].name);
        })();
        return;
      }
      const file = ev.dataTransfer?.files?.[0];
      if (file) handleFileChange(file);
    }
    el.addEventListener('dragover', prevent);
    el.addEventListener('drop', onDrop);
    return () => { el.removeEventListener('dragover', prevent); el.removeEventListener('drop', onDrop); };
  }, [handleFileChange, tryLoadWithMappingPair]);

  // ── Field mutations ────────────────────────────────────────────────────────

  const handleFieldPlace = useCallback((widget_type, page_number, x, y, width, height) => {
    const existing = fields.filter(
      (f) => f.widget_type === 'radio' && f.page_number === page_number && selectedIds.has(f.id)
    );

    if (widget_type === 'radio' && existing.length === 1) {
      // Append button to existing selected radio group
      const target = existing[0];
      setFields((prev) =>
        prev.map((f) =>
          f.id === target.id
            ? { ...f, x: [...(f.x ?? []), x], y: [...(f.y ?? []), y] }
            : f,
        ),
      );
    } else {
      const newField = defaultField(widget_type, page_number, x, y, width, height, documentStyle);
      setFields((prev) => [...prev, newField]);
      setSelectedIds(new Set([newField.id]));
    }
  }, [fields, selectedIds, documentStyle]);

  const handleFieldMove = useCallback((id, newX, newY, radioIdx) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        if (f.widget_type === 'radio' && Array.isArray(f.x) && radioIdx !== undefined) {
          const xs = [...f.x]; const ys = [...f.y];
          xs[radioIdx] = newX; ys[radioIdx] = newY;
          return { ...f, x: xs, y: ys };
        }
        return { ...f, x: newX, y: newY };
      }),
    );
  }, []);

  const handleFieldResize = useCallback((id, newX, newY, newW, newH) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        if (f.widget_type === 'checkbox' || f.widget_type === 'radio') {
          return { ...f, x: newX, y: newY, size: Math.min(newW, newH) };
        }
        return { ...f, x: newX, y: newY, width: newW, height: newH };
      }),
    );
  }, []);

  const handleFieldSelect = useCallback((id, shiftKey) => {
    setSelectedIds((prev) => {
      if (shiftKey) {
        const next = new Set(prev);
        next.has(id) ? next.delete(id) : next.add(id);
        return next;
      }
      // Plain click: always select this field. (Do not toggle off when already
      // selected: React 18 Strict Mode invokes this updater twice in dev; a
      // "click again to deselect" rule would clear selection on the 2nd call.)
      // Deselect via empty canvas click or Escape.
      return new Set([id]);
    });
  }, []);

  const handleBeginBgColorSample = useCallback(() => {
    setActiveTool(null);
    setBgColorSampling(true);
  }, []);

  const handleDocumentStyleChange = useCallback((key, value) => {
    setDocumentStyle((prev) => {
      const next = { ...prev };
      if (key === 'font_size' && (value == null || value === DEFAULT_TEXT_FIELD_FONT_SIZE_PT)) {
        delete next.font_size;
      } else {
        next[key] = value;
      }
      return next;
    });
  }, []);

  const handleFieldChange = useCallback((key, value) => {
    // Mappings are keyed by AcroForm field name — keep bindings when the user renames.
    if (
      MAPPING_ENABLED
      && key === 'name'
      && selectedIds.size === 1
    ) {
      const onlyId = [...selectedIds][0];
      const target = fields.find((f) => f.id === onlyId);
      const oldName = target?.name;
      const newName = value == null ? '' : String(value);
      if (target && typeof oldName === 'string' && oldName !== newName) {
        setMappings((prev) => {
          if (!Object.prototype.hasOwnProperty.call(prev, oldName)) return prev;
          const next = { ...prev };
          const binding = next[oldName];
          delete next[oldName];
          next[newName] = binding;
          return next;
        });
      }
    }

    setFields((prev) => {
      if (selectedIds.size > 1) {
        const selected = prev.filter((field) => selectedIds.has(field.id));
        const types = new Set(selected.map((field) => field.widget_type));
        if (types.size > 1) return prev;
      }
      return prev.map((f) => {
        const applyUpdate = (field) => {
          if (value == null && key === 'font_size') {
            if (!Object.prototype.hasOwnProperty.call(field, 'font_size')) return field;
            const { font_size: _removed, ...rest } = field;
            return rest;
          }
          return { ...field, [key]: value };
        };

        if (selectedIds.size <= 1) {
          const onlyId = selectedIds.size === 1 ? [...selectedIds][0] : null;
          if (onlyId == null || f.id !== onlyId) return f;
          return applyUpdate(f);
        }
        if (!selectedIds.has(f.id)) return f;
        if (!isBulkEditableKey(f.widget_type, key)) return f;
        return applyUpdate(f);
      });
    });
  }, [selectedIds, fields]);

  const handleColorSampleComplete = useCallback((rgb01) => {
    setBgColorSampling(false);
    handleFieldChange('bg_color', rgb01);
  }, [handleFieldChange]);

  const handleDelete = useCallback(() => {
    if (MAPPING_ENABLED) {
      const namesToDrop = fields
        .filter((f) => selectedIds.has(f.id))
        .map((f) => f.name);
      if (namesToDrop.length > 0) {
        setMappings((prev) => {
          const next = { ...prev };
          namesToDrop.forEach((n) => { delete next[n]; });
          return next;
        });
      }
    }
    setFields((prev) => prev.filter((f) => !selectedIds.has(f.id)));
    setSelectedIds(new Set());
  }, [selectedIds, fields]);

  usePdfFormEditorKeyboard({
    selectedIds,
    setSelectedIds,
    setActiveTool,
    setFields,
    onDeleteSelected: handleDelete,
    bgColorSampling,
    setBgColorSampling,
  });

  // ── Merge ──────────────────────────────────────────────────────────────────

  const handleMerge = useCallback(() => {
    const selected = fields.filter((f) => selectedIds.has(f.id));
    if (selected.length < 2) return;
    const { x, y, width, height } = boundingUnion(selected);
    const merged = {
      ...selected[0],
      id: uid(),
      x, y, width, height,
      name: `${selected[0].name}_merged`,
    };
    setFields((prev) => [
      ...prev.filter((f) => !selectedIds.has(f.id)),
      merged,
    ]);
    if (MAPPING_ENABLED) {
      setMappings((prev) => {
        const next = { ...prev };
        let carried = null;
        for (const f of selected) {
          const b = prev[f.name];
          if (b != null && typeof b === 'object') {
            carried = b;
            break;
          }
        }
        selected.forEach((f) => { delete next[f.name]; });
        if (carried) {
          next[merged.name] = carried;
        }
        return next;
      });
    }
    setSelectedIds(new Set([merged.id]));
  }, [fields, selectedIds]);

  // ── Split ──────────────────────────────────────────────────────────────────

  const handleSplitRequest = useCallback(() => {
    const [id] = selectedIds;
    const target = fields.find((f) => f.id === id);
    if (!target || target.widget_type !== 'text') return;
    setSplitTarget(target);
  }, [fields, selectedIds]);

  const handleSplitConfirm = useCallback(({ direction, count }) => {
    if (!splitTarget) return;
    // Use latest field from state so name/geometry match after edits while the modal is open.
    const current = fields.find((f) => f.id === splitTarget.id);
    if (!current || current.widget_type !== 'text') {
      setSplitTarget(null);
      return;
    }
    const { x, y, width, height, name } = current;
    const newFields = Array.from({ length: count }, (_, i) => {
      const sliceW = direction === 'horizontal' ? width / count : width;
      const sliceH = direction === 'vertical'   ? height / count : height;
      const sliceX = direction === 'horizontal' ? x + i * sliceW : x;
      const sliceY = direction === 'vertical'   ? y + i * sliceH : y;
      return {
        ...current,
        id: uid(),
        name: `${name}_${i}`,
        x: sliceX,
        y: sliceY,
        width: sliceW,
        height: sliceH,
        max_length: 1,
      };
    });
    setFields((prev) => [
      ...prev.filter((f) => f.id !== splitTarget.id),
      ...newFields,
    ]);
    if (MAPPING_ENABLED) {
      setMappings((prev) => {
        const base = prev[name];
        const next = { ...prev };
        delete next[name];
        if (base && typeof base === 'object') {
          const expression = base.expression ?? '';
          const provider = base.provider ?? '';
          const provider_args = base.provider_args ?? null;
          const fallback = base.fallback ?? '';
          const priorTransforms = Array.isArray(base.transforms) ? base.transforms : [];
          for (let i = 0; i < count; i += 1) {
            next[`${name}_${i}`] = {
              expression,
              provider,
              provider_args,
              fallback,
              transforms: [...priorTransforms, { name: 'char_at', arg: i }],
            };
          }
        }
        return next;
      });
    }
    setSelectedIds(new Set(newFields.map((f) => f.id)));
    setSplitTarget(null);
  }, [splitTarget, fields]);

  // ── Download ───────────────────────────────────────────────────────────────

  /** Trigger a file download from a blob (append anchor — required by some browsers, esp. in iframes). */
  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    // setAttribute keeps compound extensions like .mapping.json intact in more browsers
    a.setAttribute('download', filename);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const handleDownloadMapping = useCallback(() => {
    if (!pdfFile) return;
    const providerArgsPlaceholdersByName = buildProviderArgsPlaceholdersByName(registry);
    const json = stringifyMappingDownloadPayload(
      { version: 1, fields: mappings },
      { providerArgsPlaceholdersByName },
    );
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    triggerBlobDownload(blob, mappingDownloadFilename(pdfFile.name));
  }, [pdfFile, mappings, registry]);

  const handleDownload = useCallback(async () => {
    if (!pdfFile) return;
    setGenerating(true);
    setError('');
    try {
      const exportFields = fields.map(({ id, ...rest }) => rest);
      const outputBytes = await generatePdf(pdfBytes, exportFields);
      const blob = new Blob([outputBytes], { type: 'application/pdf' });
      triggerBlobDownload(blob, pdfFile.name);
    } catch (err) {
      setError(err?.response?.data?.detail ?? err.message ?? 'Failed to generate PDF.');
    } finally {
      setGenerating(false);
    }
  }, [pdfFile, pdfBytes, fields]);

  // ── Deselect on canvas background click ───────────────────────────────────

  const handleCanvasAreaClick = useCallback((e) => {
    if (e.target === e.currentTarget) setSelectedIds(new Set());
  }, []);

  // ── Derived ────────────────────────────────────────────────────────────────

  const singleSelected = selectedIds.size === 1
    ? fields.find((f) => f.id === [...selectedIds][0]) ?? null
    : null;

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: isDark ? '#0b1220' : '#f1f5f9', overflow: 'hidden' }}>
      {/* Page header */}
      <div style={{ padding: '12px 20px', borderBottom: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`, background: isDark ? '#0f172a' : '#fff', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: isDark ? '#e2e8f0' : '#1e293b' }}>PDF Form Editor</h1>
        {pdfFile && (
          <span style={{ fontSize: 12, color: isDark ? '#94a3b8' : '#64748b' }}>
            — {pdfFile.name}
            {MAPPING_ENABLED && mappingUploadFileName ? ` · ${mappingUploadFileName}` : ''}
          </span>
        )}
        <button
          onClick={() => {
            setPdfFile(null);
            setPdfDoc(null);
            setPages([]);
            setFields([]);
            setSelectedIds(new Set());
            setError('');
            setMappings({});
            pendingPdfForMappingRef.current = null;
            pendingMappingPayloadRef.current = null;
            pendingMappingFileNameRef.current = '';
            setMappingUploadFileName('');
            setPendingPdfLabel('');
            setPendingMappingLabel('');
            setUploadInputsKey((k) => k + 1);
          }}
          style={{ marginLeft: 'auto', fontSize: 12, color: isDark ? '#cbd5e1' : '#94a3b8', background: 'none', border: 'none', cursor: 'pointer' }}
        >
          {pdfFile ? 'Change file' : ''}
        </button>
      </div>

      {bgColorSampling && (
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '8px 20px',
            fontSize: 12,
            background: isDark ? '#134e4a' : '#ccfbf1',
            borderBottom: `1px solid ${isDark ? '#0f766e' : '#99f6e4'}`,
            color: isDark ? '#99f6e4' : '#115e59',
          }}
        >
          <span>
            Drag a rectangle on the PDF to average the color in that region and apply it as the field background. Press Esc to cancel.
          </span>
          <button
            type="button"
            onClick={() => setBgColorSampling(false)}
            style={{
              flexShrink: 0,
              fontSize: 12,
              fontWeight: 600,
              padding: '4px 10px',
              borderRadius: 6,
              border: `1px solid ${isDark ? '#0d9488' : '#0d9488'}`,
              background: isDark ? '#115e59' : '#fff',
              color: isDark ? '#ecfdf5' : '#0f766e',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
        </div>
      )}

      <FieldTypeToolbar
        activeTool={activeTool}
        setActiveTool={setActiveTool}
        selectedIds={selectedIds}
        fields={fields}
        hasPdf={!!pdfDoc}
        isDark={isDark}
        onDownload={handleDownload}
        onMerge={handleMerge}
        onSplit={handleSplitRequest}
        onDelete={handleDelete}
        mappingEnabled={MAPPING_ENABLED}
        onDownloadMapping={handleDownloadMapping}
      />

      {/* Error banner */}
      {error && (
        <div style={{ background: isDark ? '#3f1d1d' : '#fef2f2', borderBottom: `1px solid ${isDark ? '#7f1d1d' : '#fecaca'}`, padding: '8px 20px', fontSize: 12, color: isDark ? '#fca5a5' : '#dc2626', flexShrink: 0 }}>
          {error}
          <button onClick={() => setError('')} style={{ marginLeft: 12, color: isDark ? '#fca5a5' : '#dc2626', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700 }}>✕</button>
        </div>
      )}

      {/* Main content */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Upload / canvas area — outer shell holds fixed overlay; inner scrolls multi-page PDFs */}
        <div
          ref={canvasAreaRef}
          style={{
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            background: isDark ? '#111827' : '#f8fafc',
          }}
        >
          {pdfDoc && (
            <KeyboardShortcutsFloating
              isDark={isDark}
              open={keyboardShortcutsOpen}
              onOpenChange={setKeyboardShortcutsOpen}
              containerRef={canvasAreaRef}
            />
          )}

          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
            }}
            onClick={handleCanvasAreaClick}
          >
          {!pdfDoc && !analyzing && !MAPPING_ENABLED && (
            <div
              ref={dropRef}
              style={{
                ...uploadDropCardStyle(isDark, { padding: '64px 48px', cursor: 'pointer', maxWidth: 480, width: '100%' }),
              }}
              onClick={() => document.getElementById('pdf-file-input').click()}
            >
              <div style={{ fontSize: 36, marginBottom: 12, filter: isDark ? 'opacity(0.92)' : undefined }}>📄</div>
              <p style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 600, color: isDark ? '#f1f5f9' : '#374151' }}>
                Drop a PDF here or click to upload
              </p>
              <p style={{ margin: 0, fontSize: 12, color: isDark ? '#cbd5e1' : '#64748b' }}>Max 50 MB · PDF only</p>
              <input
                id="pdf-file-input"
                type="file"
                accept="application/pdf"
                style={{ display: 'none' }}
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
            </div>
          )}

          {!pdfDoc && !analyzing && MAPPING_ENABLED && (
            <div
              ref={dropRef}
              style={{
                ...uploadDropCardStyle(isDark, { padding: '48px 40px', maxWidth: 520, width: '100%' }),
              }}
            >
              <div style={{ fontSize: 36, marginBottom: 12, filter: isDark ? 'opacity(0.92)' : undefined }}>📄</div>
              <p style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 600, color: isDark ? '#f1f5f9' : '#374151' }}>
                Select a PDF and a mapping JSON file
              </p>
              <p style={{ margin: '0 0 20px', fontSize: 12, color: isDark ? '#cbd5e1' : '#64748b', lineHeight: 1.5 }}>
                Use the same format as{' '}
                <strong style={{ color: isDark ? '#f8fafc' : '#1e293b', fontWeight: 700 }}>Download mapping</strong>{' '}
                (<code style={helpCodeStyle(isDark)}>fields</code> object).
                You can drop both files here or choose each file below. Max 50 MB · PDF + JSON
              </p>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                  textAlign: 'left',
                  maxWidth: 400,
                  margin: '0 auto',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: isDark ? '#94a3b8' : '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                    PDF file
                  </span>
                  <div style={filePickerRowStyle(isDark)}>
                    <label htmlFor={`pdf-file-input-mapping-${uploadInputsKey}`} style={{ ...fileChooseControlStyle(isDark) }}>
                      <input
                        key={`pdf-${uploadInputsKey}`}
                        id={`pdf-file-input-mapping-${uploadInputsKey}`}
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={handleMappingUploadPdfPick}
                        style={hiddenFileInputOverlayStyle()}
                      />
                      <span style={{ pointerEvents: 'none' }}>Choose file</span>
                    </label>
                    {pendingPdfLabel ? (
                      <span style={{ fontSize: 12, color: isDark ? '#e2e8f0' : '#475569', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pendingPdfLabel}
                      </span>
                    ) : (
                      <span style={{ fontSize: 12, color: isDark ? '#64748b' : '#94a3b8' }}>Required</span>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: isDark ? '#94a3b8' : '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                    Mapping JSON
                  </span>
                  <div style={filePickerRowStyle(isDark)}>
                    <label htmlFor={`mapping-json-input-${uploadInputsKey}`} style={{ ...fileChooseControlStyle(isDark) }}>
                      <input
                        key={`map-${uploadInputsKey}`}
                        id={`mapping-json-input-${uploadInputsKey}`}
                        type="file"
                        accept="application/json,.json"
                        onChange={handleMappingUploadJsonPick}
                        style={hiddenFileInputOverlayStyle()}
                      />
                      <span style={{ pointerEvents: 'none' }}>Choose file</span>
                    </label>
                    {pendingMappingLabel ? (
                      <span style={{ fontSize: 12, color: isDark ? '#e2e8f0' : '#475569', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pendingMappingLabel}
                      </span>
                    ) : (
                      <span style={{ fontSize: 12, color: isDark ? '#64748b' : '#94a3b8' }}>Required</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {analyzing && (
            <div style={{ color: isDark ? '#cbd5e1' : '#64748b', fontSize: 14 }}>Analyzing PDF…</div>
          )}

          {generating && (
            <div style={{
              position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 900,
            }}>
              <div style={{ background: isDark ? '#0f172a' : '#fff', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`, borderRadius: 10, padding: '24px 36px', fontSize: 15, color: isDark ? '#e2e8f0' : '#1e293b', fontWeight: 600 }}>
                Generating PDF…
              </div>
            </div>
          )}

          {pdfDoc && pages.map((pageData) => (
            <PdfPageCanvas
              key={pageData.page_number}
              pdfDoc={pdfDoc}
              pageData={pageData}
              fields={fields.filter((f) => f.page_number === pageData.page_number)}
              selectedIds={selectedIds}
              activeTool={activeTool}
              onFieldPlace={handleFieldPlace}
              onFieldMove={handleFieldMove}
              onFieldResize={handleFieldResize}
              onFieldSelect={handleFieldSelect}
              isDark={isDark}
              mappings={MAPPING_ENABLED ? mappings : {}}
              colorSampleMode={bgColorSampling}
              onColorSampleComplete={handleColorSampleComplete}
            />
          ))}
          </div>
        </div>

        {/* Properties panel — always visible while a PDF is open; content fills when one field is selected */}
        {pdfDoc && (
          <FieldPropertiesPanel
            selectedFields={fields.filter((f) => selectedIds.has(f.id))}
            onFieldChange={handleFieldChange}
            onDelete={handleDelete}
            onRequestBgColorSample={handleBeginBgColorSample}
            isDark={isDark}
            documentStyle={documentStyle}
            onDocumentStyleChange={handleDocumentStyleChange}
            mappingEnabled={MAPPING_ENABLED}
            binding={singleSelected ? (mappings[singleSelected.name] || null) : null}
            onBindingChange={
              singleSelected
                ? (binding) => handleBindingChange(singleSelected.name, binding)
                : undefined
            }
            registry={registry}
          />
        )}
      </div>

      {/* Split modal */}
      {splitTarget && (
        <SplitFieldModal
          fieldName={splitTarget.name}
          onConfirm={handleSplitConfirm}
          onCancel={() => setSplitTarget(null)}
          isDark={isDark}
        />
      )}
    </div>
  );
}

PdfFormEditorPage.propTypes = {
  hostIntegration: PropTypes.shape({
    registry: PropTypes.object,
    mapping: PropTypes.object,
    pdfBytes: PropTypes.instanceOf(ArrayBuffer),
    pdfFileName: PropTypes.string,
    mappingFileName: PropTypes.string,
  }),
  workerSrc: PropTypes.string,
};
