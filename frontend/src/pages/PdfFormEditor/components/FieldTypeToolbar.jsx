/**
 * FieldTypeToolbar
 *
 * Top bar of the PDF Form Editor.
 * - Field type selector (Text / Checkbox / Dropdown / Radio / Image / Signature)
 * - Context-sensitive actions: Merge (≥2 text fields selected), Split (1 text field selected)
 * - Delete, Download buttons
 * - Field count badge
 */

import React from 'react';
import PropTypes from 'prop-types';

const FIELD_TYPES = [
  { id: 'text',      label: 'Text' },
  { id: 'checkbox',  label: 'Checkbox' },
  { id: 'dropdown',  label: 'Dropdown' },
  { id: 'radio',     label: 'Radio' },
  { id: 'image',     label: 'Image' },
  { id: 'signature', label: 'Signature' },
];

function IconDownload() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
      style={{ width: 16, height: 16 }}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
      style={{ width: 15, height: 15 }}>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  );
}

function IconMerge() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
      style={{ width: 15, height: 15 }}>
      <rect x="2" y="3" width="8" height="7" rx="1" />
      <rect x="14" y="3" width="8" height="7" rx="1" />
      <rect x="6" y="14" width="12" height="7" rx="1" />
      <line x1="6" y1="10" x2="6" y2="14" />
      <line x1="18" y1="10" x2="18" y2="14" />
      <line x1="12" y1="10" x2="12" y2="14" />
    </svg>
  );
}

function IconSplit() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
      style={{ width: 15, height: 15 }}>
      <rect x="2" y="8" width="20" height="8" rx="1" />
      <line x1="12" y1="8" x2="12" y2="16" strokeDasharray="2 2" />
    </svg>
  );
}

function IconSave() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
      style={{ width: 15, height: 15 }}>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </svg>
  );
}

export default function FieldTypeToolbar({
  activeTool,
  setActiveTool,
  selectedIds,
  fields,
  hasPdf,
  isDark,
  onDownload,
  onMerge,
  onSplit,
  onDelete,
  mappingEnabled,
  isEmbedded,
  onSaveMapping,
}) {
  const selectedFields = fields.filter((f) => selectedIds.has(f.id));
  const allText = selectedFields.length >= 2 && selectedFields.every((f) => f.widget_type === 'text');
  const oneText = selectedFields.length === 1 && selectedFields[0]?.widget_type === 'text';
  const hasSelection = selectedIds.size > 0;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 16px',
        borderBottom: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`,
        background: isDark ? '#111827' : '#f8fafc',
        flexWrap: 'wrap',
        minHeight: 48,
        flexShrink: 0,
      }}
    >
      {/* Field type buttons */}
      <span style={{ fontSize: 11, color: isDark ? '#94a3b8' : '#64748b', marginRight: 2, whiteSpace: 'nowrap' }}>
        Add field:
      </span>
      {FIELD_TYPES.map(({ id, label }) => (
        <button
          key={id}
          disabled={!hasPdf}
          onClick={() => setActiveTool(activeTool === id ? null : id)}
          style={{
            padding: '3px 10px',
            borderRadius: 5,
            border: activeTool === id ? '1.5px solid #3b82f6' : `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
            background: activeTool === id ? (isDark ? '#1e3a8a' : '#eff6ff') : (isDark ? '#1f2937' : '#fff'),
            color: activeTool === id ? '#93c5fd' : (isDark ? '#e2e8f0' : '#374151'),
            fontWeight: activeTool === id ? 600 : 400,
            fontSize: 12,
            cursor: hasPdf ? 'pointer' : 'not-allowed',
            opacity: hasPdf ? 1 : 0.5,
            transition: 'all 0.12s',
            whiteSpace: 'nowrap',
          }}
          title={`Draw a new ${label} field`}
        >
          {label}
        </button>
      ))}

      {/* Divider */}
      <div style={{ width: 1, height: 24, background: isDark ? '#334155' : '#e2e8f0', margin: '0 4px' }} />

      {/* Merge — only when ≥2 text fields selected */}
      {allText && (
        <button
          onClick={onMerge}
          style={{
            display: 'flex', alignItems: 'center', gap: 4,
            padding: '3px 10px', borderRadius: 5,
            border: '1px solid #10b981', background: isDark ? '#064e3b' : '#f0fdf4',
            color: isDark ? '#6ee7b7' : '#059669', fontSize: 12, cursor: 'pointer', fontWeight: 500,
          }}
          title="Merge selected text fields into one"
        >
          <IconMerge /> Merge
        </button>
      )}

      {/* Split — only when exactly 1 text field selected */}
      {oneText && (
        <button
          onClick={onSplit}
          style={{
            display: 'flex', alignItems: 'center', gap: 4,
            padding: '3px 10px', borderRadius: 5,
            border: '1px solid #8b5cf6', background: isDark ? '#3b0764' : '#faf5ff',
            color: isDark ? '#c4b5fd' : '#7c3aed', fontSize: 12, cursor: 'pointer', fontWeight: 500,
          }}
          title="Split selected text field into multiple"
        >
          <IconSplit /> Split
        </button>
      )}

      {/* Delete */}
      {hasSelection && (
        <button
          onClick={onDelete}
          style={{
            display: 'flex', alignItems: 'center', gap: 4,
            padding: '3px 10px', borderRadius: 5,
            border: '1px solid #f87171', background: isDark ? '#7f1d1d' : '#fff1f1',
            color: isDark ? '#fca5a5' : '#dc2626', fontSize: 12, cursor: 'pointer', fontWeight: 500,
          }}
          title="Delete selected field(s)"
        >
          <IconTrash /> Delete
        </button>
      )}

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Field count */}
      {hasPdf && (
        <span style={{ fontSize: 11, color: isDark ? '#94a3b8' : '#94a3b8', whiteSpace: 'nowrap' }}>
          {fields.length} field{fields.length !== 1 ? 's' : ''}
          {selectedIds.size > 0 ? ` · ${selectedIds.size} selected` : ''}
        </span>
      )}

      {/* Save Mapping — only when mapping feature is enabled and running inside an iframe */}
      {mappingEnabled && isEmbedded && (
        <button
          disabled={!hasPdf}
          onClick={onSaveMapping}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '5px 14px', borderRadius: 6,
            border: 'none',
            background: hasPdf ? '#059669' : (isDark ? '#475569' : '#94a3b8'),
            color: '#fff',
            fontSize: 12, fontWeight: 600,
            cursor: hasPdf ? 'pointer' : 'not-allowed',
            whiteSpace: 'nowrap',
          }}
          title="Send mapping configuration back to the application"
        >
          <IconSave /> Save Mapping
        </button>
      )}

      {/* Download */}
      <button
        disabled={!hasPdf}
        onClick={onDownload}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '5px 14px', borderRadius: 6,
          border: 'none',
          background: hasPdf ? '#2563eb' : (isDark ? '#475569' : '#94a3b8'),
          color: '#fff',
          fontSize: 12, fontWeight: 600,
          cursor: hasPdf ? 'pointer' : 'not-allowed',
          whiteSpace: 'nowrap',
        }}
        title="Download PDF with all form fields embedded"
      >
        <IconDownload /> Download PDF
      </button>
    </div>
  );
}

FieldTypeToolbar.propTypes = {
  activeTool:    PropTypes.string,
  setActiveTool: PropTypes.func.isRequired,
  selectedIds:   PropTypes.instanceOf(Set).isRequired,
  fields:        PropTypes.array.isRequired,
  hasPdf:        PropTypes.bool.isRequired,
  isDark:        PropTypes.bool.isRequired,
  onDownload:    PropTypes.func.isRequired,
  onMerge:       PropTypes.func.isRequired,
  onSplit:       PropTypes.func.isRequired,
  onDelete:      PropTypes.func.isRequired,
  mappingEnabled: PropTypes.bool,
  isEmbedded:    PropTypes.bool,
  onSaveMapping: PropTypes.func,
};

FieldTypeToolbar.defaultProps = {
  mappingEnabled: false,
  isEmbedded:     false,
  onSaveMapping:  () => {},
};
