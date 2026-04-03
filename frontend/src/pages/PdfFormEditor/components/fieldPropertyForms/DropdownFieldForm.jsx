import React from 'react';
import {
  ColorInput,
  FieldGroup,
  inputStyle,
  NumberInput,
  Row,
  TextInput,
  Toggle,
} from '../FieldPropertyInputs';

/** Property spec keys allowed for bulk edit when widget_type is `dropdown`. */
export const BULK_EDITABLE_KEYS = new Set([
  'required',
  'tooltip',
  'width',
  'height',
  'font',
  'font_size',
  'font_color',
  'bg_color',
  'border_color',
  'border_width',
]);

export default function DropdownFieldForm({ field, onChange, isDark }) {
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
