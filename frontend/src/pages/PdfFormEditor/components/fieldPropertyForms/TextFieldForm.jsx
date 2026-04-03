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

function propDisabled(bulkMulti, key) {
  return !!(bulkMulti && !BULK_EDITABLE_KEYS.has(key));
}

export default function TextFieldForm({
  field,
  onChange,
  isDark,
  mixedKeys,
  hideNameField,
  bulkMultiSelect,
}) {
  const mk = mixedKeys ?? new Set();
  const bm = !!bulkMultiSelect;

  return (
    <>
      <FieldGroup isDark={isDark}>
        {!hideNameField && (
          <Row label="Field name" isDark={isDark} muted={propDisabled(bm, 'name')}>
            <TextInput
              value={field.name}
              onChange={(v) => onChange('name', v)}
              placeholder="field_name"
              isDark={isDark}
              disabled={propDisabled(bm, 'name')}
            />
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
        <Row label={mk.has('width') ? 'Width (pt) (mixed)' : 'Width (pt)'} isDark={isDark} muted={propDisabled(bm, 'width')}>
          <NumberInput value={mk.has('width') ? null : field.width} onChange={(v) => onChange('width', v)} min={1} isDark={isDark} disabled={propDisabled(bm, 'width')} />
        </Row>
        <Row label={mk.has('height') ? 'Height (pt) (mixed)' : 'Height (pt)'} isDark={isDark} muted={propDisabled(bm, 'height')}>
          <NumberInput value={mk.has('height') ? null : field.height} onChange={(v) => onChange('height', v)} min={1} isDark={isDark} disabled={propDisabled(bm, 'height')} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label={mk.has('font_size') ? 'Font size (mixed)' : 'Font size'} isDark={isDark} muted={propDisabled(bm, 'font_size')}>
          <NumberInput value={mk.has('font_size') ? null : field.font_size} onChange={(v) => onChange('font_size', v)} min={4} isDark={isDark} disabled={propDisabled(bm, 'font_size')} />
        </Row>
        <Row label={mk.has('font_color') ? 'Font color (mixed)' : 'Font color'} isDark={isDark} muted={propDisabled(bm, 'font_color')}>
          <ColorInput value={mk.has('font_color') ? null : field.font_color} onChange={(v) => onChange('font_color', v)} isDark={isDark} disabled={propDisabled(bm, 'font_color')} />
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
        <Row label="Required" isDark={isDark} muted={propDisabled(bm, 'required')}>
          {mk.has('required') ? (
            <MixedBooleanPickers onPick={(v) => onChange('required', v)} isDark={isDark} disabled={propDisabled(bm, 'required')} />
          ) : (
            <Toggle value={!!field.required} onChange={(v) => onChange('required', v)} isDark={isDark} disabled={propDisabled(bm, 'required')} />
          )}
        </Row>
        <Row label={mk.has('bg_color') ? 'Background (mixed)' : 'Background'} isDark={isDark} muted={propDisabled(bm, 'bg_color')}>
          <ColorInput value={mk.has('bg_color') ? null : field.bg_color} onChange={(v) => onChange('bg_color', v)} isDark={isDark} disabled={propDisabled(bm, 'bg_color')} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label="Alignment" isDark={isDark} muted={propDisabled(bm, 'alignment')}>
          <SelectInput
            value={mk.has('alignment') ? '' : String(field.alignment ?? 0)}
            onChange={(v) => onChange('alignment', v === null || v === '' ? 0 : Number(v))}
            isDark={isDark}
            disabled={propDisabled(bm, 'alignment')}
            options={[
              ...(mk.has('alignment') ? [{ v: '', label: 'Mixed' }] : []),
              { v: '0', label: 'Left' },
              { v: '1', label: 'Center' },
              { v: '2', label: 'Right' },
            ]}
          />
        </Row>
        <Row label="Multiline" isDark={isDark} muted={propDisabled(bm, 'multiline')}>
          {mk.has('multiline') ? (
            <MixedBooleanPickers onPick={(v) => onChange('multiline', v)} isDark={isDark} disabled={propDisabled(bm, 'multiline')} />
          ) : (
            <Toggle value={!!field.multiline} onChange={(v) => onChange('multiline', v)} isDark={isDark} disabled={propDisabled(bm, 'multiline')} />
          )}
        </Row>
        <Row label={mk.has('max_length') ? 'Max length (mixed)' : 'Max length'} isDark={isDark} muted={propDisabled(bm, 'max_length')}>
          <NumberInput value={mk.has('max_length') ? null : field.max_length} onChange={(v) => onChange('max_length', v)} min={1} step={1} isDark={isDark} disabled={propDisabled(bm, 'max_length')} />
        </Row>
        <Row label="Comb (needs max length)" isDark={isDark} muted={propDisabled(bm, 'comb')}>
          {mk.has('comb') ? (
            <MixedBooleanPickers onPick={(v) => onChange('comb', v)} isDark={isDark} disabled={propDisabled(bm, 'comb')} />
          ) : (
            <Toggle value={!!field.comb} onChange={(v) => onChange('comb', v)} isDark={isDark} disabled={propDisabled(bm, 'comb')} />
          )}
        </Row>
      </FieldGroup>
    </>
  );
}
