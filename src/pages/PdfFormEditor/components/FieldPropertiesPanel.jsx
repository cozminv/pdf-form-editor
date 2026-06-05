/**
 * FieldPropertiesPanel
 *
 * Right-side panel: single-field forms per widget type, or same-type bulk-edit
 * (same layout as single-field) when multiple fields share one widget_type.
 * Mixed-type multi-select shows a message only. Shared inputs in
 * FieldPropertyInputs.jsx; per-type forms in fieldPropertyForms/;
 * bulk helpers in utils/bulkFieldProperties.js.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { FieldTypeForm } from './fieldPropertyForms';
import DocumentDefaultsSection from './DocumentDefaultsSection';
import FieldMappingSection from './FieldMappingSection';
import { buildBulkSameTypeDisplay } from '../utils/bulkFieldProperties';

const PANEL_WIDTH_STORAGE_KEY = 'pdfFormEditor.fieldPropertiesPanelWidth';
const DEFAULT_PANEL_WIDTH = 360;
const MIN_PANEL_WIDTH = 280;
const MAX_PANEL_WIDTH = 720;

function readStoredPanelWidth() {
  try {
    const v = parseInt(localStorage.getItem(PANEL_WIDTH_STORAGE_KEY), 10);
    if (Number.isFinite(v) && v >= MIN_PANEL_WIDTH && v <= MAX_PANEL_WIDTH) return v;
  } catch {
    /* ignore */
  }
  return DEFAULT_PANEL_WIDTH;
}

const RESIZE_HANDLE_W = 6;

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  columnGap: 10,
  rowGap: 8,
  alignContent: 'start',
};

// ── Panel ─────────────────────────────────────────────────────────────────────

export default function FieldPropertiesPanel({
  selectedFields,
  onFieldChange,
  onDelete,
  onRequestBgColorSample,
  isDark,
  documentStyle = {},
  onDocumentStyleChange = () => {},
  mappingEnabled = false,
  binding = null,
  onBindingChange = () => {},
  registry = null,
}) {
  const [mappingOpen, setMappingOpen] = useState(!!mappingEnabled);
  const [panelWidth, setPanelWidth] = useState(readStoredPanelWidth);
  const dragRef = useRef({ active: false, startX: 0, startW: 0 });
  const widthAtDragEndRef = useRef(panelWidth);

  useEffect(() => {
    widthAtDragEndRef.current = panelWidth;
  }, [panelWidth]);

  const onChange = useCallback(
    (key, value) => {
      onFieldChange(key, value);
    },
    [onFieldChange],
  );

  const singleField = selectedFields.length === 1 ? selectedFields[0] : null;

  const bulkSameTypeDisplay = useMemo(
    () => (selectedFields.length >= 2 ? buildBulkSameTypeDisplay(selectedFields) : null),
    [selectedFields],
  );

  const handleResizePointerDown = useCallback((e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { active: true, startX: e.clientX, startW: panelWidth };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, [panelWidth]);

  const handleResizePointerMove = useCallback((e) => {
    if (!dragRef.current.active) return;
    const { startX, startW } = dragRef.current;
    const next = startW + (startX - e.clientX);
    const clamped = Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, next));
    widthAtDragEndRef.current = clamped;
    setPanelWidth(clamped);
  }, []);

  const handleResizePointerUp = useCallback((e) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    try {
      localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(widthAtDragEndRef.current));
    } catch {
      /* ignore */
    }
  }, []);

  const borderColor = isDark ? '#334155' : '#e2e8f0';
  const handleIdleBg = isDark ? '#1e293b' : '#e2e8f0';
  const handleHoverBg = isDark ? '#334155' : '#cbd5e1';

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        flexShrink: 0,
        alignSelf: 'stretch',
        minHeight: 0,
        borderLeft: `1px solid ${borderColor}`,
        background: isDark ? '#0f172a' : '#fff',
      }}
    >
      {/* Drag to resize panel width (toward canvas = wider panel) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize properties panel"
        title="Drag to resize panel"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        style={{
          width: RESIZE_HANDLE_W,
          flexShrink: 0,
          cursor: 'col-resize',
          touchAction: 'none',
          background: handleIdleBg,
          borderRight: `1px solid ${borderColor}`,
        }}
        onMouseEnter={(e) => { e.currentTarget.style.background = handleHoverBg; }}
        onMouseLeave={(e) => { e.currentTarget.style.background = handleIdleBg; }}
      />

      <div
        style={{
          width: panelWidth,
          minWidth: MIN_PANEL_WIDTH,
          maxWidth: MAX_PANEL_WIDTH,
          padding: 16,
          overflowY: 'auto',
          overflowX: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ marginBottom: 14, paddingBottom: 12, borderBottom: `1px solid ${borderColor}` }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: isDark ? '#e2e8f0' : '#1e293b', textTransform: 'uppercase', letterSpacing: 0.5, display: 'block', marginBottom: 8 }}>
            Document defaults
          </span>
          <DocumentDefaultsSection
            documentStyle={documentStyle}
            onDocumentStyleChange={onDocumentStyleChange}
            isDark={isDark}
          />
        </div>

        {selectedFields.length === 0 ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, justifyContent: 'flex-start', paddingTop: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: isDark ? '#e2e8f0' : '#1e293b', textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Field properties
            </span>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: isDark ? '#94a3b8' : '#64748b' }}>
              Select a field on the PDF to edit its properties.
            </p>
          </div>
        ) : selectedFields.length > 1 ? (
          <div style={gridStyle}>
            <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: isDark ? '#e2e8f0' : '#1e293b', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                {bulkSameTypeDisplay
                  ? `${selectedFields.length} × ${selectedFields[0].widget_type} fields`
                  : 'Multiple fields (mixed types)'}
              </span>
              <button
                type="button"
                onClick={onDelete}
                title="Delete selected fields"
                style={{
                  display: 'flex', alignItems: 'center', gap: 3,
                  padding: '2px 7px', borderRadius: 4,
                  border: '1px solid #f87171', background: 'transparent',
                  color: isDark ? '#fca5a5' : '#dc2626', fontSize: 11, cursor: 'pointer',
                }}
              >
                Delete {selectedFields.length} fields
              </button>
            </div>
            {!bulkSameTypeDisplay ? (
              <p style={{ gridColumn: '1 / -1', margin: 0, fontSize: 13, lineHeight: 1.5, color: isDark ? '#94a3b8' : '#64748b' }}>
                Bulk editing is only available when every selected field has the same type. Select fields of one type to edit shared properties.
              </p>
            ) : (
              <FieldTypeForm
                field={bulkSameTypeDisplay.displayField}
                onChange={onChange}
                isDark={isDark}
                mixedKeys={bulkSameTypeDisplay.mixedKeys}
                bulkMultiSelect
                onRequestBgColorSample={onRequestBgColorSample}
                documentStyle={documentStyle}
              />
            )}
          </div>
        ) : (
          <div style={gridStyle}>
            <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: isDark ? '#e2e8f0' : '#1e293b', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                {singleField.widget_type} field
              </span>
              <button
                type="button"
                onClick={onDelete}
                title="Delete field"
                style={{
                  display: 'flex', alignItems: 'center', gap: 3,
                  padding: '2px 7px', borderRadius: 4,
                  border: '1px solid #f87171', background: 'transparent',
                  color: isDark ? '#fca5a5' : '#dc2626', fontSize: 11, cursor: 'pointer',
                }}
              >
                Delete
              </button>
            </div>

            <FieldTypeForm
              field={singleField}
              onChange={onChange}
              isDark={isDark}
              onRequestBgColorSample={onRequestBgColorSample}
              documentStyle={documentStyle}
            />

            {/* Position info (read-only display) */}
            <div style={{ gridColumn: '1 / -1', marginTop: 4, paddingTop: 10, borderTop: `1px solid ${isDark ? '#334155' : '#f1f5f9'}` }}>
              <span style={{ fontSize: 10, color: '#94a3b8', fontFamily: 'monospace' }}>
                Page {singleField.page_number} · x={Math.round(singleField.x)} y={Math.round(singleField.y)}
              </span>
            </div>

            {/* Mapping section — only when mapping feature is enabled */}
            {mappingEnabled && (
              <div style={{ gridColumn: '1 / -1', marginTop: 6, borderTop: `1px solid ${isDark ? '#334155' : '#f1f5f9'}`, paddingTop: 8 }}>
                <button
                  type="button"
                  onClick={() => setMappingOpen((v) => !v)}
                  style={{
                    width: '100%',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: 0,
                    color: isDark ? '#93c5fd' : '#2563eb',
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  <span>Data Mapping</span>
                  <span style={{ fontSize: 14, lineHeight: 1 }}>{mappingOpen ? '▲' : '▼'}</span>
                </button>

                {mappingOpen && (
                  <FieldMappingSection
                    fieldName={singleField.name}
                    binding={binding}
                    onBindingChange={onBindingChange}
                    registry={registry}
                    isDark={isDark}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

FieldPropertiesPanel.propTypes = {
  selectedFields:   PropTypes.arrayOf(PropTypes.object).isRequired,
  onFieldChange:    PropTypes.func.isRequired,   // (key, value) => void
  onDelete:         PropTypes.func.isRequired,   // () => void — delete current selection
  onRequestBgColorSample: PropTypes.func,
  documentStyle: PropTypes.object,
  onDocumentStyleChange: PropTypes.func,
  isDark:           PropTypes.bool.isRequired,
  mappingEnabled:   PropTypes.bool,
  binding:          PropTypes.object,            // current FieldBinding for this field
  onBindingChange:  PropTypes.func,              // (binding) => void
  registry:         PropTypes.shape({
    expressions: PropTypes.array,
    providers:   PropTypes.arrayOf(
      PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.shape({
          name:             PropTypes.string.isRequired,
          args_placeholder: PropTypes.string,
        }),
      ]),
    ),
  }),
};
