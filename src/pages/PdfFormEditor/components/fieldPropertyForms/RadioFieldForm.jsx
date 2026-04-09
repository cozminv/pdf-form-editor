import React from 'react';
import {
  ColorInput,
  FieldGroup,
  MixedBooleanPickers,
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

function propDisabled(bulkMulti, key) {
  return !!(bulkMulti && !BULK_EDITABLE_KEYS.has(key));
}

export default function RadioFieldForm({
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

  const countLine = mk.has('x')
    ? 'Mixed button counts across selection — adjust each field on the canvas.'
    : `${Array.isArray(field.x) ? field.x.length : 1} button(s). Place additional buttons by clicking the canvas with Radio tool active.`;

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
        <Row label={mk.has('border_width') ? 'Border width (mixed)' : 'Border width'} isDark={isDark} muted={propDisabled(bm, 'border_width')}>
          <NumberInput value={mk.has('border_width') ? null : field.border_width} onChange={(v) => onChange('border_width', v)} min={0} step={0.5} isDark={isDark} disabled={propDisabled(bm, 'border_width')} />
        </Row>
        <Row label={mk.has('border_color') ? 'Border color (mixed)' : 'Border color'} isDark={isDark} muted={propDisabled(bm, 'border_color')}>
          <ColorInput value={mk.has('border_color') ? null : field.border_color} onChange={(v) => onChange('border_color', v)} isDark={isDark} disabled={propDisabled(bm, 'border_color')} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label={mk.has('size') ? 'Size (pt) (mixed)' : 'Size (pt)'} isDark={isDark} muted={propDisabled(bm, 'size')}>
          <NumberInput value={mk.has('size') ? null : field.size} onChange={(v) => onChange('size', v)} min={4} isDark={isDark} disabled={propDisabled(bm, 'size')} />
        </Row>
        <Row label="Shape" isDark={isDark} muted={propDisabled(bm, 'shape')}>
          <SelectInput
            value={mk.has('shape') ? '' : (field.shape ?? 'circle')}
            onChange={(v) => onChange('shape', v)}
            isDark={isDark}
            disabled={propDisabled(bm, 'shape')}
            options={
              mk.has('shape')
                ? [
                    { v: '', label: 'Mixed' },
                    { v: 'circle', label: 'Circle' },
                    { v: 'square', label: 'Square' },
                  ]
                : [
                    { v: 'circle', label: 'Circle' },
                    { v: 'square', label: 'Square' },
                  ]
            }
          />
        </Row>
        <Row label="Button style" isDark={isDark} muted={propDisabled(bm, 'button_style')}>
          <SelectInput
            value={mk.has('button_style') ? '' : (field.button_style ?? '')}
            onChange={(v) => onChange('button_style', v)}
            isDark={isDark}
            disabled={propDisabled(bm, 'button_style')}
            options={[
              { v: '', label: mk.has('button_style') ? 'Mixed' : 'Default' },
              { v: 'check', label: 'Check' },
              { v: 'circle', label: 'Circle' },
              { v: 'cross', label: 'Cross' },
            ]}
          />
        </Row>
        <Row label={mk.has('tick_color') ? 'Tick color (mixed)' : 'Tick color'} isDark={isDark} fullWidth muted={propDisabled(bm, 'tick_color')}>
          <ColorInput value={mk.has('tick_color') ? null : field.tick_color} onChange={(v) => onChange('tick_color', v)} isDark={isDark} disabled={propDisabled(bm, 'tick_color')} />
        </Row>
        <Row label="Radio buttons (count)" isDark={isDark} fullWidth muted={propDisabled(bm, 'x')}>
          <span style={{ fontSize: 11, color: isDark ? '#94a3b8' : '#64748b' }}>
            {countLine}
          </span>
        </Row>
      </FieldGroup>
    </>
  );
}
