import React from 'react';
import {
  ColorInput,
  FieldGroup,
  NumberInput,
  Row,
  TextInput,
  Toggle,
} from '../FieldPropertyInputs';

/** Property spec keys allowed for bulk edit when widget_type is `signature`. */
export const BULK_EDITABLE_KEYS = new Set(['required', 'tooltip', 'width', 'height']);

export default function SignatureFieldForm({ field, onChange, isDark }) {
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
