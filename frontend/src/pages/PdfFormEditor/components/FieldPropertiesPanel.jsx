/**
 * FieldPropertiesPanel
 *
 * Right-side panel showing all editable properties for the currently selected field.
 * Supports all 6 widget types with their full property sets.
 *
 * Color inputs use a small swatch + hex input rather than a native color picker,
 * so values stay in [r,g,b] 0-1 tuple form required by PyPDFForm.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import FieldMappingSection from './FieldMappingSection';
import {
  getCommonValueForKey,
  intersectionBulkEditableKeys,
  MIXED,
} from '../utils/bulkFieldProperties';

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

// ── Helpers ──────────────────────────────────────────────────────────────────

function hexToRgb01(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return [r, g, b];
}

function rgb01ToHex(arr) {
  if (!Array.isArray(arr) || arr.length !== 3) return '#000000';
  const [r, g, b] = arr.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

// ── Primitive field controls ─────────────────────────────────────────────────

function Row({ label, children, isDark, fullWidth }) {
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
function FieldGroup({ children, isDark, dividerTop }) {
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

function inputStyle(isDark) {
  return {
    ...baseInputStyle,
    border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
    color: isDark ? '#e2e8f0' : '#1e293b',
    background: isDark ? '#1f2937' : '#fff',
  };
}

function TextInput({ value, onChange, placeholder, isDark }) {
  return <input type="text" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} style={inputStyle(isDark)} />;
}

function NumberInput({ value, onChange, min, step = 0.5, isDark }) {
  return <input type="number" value={value ?? ''} min={min} step={step} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} style={inputStyle(isDark)} />;
}

function Toggle({ value, onChange, isDark }) {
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

function SelectInput({ value, onChange, options, isDark }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} style={inputStyle(isDark)}>
      {options.map(({ v, label }) => <option key={v} value={v}>{label}</option>)}
    </select>
  );
}

function ColorInput({ value, onChange, isDark }) {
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

// ── Type-specific fields ──────────────────────────────────────────────────────

function TextFields({ field, onChange, isDark }) {
  return (
    <>
      <FieldGroup isDark={isDark}>
        <Row label="Field name" isDark={isDark}>
          <TextInput value={field.name} onChange={(v) => onChange('name', v)} placeholder="field_name" isDark={isDark} />
        </Row>
        <Row label="Tooltip" isDark={isDark}>
          <TextInput value={field.tooltip} onChange={(v) => onChange('tooltip', v)} placeholder="Optional tooltip" isDark={isDark} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Width (pt)" isDark={isDark}><NumberInput value={field.width} onChange={(v) => onChange('width', v)} min={1} isDark={isDark} /></Row>
        <Row label="Height (pt)" isDark={isDark}><NumberInput value={field.height} onChange={(v) => onChange('height', v)} min={1} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Font size" isDark={isDark}><NumberInput value={field.font_size} onChange={(v) => onChange('font_size', v)} min={4} isDark={isDark} /></Row>
        <Row label="Font color" isDark={isDark}><ColorInput value={field.font_color} onChange={(v) => onChange('font_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Border width" isDark={isDark}><NumberInput value={field.border_width} onChange={(v) => onChange('border_width', v)} min={0} step={0.5} isDark={isDark} /></Row>
        <Row label="Border color" isDark={isDark}><ColorInput value={field.border_color} onChange={(v) => onChange('border_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Required" isDark={isDark}>
          <Toggle value={!!field.required} onChange={(v) => onChange('required', v)} isDark={isDark} />
        </Row>
        <Row label="Background" isDark={isDark}><ColorInput value={field.bg_color} onChange={(v) => onChange('bg_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Alignment" isDark={isDark}>
          <SelectInput value={String(field.alignment ?? 0)} onChange={(v) => onChange('alignment', v === null ? null : Number(v))}
            isDark={isDark}
            options={[{ v: '0', label: 'Left' }, { v: '1', label: 'Center' }, { v: '2', label: 'Right' }]}
          />
        </Row>
        <Row label="Multiline" isDark={isDark}>
          <Toggle value={!!field.multiline} onChange={(v) => onChange('multiline', v)} isDark={isDark} />
        </Row>
        <Row label="Max length" isDark={isDark}><NumberInput value={field.max_length} onChange={(v) => onChange('max_length', v)} min={1} step={1} isDark={isDark} /></Row>
        <Row label="Comb (needs max length)" isDark={isDark}>
          <Toggle value={!!field.comb} onChange={(v) => onChange('comb', v)} isDark={isDark} />
        </Row>
      </FieldGroup>
    </>
  );
}

function CheckboxFields({ field, onChange, isDark }) {
  return (
    <>
      <FieldGroup isDark={isDark}>
        <Row label="Field name" isDark={isDark}>
          <TextInput value={field.name} onChange={(v) => onChange('name', v)} placeholder="field_name" isDark={isDark} />
        </Row>
        <Row label="Tooltip" isDark={isDark}>
          <TextInput value={field.tooltip} onChange={(v) => onChange('tooltip', v)} placeholder="Optional tooltip" isDark={isDark} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Required" isDark={isDark}>
          <Toggle value={!!field.required} onChange={(v) => onChange('required', v)} isDark={isDark} />
        </Row>
        <Row label="Background" isDark={isDark}><ColorInput value={field.bg_color} onChange={(v) => onChange('bg_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Border width" isDark={isDark}><NumberInput value={field.border_width} onChange={(v) => onChange('border_width', v)} min={0} step={0.5} isDark={isDark} /></Row>
        <Row label="Border color" isDark={isDark}><ColorInput value={field.border_color} onChange={(v) => onChange('border_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Size (pt)" isDark={isDark}><NumberInput value={field.size} onChange={(v) => onChange('size', v)} min={4} isDark={isDark} /></Row>
        <Row label="Button style" isDark={isDark}>
          <SelectInput value={field.button_style ?? ''} onChange={(v) => onChange('button_style', v)}
            isDark={isDark}
            options={[{ v: '', label: 'Default' }, { v: 'check', label: 'Check' }, { v: 'circle', label: 'Circle' }, { v: 'cross', label: 'Cross' }]}
          />
        </Row>
        <Row label="Tick color" isDark={isDark} fullWidth><ColorInput value={field.tick_color} onChange={(v) => onChange('tick_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
    </>
  );
}

function DropdownFields({ field, onChange, isDark }) {
  const optionsText = (field.options ?? [])
    .map((o) => (Array.isArray(o) ? `${o[0]}|${o[1]}` : o))
    .join('\n');

  function handleOptionsChange(text) {
    const opts = text.split('\n').map((line) => {
      const parts = line.split('|');
      return parts.length === 2 ? [parts[0].trim(), parts[1].trim()] : line.trim();
    }).filter(Boolean);
    onChange('options', opts);
  }

  return (
    <>
      <FieldGroup isDark={isDark}>
        <Row label="Field name" isDark={isDark}>
          <TextInput value={field.name} onChange={(v) => onChange('name', v)} placeholder="field_name" isDark={isDark} />
        </Row>
        <Row label="Tooltip" isDark={isDark}>
          <TextInput value={field.tooltip} onChange={(v) => onChange('tooltip', v)} placeholder="Optional tooltip" isDark={isDark} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Width (pt)" isDark={isDark}><NumberInput value={field.width} onChange={(v) => onChange('width', v)} min={1} isDark={isDark} /></Row>
        <Row label="Height (pt)" isDark={isDark}><NumberInput value={field.height} onChange={(v) => onChange('height', v)} min={1} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Options (one per line, display|export)" isDark={isDark} fullWidth>
          <textarea
            value={optionsText}
            onChange={(e) => handleOptionsChange(e.target.value)}
            rows={5}
            placeholder="Option 1&#10;Display|export_value"
            style={{ ...inputStyle(isDark), resize: 'vertical', fontFamily: 'monospace', fontSize: 11 }}
          />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Font size" isDark={isDark}><NumberInput value={field.font_size} onChange={(v) => onChange('font_size', v)} min={4} isDark={isDark} /></Row>
        <Row label="Font color" isDark={isDark}><ColorInput value={field.font_color} onChange={(v) => onChange('font_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Border width" isDark={isDark}><NumberInput value={field.border_width} onChange={(v) => onChange('border_width', v)} min={0} step={0.5} isDark={isDark} /></Row>
        <Row label="Border color" isDark={isDark}><ColorInput value={field.border_color} onChange={(v) => onChange('border_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Required" isDark={isDark}>
          <Toggle value={!!field.required} onChange={(v) => onChange('required', v)} isDark={isDark} />
        </Row>
        <Row label="Background" isDark={isDark}><ColorInput value={field.bg_color} onChange={(v) => onChange('bg_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
    </>
  );
}

function RadioFields({ field, onChange, isDark }) {
  return (
    <>
      <FieldGroup isDark={isDark}>
        <Row label="Field name" isDark={isDark}>
          <TextInput value={field.name} onChange={(v) => onChange('name', v)} placeholder="field_name" isDark={isDark} />
        </Row>
        <Row label="Tooltip" isDark={isDark}>
          <TextInput value={field.tooltip} onChange={(v) => onChange('tooltip', v)} placeholder="Optional tooltip" isDark={isDark} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Required" isDark={isDark}>
          <Toggle value={!!field.required} onChange={(v) => onChange('required', v)} isDark={isDark} />
        </Row>
        <Row label="Background" isDark={isDark}><ColorInput value={field.bg_color} onChange={(v) => onChange('bg_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Border width" isDark={isDark}><NumberInput value={field.border_width} onChange={(v) => onChange('border_width', v)} min={0} step={0.5} isDark={isDark} /></Row>
        <Row label="Border color" isDark={isDark}><ColorInput value={field.border_color} onChange={(v) => onChange('border_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Size (pt)" isDark={isDark}><NumberInput value={field.size} onChange={(v) => onChange('size', v)} min={4} isDark={isDark} /></Row>
        <Row label="Shape" isDark={isDark}>
          <SelectInput value={field.shape ?? 'circle'} onChange={(v) => onChange('shape', v)}
            isDark={isDark}
            options={[{ v: 'circle', label: 'Circle' }, { v: 'square', label: 'Square' }]}
          />
        </Row>
        <Row label="Button style" isDark={isDark}>
          <SelectInput value={field.button_style ?? ''} onChange={(v) => onChange('button_style', v)}
            isDark={isDark}
            options={[{ v: '', label: 'Default' }, { v: 'check', label: 'Check' }, { v: 'circle', label: 'Circle' }, { v: 'cross', label: 'Cross' }]}
          />
        </Row>
        <Row label="Tick color" isDark={isDark}><ColorInput value={field.tick_color} onChange={(v) => onChange('tick_color', v)} isDark={isDark} /></Row>
        <Row label="Radio buttons (count)" isDark={isDark} fullWidth>
          <span style={{ fontSize: 11, color: isDark ? '#94a3b8' : '#64748b' }}>
            {Array.isArray(field.x) ? field.x.length : 1} button(s).
            Place additional buttons by clicking the canvas with Radio tool active.
          </span>
        </Row>
      </FieldGroup>
    </>
  );
}

function ImageFields({ field, onChange, isDark }) {
  return (
    <>
      <FieldGroup isDark={isDark}>
        <Row label="Field name" isDark={isDark}>
          <TextInput value={field.name} onChange={(v) => onChange('name', v)} placeholder="field_name" isDark={isDark} />
        </Row>
        <Row label="Tooltip" isDark={isDark}>
          <TextInput value={field.tooltip} onChange={(v) => onChange('tooltip', v)} placeholder="Optional tooltip" isDark={isDark} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Required" isDark={isDark}>
          <Toggle value={!!field.required} onChange={(v) => onChange('required', v)} isDark={isDark} />
        </Row>
        <Row label="Background" isDark={isDark}><ColorInput value={field.bg_color} onChange={(v) => onChange('bg_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Width (pt)" isDark={isDark}><NumberInput value={field.width} onChange={(v) => onChange('width', v)} min={1} isDark={isDark} /></Row>
        <Row label="Height (pt)" isDark={isDark}><NumberInput value={field.height} onChange={(v) => onChange('height', v)} min={1} isDark={isDark} /></Row>
      </FieldGroup>
    </>
  );
}

function SignatureFields({ field, onChange, isDark }) {
  return (
    <>
      <FieldGroup isDark={isDark}>
        <Row label="Field name" isDark={isDark}>
          <TextInput value={field.name} onChange={(v) => onChange('name', v)} placeholder="field_name" isDark={isDark} />
        </Row>
        <Row label="Tooltip" isDark={isDark}>
          <TextInput value={field.tooltip} onChange={(v) => onChange('tooltip', v)} placeholder="Optional tooltip" isDark={isDark} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Required" isDark={isDark}>
          <Toggle value={!!field.required} onChange={(v) => onChange('required', v)} isDark={isDark} />
        </Row>
        <Row label="Background" isDark={isDark}><ColorInput value={field.bg_color} onChange={(v) => onChange('bg_color', v)} isDark={isDark} /></Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Width (pt)" isDark={isDark}><NumberInput value={field.width} onChange={(v) => onChange('width', v)} min={1} isDark={isDark} /></Row>
        <Row label="Height (pt)" isDark={isDark}><NumberInput value={field.height} onChange={(v) => onChange('height', v)} min={1} isDark={isDark} /></Row>
      </FieldGroup>
    </>
  );
}

const TYPE_FORMS = {
  text:      TextFields,
  checkbox:  CheckboxFields,
  dropdown:  DropdownFields,
  radio:     RadioFields,
  image:     ImageFields,
  signature: SignatureFields,
};

const RESIZE_HANDLE_W = 6;

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  columnGap: 10,
  rowGap: 8,
  alignContent: 'start',
};

function FieldTypeForm({ field, onChange, isDark }) {
  const Form = TYPE_FORMS[field.widget_type] ?? TextFields;
  return <Form field={field} onChange={onChange} isDark={isDark} />;
}

const BULK_LABELS = {
  required: 'Required',
  tooltip: 'Tooltip',
  width: 'Width (pt)',
  height: 'Height (pt)',
  size: 'Size (pt)',
  font: 'Font',
  font_size: 'Font size',
  font_color: 'Font color',
  alignment: 'Alignment',
  multiline: 'Multiline',
  max_length: 'Max length',
  comb: 'Comb',
  bg_color: 'Background',
  border_width: 'Border width',
  border_color: 'Border color',
  button_style: 'Button style',
  shape: 'Shape',
  tick_color: 'Tick color',
};

function numberMinForBulkKey(key) {
  if (key === 'border_width') return 0;
  if (key === 'font_size' || key === 'size') return 4;
  if (key === 'max_length') return 1;
  return 1;
}

function numberStepForBulkKey(key) {
  if (key === 'max_length') return 1;
  if (key === 'border_width') return 0.5;
  return 0.5;
}

/**
 * Shared properties only — keys are the intersection of bulk-allowed keys for
 * each selected field's widget_type.
 */
function BulkFieldPropertiesForm({ selectedFields, onChange, isDark }) {
  const types = selectedFields.map((f) => f.widget_type);
  const keys = intersectionBulkEditableKeys(types);

  if (keys.length === 0) {
    return (
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: isDark ? '#94a3b8' : '#64748b' }}>
        No shared bulk-editable properties for this selection (widget types have no common editable keys).
      </p>
    );
  }

  return (
    <>
      <div style={{ gridColumn: '1 / -1', marginBottom: 4, fontSize: 11, color: isDark ? '#94a3b8' : '#64748b' }}>
        {selectedFields.length} fields selected · editing shared properties only
      </div>
      {keys.map((key) => {
        const label = BULK_LABELS[key] || key;
        const raw = getCommonValueForKey(selectedFields, key);
        const isMixed = raw === MIXED;

        if (key === 'required' || key === 'multiline' || key === 'comb') {
          const v = isMixed ? null : !!raw;
          return (
            <FieldGroup key={key} isDark={isDark} dividerTop={key !== keys[0]}>
              <Row label={label} isDark={isDark}>
                {isMixed ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, color: isDark ? '#64748b' : '#94a3b8' }}>Mixed</span>
                    <button type="button" onClick={() => onChange(key, true)} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 4, cursor: 'pointer' }}>Set Yes</button>
                    <button type="button" onClick={() => onChange(key, false)} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 4, cursor: 'pointer' }}>Set No</button>
                  </div>
                ) : (
                  <Toggle value={v} onChange={(nv) => onChange(key, nv)} isDark={isDark} />
                )}
              </Row>
            </FieldGroup>
          );
        }

        if (key === 'tooltip' || key === 'font') {
          return (
            <FieldGroup key={key} isDark={isDark} dividerTop={key !== keys[0]}>
              <Row label={isMixed ? `${label} (mixed)` : label} isDark={isDark}>
                <TextInput
                  value={isMixed ? '' : raw}
                  onChange={(v) => onChange(key, v)}
                  placeholder={isMixed ? 'Mixed — type to set all' : ''}
                  isDark={isDark}
                />
              </Row>
            </FieldGroup>
          );
        }

        if (key === 'alignment') {
          return (
            <FieldGroup key={key} isDark={isDark} dividerTop={key !== keys[0]}>
              <Row label={label} isDark={isDark}>
                <SelectInput
                  value={isMixed ? '' : String(raw ?? 0)}
                  onChange={(v) => onChange(key, v === null || v === '' ? 0 : Number(v))}
                  isDark={isDark}
                  options={[
                    ...(isMixed ? [{ v: '', label: 'Mixed' }] : []),
                    { v: '0', label: 'Left' },
                    { v: '1', label: 'Center' },
                    { v: '2', label: 'Right' },
                  ]}
                />
              </Row>
            </FieldGroup>
          );
        }

        if (key === 'button_style') {
          return (
            <FieldGroup key={key} isDark={isDark} dividerTop={key !== keys[0]}>
              <Row label={label} isDark={isDark}>
                <SelectInput
                  value={isMixed ? '' : (raw ?? '')}
                  onChange={(v) => onChange(key, v)}
                  isDark={isDark}
                  options={[
                    { v: '', label: isMixed ? 'Mixed' : 'Default' },
                    { v: 'check', label: 'Check' },
                    { v: 'circle', label: 'Circle' },
                    { v: 'cross', label: 'Cross' },
                  ]}
                />
              </Row>
            </FieldGroup>
          );
        }

        if (key === 'shape') {
          return (
            <FieldGroup key={key} isDark={isDark} dividerTop={key !== keys[0]}>
              <Row label={label} isDark={isDark}>
                <SelectInput
                  value={isMixed ? '' : (raw ?? 'circle')}
                  onChange={(v) => onChange(key, v)}
                  isDark={isDark}
                  options={[
                    ...(isMixed ? [{ v: '', label: 'Mixed' }] : []),
                    { v: 'circle', label: 'Circle' },
                    { v: 'square', label: 'Square' },
                  ]}
                />
              </Row>
            </FieldGroup>
          );
        }

        if (key === 'font_color' || key === 'bg_color' || key === 'border_color' || key === 'tick_color') {
          return (
            <FieldGroup key={key} isDark={isDark} dividerTop={key !== keys[0]}>
              <Row label={isMixed ? `${label} (mixed)` : label} isDark={isDark}>
                <ColorInput value={isMixed ? null : (raw ?? null)} onChange={(v) => onChange(key, v)} isDark={isDark} />
              </Row>
            </FieldGroup>
          );
        }

        if (
          key === 'width'
          || key === 'height'
          || key === 'size'
          || key === 'font_size'
          || key === 'max_length'
          || key === 'border_width'
        ) {
          return (
            <FieldGroup key={key} isDark={isDark} dividerTop={key !== keys[0]}>
              <Row label={isMixed ? `${label} (mixed)` : label} isDark={isDark}>
                <NumberInput
                  value={isMixed ? null : raw}
                  onChange={(v) => onChange(key, v)}
                  min={numberMinForBulkKey(key)}
                  step={numberStepForBulkKey(key)}
                  isDark={isDark}
                />
              </Row>
            </FieldGroup>
          );
        }

        return null;
      })}
    </>
  );
}

BulkFieldPropertiesForm.propTypes = {
  selectedFields: PropTypes.arrayOf(PropTypes.object).isRequired,
  onChange:         PropTypes.func.isRequired,
  isDark:           PropTypes.bool.isRequired,
};

// ── Panel ─────────────────────────────────────────────────────────────────────

export default function FieldPropertiesPanel({
  selectedFields,
  onFieldChange,
  onDelete,
  isDark,
  mappingEnabled,
  binding,
  onBindingChange,
  registry,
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
                Multiple fields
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
            <BulkFieldPropertiesForm selectedFields={selectedFields} onChange={onChange} isDark={isDark} />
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

            <FieldTypeForm field={singleField} onChange={onChange} isDark={isDark} />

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
  isDark:           PropTypes.bool.isRequired,
  mappingEnabled:   PropTypes.bool,
  binding:          PropTypes.object,            // current FieldBinding for this field
  onBindingChange:  PropTypes.func,              // (binding) => void
  registry:         PropTypes.shape({
    expressions: PropTypes.array,
    providers:   PropTypes.arrayOf(PropTypes.string),
  }),
};

FieldPropertiesPanel.defaultProps = {
  mappingEnabled:  false,
  binding:         null,
  onBindingChange: () => {},
  registry:        null,
};
