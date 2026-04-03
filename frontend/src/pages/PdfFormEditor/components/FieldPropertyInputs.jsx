/**
 * Shared layout and input primitives for field property panels (single- and bulk-edit).
 */

import React from 'react';

export function hexToRgb01(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return [r, g, b];
}

export function rgb01ToHex(arr) {
  if (!Array.isArray(arr) || arr.length !== 3) return '#000000';
  const [r, g, b] = arr.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function Row({ label, children, isDark, fullWidth }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        gridColumn: fullWidth ? '1 / -1' : undefined,
      }}
    >
      <label style={{ fontSize: 11, color: isDark ? '#94a3b8' : '#64748b', fontWeight: 500, textTransform: 'uppercase', letterSpacing: 0.4 }}>
        {label}
      </label>
      {children}
    </div>
  );
}

/** Full-width section with an inner two-column grid; use dividerTop for a minimal line above. */
export function FieldGroup({ children, isDark, dividerTop }) {
  const line = isDark ? '#334155' : '#e2e8f0';
  return (
    <div
      style={{
        gridColumn: '1 / -1',
        ...(dividerTop
          ? { marginTop: 6, paddingTop: 10, borderTop: `1px solid ${line}` }
          : {}),
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          columnGap: 10,
          rowGap: 8,
          alignContent: 'start',
        }}
      >
        {children}
      </div>
    </div>
  );
}

const baseInputStyle = {
  width: '100%', padding: '4px 7px', borderRadius: 5,
  fontSize: 12, boxSizing: 'border-box',
};

export function inputStyle(isDark) {
  return {
    ...baseInputStyle,
    border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
    color: isDark ? '#e2e8f0' : '#1e293b',
    background: isDark ? '#1f2937' : '#fff',
  };
}

export function TextInput({ value, onChange, placeholder, isDark }) {
  return <input type="text" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} style={inputStyle(isDark)} />;
}

export function NumberInput({ value, onChange, min, step = 0.5, isDark }) {
  return <input type="number" value={value ?? ''} min={min} step={step} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} style={inputStyle(isDark)} />;
}

export function Toggle({ value, onChange, isDark }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      style={{
        padding: '3px 10px', borderRadius: 5, fontSize: 12,
        border: `1.5px solid ${value ? '#3b82f6' : (isDark ? '#475569' : '#cbd5e1')}`,
        background: value ? (isDark ? '#1e3a8a' : '#eff6ff') : (isDark ? '#1f2937' : '#f8fafc'),
        color: value ? '#93c5fd' : (isDark ? '#94a3b8' : '#64748b'),
        cursor: 'pointer', fontWeight: value ? 600 : 400,
      }}
    >
      {value ? 'Yes' : 'No'}
    </button>
  );
}

export function SelectInput({ value, onChange, options, isDark }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} style={inputStyle(isDark)}>
      {options.map(({ v, label }) => <option key={v} value={v}>{label}</option>)}
    </select>
  );
}

export function ColorInput({ value, onChange, isDark }) {
  const hex = value ? rgb01ToHex(value) : '#000000';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <input
        type="color"
        value={hex}
        onChange={(e) => onChange(hexToRgb01(e.target.value))}
        style={{ width: 28, height: 24, border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, borderRadius: 4, cursor: 'pointer', padding: 1, background: isDark ? '#1f2937' : '#fff' }}
      />
      <button
        type="button"
        style={{ fontSize: 10, color: '#94a3b8', background: 'none', border: 'none', cursor: 'pointer' }}
        onClick={() => onChange(null)}
        title="Clear (use default)"
      >
        clear
      </button>
    </div>
  );
}
