/**
 * SplitFieldModal
 *
 * Prompts the user to choose split direction and count for a text field.
 * Uses a simple inline modal (no Radix dependency) consistent with the rest of the codebase.
 */

import React, { useState } from 'react';
import PropTypes from 'prop-types';

export default function SplitFieldModal({ fieldName, onConfirm, onCancel, isDark }) {
  const [direction, setDirection] = useState('horizontal');
  const [count, setCount] = useState(2);

  return (
    <div
      style={{
        position: 'fixed', inset: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.4)',
        zIndex: 1000,
      }}
      onClick={onCancel}
    >
      <div
        style={{
          background: isDark ? '#0f172a' : '#fff', borderRadius: 10,
          border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`,
          padding: 28, width: 340, boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 700, color: isDark ? '#e2e8f0' : '#1e293b' }}>
          Split Field
        </h3>
        <p style={{ margin: '0 0 18px', fontSize: 12, color: isDark ? '#94a3b8' : '#64748b' }}>
          Splitting <strong>"{fieldName}"</strong> into equal segments.
        </p>

        {/* Direction */}
        <div style={{ marginBottom: 16 }}>
          <label style={{ fontSize: 11, color: isDark ? '#94a3b8' : '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4, display: 'block', marginBottom: 6 }}>
            Direction
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            {['horizontal', 'vertical'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirection(d)}
                style={{
                  flex: 1, padding: '6px 0', borderRadius: 6, fontSize: 12,
                  border: direction === d ? '1.5px solid #3b82f6' : `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
                  background: direction === d ? (isDark ? '#1e3a8a' : '#eff6ff') : (isDark ? '#1f2937' : '#f8fafc'),
                  color: direction === d ? '#93c5fd' : (isDark ? '#e2e8f0' : '#374151'),
                  fontWeight: direction === d ? 600 : 400,
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                }}
              >
                {d}
              </button>
            ))}
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 11, color: '#94a3b8' }}>
            {direction === 'horizontal'
              ? 'Fields will be placed side by side (left to right).'
              : 'Fields will be stacked (top to bottom).'}
          </p>
        </div>

        {/* Count */}
        <div style={{ marginBottom: 22 }}>
          <label style={{ fontSize: 11, color: isDark ? '#94a3b8' : '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4, display: 'block', marginBottom: 6 }}>
            Number of segments
          </label>
          <input
            type="number"
            min={2}
            max={20}
            value={count}
            onChange={(e) => setCount(Math.max(2, Math.min(20, Number(e.target.value))))}
            style={{
              width: 80, padding: '4px 8px', borderRadius: 5,
              border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, fontSize: 13,
              color: isDark ? '#e2e8f0' : '#1e293b',
              background: isDark ? '#1f2937' : '#fff',
            }}
          />
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            onClick={onCancel}
            style={{
              padding: '6px 16px', borderRadius: 6, fontSize: 13,
              border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, background: isDark ? '#1f2937' : '#f8fafc',
              color: isDark ? '#e2e8f0' : '#374151', cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm({ direction, count })}
            style={{
              padding: '6px 16px', borderRadius: 6, fontSize: 13,
              border: 'none', background: '#2563eb',
              color: '#fff', fontWeight: 600, cursor: 'pointer',
            }}
          >
            Split into {count}
          </button>
        </div>
      </div>
    </div>
  );
}

SplitFieldModal.propTypes = {
  fieldName: PropTypes.string.isRequired,
  onConfirm: PropTypes.func.isRequired,  // ({ direction, count }) => void
  onCancel:  PropTypes.func.isRequired,
  isDark:    PropTypes.bool.isRequired,
};
