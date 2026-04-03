import React from 'react';
import {
  ColorInput,
  FieldGroup,
  NumberInput,
  Row,
  SelectInput,
  TextInput,
  Toggle,
} from '../FieldPropertyInputs';

/** Property spec keys allowed for bulk edit when widget_type is `radio`. */
export const BULK_EDITABLE_KEYS = new Set([
  'required',
  'tooltip',
  'size',
  'button_style',
  'shape',
  'tick_color',
  'bg_color',
  'border_color',
  'border_width',
]);

export default function RadioFieldForm({ field, onChange, isDark }) {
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
