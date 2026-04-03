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

/** Property spec keys allowed for bulk edit when widget_type is `text`. */
export const BULK_EDITABLE_KEYS = new Set([
  'required',
  'tooltip',
  'width',
  'height',
  'font',
  'font_size',
  'font_color',
  'alignment',
  'multiline',
  'max_length',
  'comb',
  'bg_color',
  'border_color',
  'border_width',
]);

export default function TextFieldForm({ field, onChange, isDark }) {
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
