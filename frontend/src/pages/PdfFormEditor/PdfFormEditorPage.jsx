/**
 * PdfFormEditorPage
 *
 * Visual PDF form field editor.
 *
 * Flow:
 *  1. User drops / selects a PDF → backend analyze call → pages + existing fields loaded
 *  2. Pages rendered via pdfjs-dist; fields overlaid as draggable/resizable boxes
 *  3. User adds, edits, deletes, merges, splits fields
 *  4. Download → backend generate call → returns PDF with all fields embedded
 *
 * Field state is kept in PDF coordinate space (origin = bottom-left, unit = points).
 *
 * Field mapping (optional feature):
 *  Enabled when VITE_ENABLE_FIELD_MAPPING=true (default: false).
 *  When embedded in an iframe the parent can push registry data via postMessage:
 *    parent → iframe:  { channel: 'pdf-form-editor', type: 'INIT_MAPPING', registry: {...} }
 *    iframe → parent:  { channel: 'pdf-form-editor', type: 'EDITOR_READY' }
 */

import React, {
  useState,
  useCallback,
  useRef,
  useEffect,
} from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfFormEditorApi from '../../services/pdfFormEditorApi';
import { useTheme } from '../../hooks/useTheme';
import FieldTypeToolbar from './components/FieldTypeToolbar';
import PdfPageCanvas from './components/PdfPageCanvas';
import FieldPropertiesPanel from './components/FieldPropertiesPanel';
import SplitFieldModal from './components/SplitFieldModal';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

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
  const base = {
    id: uid(),
    widget_type,
    name: `${widget_type}_${Date.now()}`,
    page_number,
    required: false,
    tooltip: '',
    ...documentStyle,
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

// ── Mapping feature flag ───────────────────────────────────────────────────────
// Set VITE_ENABLE_FIELD_MAPPING=true in the environment to enable.
// Defaults to false so standalone deployments remain unaffected.
const MAPPING_ENABLED = import.meta.env.VITE_ENABLE_FIELD_MAPPING === 'true';

// Detect whether the page is embedded inside an iframe.
function isEmbedded() {
  try { return window.self !== window.top; } catch { return true; }
}

const POSTMESSAGE_CHANNEL = 'pdf-form-editor';

// ── Component ─────────────────────────────────────────────────────────────────

export default function PdfFormEditorPage() {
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

  // Split modal
  const [splitTarget, setSplitTarget] = useState(null);

  // Loading / error states
  const [analyzing, setAnalyzing]   = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError]           = useState('');

  // ── Mapping state (only relevant when MAPPING_ENABLED) ────────────────────
  // mappings: { [fieldName: string]: FieldBinding }
  const [mappings, setMappings]     = useState({});
  // registry pushed from parent via postMessage
  const [registry, setRegistry]     = useState(null);
  // whether we are running inside an iframe (determined once on mount)
  const embedded = useRef(isEmbedded());

  const dropRef = useRef(null);

  // ── postMessage bridge (mapping feature) ──────────────────────────────────

  useEffect(() => {
    if (!MAPPING_ENABLED) return;

    // Notify the parent frame that the editor is ready to receive registry data.
    if (embedded.current) {
      window.parent.postMessage(
        { channel: POSTMESSAGE_CHANNEL, type: 'EDITOR_READY' },
        '*',
      );
    }

    function handleMessage(event) {
      const msg = event.data;
      if (!msg || msg.channel !== POSTMESSAGE_CHANNEL) return;
      if (msg.type === 'INIT_MAPPING' && msg.registry) {
        setRegistry(msg.registry);
        if (msg.mapping) {
          setMappings(msg.mapping.fields || {});
        }
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleBindingChange = useCallback((fieldName, binding) => {
    setMappings((prev) => ({ ...prev, [fieldName]: binding }));
  }, []);

  // ── Load PDF ───────────────────────────────────────────────────────────────

  const loadPdf = useCallback(async (file) => {
    setError('');
    setAnalyzing(true);
    setFields([]);
    setPages([]);
    setDocumentStyle({});
    setSelectedIds(new Set());
    setActiveTool(null);

    try {
      // Read bytes for pdfjs rendering
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      setPdfBytes(bytes);

      const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
      setPdfDoc(doc);

      // Fetch page dims + existing fields from backend
      const result = await pdfFormEditorApi.analyzePdf(file);
      setPages(result.pages);
      setFields(result.fields.map((f) => ({ ...f, id: uid() })));
      setDocumentStyle(result.document_style || {});
    } catch (err) {
      setError(err?.response?.data?.detail ?? err.message ?? 'Failed to analyze PDF.');
      setPdfFile(null);
      setPdfDoc(null);
    } finally {
      setAnalyzing(false);
    }
  }, []);

  const handleFileChange = useCallback(async (file) => {
    if (!file || file.type !== 'application/pdf') {
      setError('Please select a valid PDF file.');
      return;
    }
    setPdfFile(file);
    await loadPdf(file);
  }, [loadPdf]);

  // ── Drag-and-drop on upload zone ───────────────────────────────────────────

  useEffect(() => {
    const el = dropRef.current;
    if (!el) return;
    function prevent(e) { e.preventDefault(); e.stopPropagation(); }
    function onDrop(e) {
      prevent(e);
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFileChange(file);
    }
    el.addEventListener('dragover', prevent);
    el.addEventListener('drop', onDrop);
    return () => { el.removeEventListener('dragover', prevent); el.removeEventListener('drop', onDrop); };
  }, [handleFileChange]);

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
      return prev.size === 1 && prev.has(id) ? new Set() : new Set([id]);
    });
  }, []);

  const handleFieldChange = useCallback((id, key, value) => {
    setFields((prev) => prev.map((f) => f.id === id ? { ...f, [key]: value } : f));
  }, []);

  const handleDelete = useCallback(() => {
    setFields((prev) => prev.filter((f) => !selectedIds.has(f.id)));
    setSelectedIds(new Set());
  }, [selectedIds]);

  /** Nudge selected field(s) in PDF space (points). dx → right, dy → up (PDF y-axis). */
  const handleNudgeSelected = useCallback((dx, dy) => {
    if (dx === 0 && dy === 0) return;
    setFields((prev) =>
      prev.map((f) => {
        if (!selectedIds.has(f.id)) return f;
        if (f.widget_type === 'radio' && Array.isArray(f.x) && Array.isArray(f.y)) {
          return {
            ...f,
            x: f.x.map((vx) => vx + dx),
            y: f.y.map((vy) => vy + dy),
          };
        }
        return { ...f, x: f.x + dx, y: f.y + dy };
      }),
    );
  }, [selectedIds]);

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
    const { x, y, width, height, name, page_number } = splitTarget;
    const newFields = Array.from({ length: count }, (_, i) => {
      const sliceW = direction === 'horizontal' ? width / count : width;
      const sliceH = direction === 'vertical'   ? height / count : height;
      const sliceX = direction === 'horizontal' ? x + i * sliceW : x;
      const sliceY = direction === 'vertical'   ? y + i * sliceH : y;
      return {
        ...splitTarget,
        id: uid(),
        name: `${name}_${i + 1}`,
        x: sliceX,
        y: sliceY,
        width: sliceW,
        height: sliceH,
      };
    });
    setFields((prev) => [
      ...prev.filter((f) => f.id !== splitTarget.id),
      ...newFields,
    ]);
    setSelectedIds(new Set(newFields.map((f) => f.id)));
    setSplitTarget(null);
  }, [splitTarget]);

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
    const payload = { version: 1, fields: mappings };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    triggerBlobDownload(blob, mappingDownloadFilename(pdfFile.name));
  }, [pdfFile, mappings]);

  const handleDownload = useCallback(async () => {
    if (!pdfFile) return;
    setGenerating(true);
    setError('');
    try {
      const exportFields = fields.map(({ id, ...rest }) => rest);
      const blob = await pdfFormEditorApi.generatePdf(pdfFile, exportFields);
      const name = pdfFile.name.replace(/\.pdf$/i, '.with-fields.pdf');
      triggerBlobDownload(blob, name);
    } catch (err) {
      setError(err?.response?.data?.detail ?? err.message ?? 'Failed to generate PDF.');
    } finally {
      setGenerating(false);
    }
  }, [pdfFile, fields]);

  // ── Deselect on canvas background click ───────────────────────────────────

  const handleCanvasAreaClick = useCallback((e) => {
    if (e.target === e.currentTarget) setSelectedIds(new Set());
  }, []);

  // ── Active tool deselects on Escape ───────────────────────────────────────

  useEffect(() => {
    function isEditableEventTarget(target) {
      if (!target || typeof target !== 'object') return false;
      if (target.isContentEditable) return true;
      const tag = (target.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select';
    }

    function onKey(e) {
      if (e.key === 'Escape') { setActiveTool(null); setSelectedIds(new Set()); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0 && e.target.tagName === 'BODY') {
        handleDelete();
      }

      if (selectedIds.size === 0) return;
      if (isEditableEventTarget(e.target)) return;

      const step = e.shiftKey ? 10 : 1;
      let dx = 0;
      let dy = 0;
      switch (e.key) {
        case 'ArrowLeft': dx = -step; break;
        case 'ArrowRight': dx = step; break;
        case 'ArrowUp': dy = step; break;
        case 'ArrowDown': dy = -step; break;
        default: return;
      }
      e.preventDefault();
      handleNudgeSelected(dx, dy);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedIds, handleDelete, handleNudgeSelected]);

  // ── Derived ────────────────────────────────────────────────────────────────

  const singleSelected = selectedIds.size === 1
    ? fields.find((f) => f.id === [...selectedIds][0])
    : null;

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: isDark ? '#0b1220' : '#f1f5f9', overflow: 'hidden' }}>
      {/* Page header */}
      <div style={{ padding: '12px 20px', borderBottom: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`, background: isDark ? '#0f172a' : '#fff', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: isDark ? '#e2e8f0' : '#1e293b' }}>PDF Form Editor</h1>
        {pdfFile && (
          <span style={{ fontSize: 12, color: isDark ? '#94a3b8' : '#64748b' }}>— {pdfFile.name}</span>
        )}
        <button
          onClick={() => { setPdfFile(null); setPdfDoc(null); setPages([]); setFields([]); setSelectedIds(new Set()); setError(''); }}
          style={{ marginLeft: 'auto', fontSize: 12, color: isDark ? '#cbd5e1' : '#94a3b8', background: 'none', border: 'none', cursor: 'pointer' }}
        >
          {pdfFile ? 'Change file' : ''}
        </button>
      </div>

      {/* Toolbar */}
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
        {/* Upload / canvas area */}
        <div
          style={{ flex: 1, overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', background: isDark ? '#111827' : '#f8fafc' }}
          onClick={handleCanvasAreaClick}
        >
          {!pdfDoc && !analyzing && (
            <div
              ref={dropRef}
              style={{
                border: `2px dashed ${isDark ? '#475569' : '#cbd5e1'}`, borderRadius: 12,
                padding: '64px 48px', textAlign: 'center',
                background: isDark ? '#1e293b' : '#fff', cursor: 'pointer',
                maxWidth: 480, width: '100%',
              }}
              onClick={() => document.getElementById('pdf-file-input').click()}
            >
              <div style={{ fontSize: 36, marginBottom: 12 }}>📄</div>
              <p style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 600, color: isDark ? '#e2e8f0' : '#374151' }}>
                Drop a PDF here or click to upload
              </p>
              <p style={{ margin: 0, fontSize: 12, color: isDark ? '#94a3b8' : '#94a3b8' }}>Max 50 MB · PDF only</p>
              <input
                id="pdf-file-input"
                type="file"
                accept="application/pdf"
                style={{ display: 'none' }}
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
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
            />
          ))}
        </div>

        {/* Properties panel — shown only when a single field is selected */}
        {singleSelected && (
          <FieldPropertiesPanel
            field={singleSelected}
            onFieldChange={handleFieldChange}
            onDelete={(id) => { setFields((p) => p.filter((f) => f.id !== id)); setSelectedIds(new Set()); }}
            isDark={isDark}
            mappingEnabled={MAPPING_ENABLED}
            binding={mappings[singleSelected.name] || null}
            onBindingChange={(binding) => handleBindingChange(singleSelected.name, binding)}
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
