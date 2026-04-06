import React from 'react';
import {
  ColorInput,
  FieldGroup,
  MixedBooleanPickers,
  NumberInput,
  Row,
  TextInput,
  Toggle,
} from '../FieldPropertyInputs';

/** Property spec keys allowed for bulk edit when widget_type is `signature`. */
export const BULK_EDITABLE_KEYS = new Set(['required', 'tooltip', 'width', 'height']);

function propDisabled(bulkMulti, key) {
  return !!(bulkMulti && !BULK_EDITABLE_KEYS.has(key));
}

export default function SignatureFieldForm({
  field,
  onChange,
  isDark,
  mixedKeys,
  hideNameField,
  bulkMultiSelect,
  onRequestBgColorSample,
}) {
  const mk = mixedKeys ?? new Set();
  const bm = !!bulkMultiSelect;

  return (
    <>
      <FieldGroup isDark={isDark}>
        {!hideNameField && (
          <Row label="Field name" isDark={isDark} muted={propDisabled(bm, 'name')}>
            <TextInput value={field.name} onChange={(v) => onChange('name', v)} placeholder="field_name" isDark={isDark} disabled={propDisabled(bm, 'name')} />
          </Row>
        )}
        <Row label={mk.has('tooltip') ? 'Tooltip (mixed)' : 'Tooltip'} isDark={isDark} muted={propDisabled(bm, 'tooltip')}>
          <TextInput
            value={mk.has('tooltip') ? '' : field.tooltip}
            onChange={(v) => onChange('tooltip', v)}
            placeholder={mk.has('tooltip') ? 'Mixed — type to set all' : 'Optional tooltip'}
            isDark={isDark}
            disabled={propDisabled(bm, 'tooltip')}
          />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Required" isDark={isDark} muted={propDisabled(bm, 'required')}>
          {mk.has('required') ? (
            <MixedBooleanPickers onPick={(v) => onChange('required', v)} isDark={isDark} disabled={propDisabled(bm, 'required')} />
          ) : (
            <Toggle value={!!field.required} onChange={(v) => onChange('required', v)} isDark={isDark} disabled={propDisabled(bm, 'required')} />
          )}
        </Row>
        <Row label={mk.has('bg_color') ? 'Background (mixed)' : 'Background'} isDark={isDark} muted={propDisabled(bm, 'bg_color')}>
          <ColorInput
            value={mk.has('bg_color') ? null : field.bg_color}
            onChange={(v) => onChange('bg_color', v)}
            isDark={isDark}
            disabled={propDisabled(bm, 'bg_color')}
            onRequestSampleFromDocument={!propDisabled(bm, 'bg_color') ? onRequestBgColorSample : undefined}
          />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label={mk.has('width') ? 'Width (pt) (mixed)' : 'Width (pt)'} isDark={isDark} muted={propDisabled(bm, 'width')}>
          <NumberInput value={mk.has('width') ? null : field.width} onChange={(v) => onChange('width', v)} min={1} isDark={isDark} disabled={propDisabled(bm, 'width')} />
        </Row>
        <Row label={mk.has('height') ? 'Height (pt) (mixed)' : 'Height (pt)'} isDark={isDark} muted={propDisabled(bm, 'height')}>
          <NumberInput value={mk.has('height') ? null : field.height} onChange={(v) => onChange('height', v)} min={1} isDark={isDark} disabled={propDisabled(bm, 'height')} />
        </Row>
      </FieldGroup>
    </>
  );
}
