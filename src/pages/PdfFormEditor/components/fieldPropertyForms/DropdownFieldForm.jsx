import React from 'react';
import {
  ColorInput,
  FieldGroup,
  MixedBooleanPickers,
  inputStyle,
  NumberInput,
  Row,
  TextInput,
  Toggle,
} from '../FieldPropertyInputs';
import PdfStandardFontSelect from '../PdfStandardFontSelect';
import FontSizeSourceHint from '../FontSizeSourceHint';
import {
  resolveDocumentDefaultFontSizePt,
  resolveTextFieldFontSizePt,
} from '../../utils/textFieldLayout';

/** Property spec keys allowed for bulk edit when widget_type is `dropdown`. */
export const BULK_EDITABLE_KEYS = new Set([
  'required',
  'tooltip',
  'options',
  'width',
  'height',
  'font',
  'font_size',
  'font_color',
  'bg_color',
  'border_color',
  'border_width',
]);

function propDisabled(bulkMulti, key) {
  return !!(bulkMulti && !BULK_EDITABLE_KEYS.has(key));
}

export default function DropdownFieldForm({
  field,
  onChange,
  isDark,
  mixedKeys,
  hideNameField,
  bulkMultiSelect,
  onRequestBgColorSample,
  documentStyle = {},
}) {
  const mk = mixedKeys ?? new Set();
  const bm = !!bulkMultiSelect;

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

  const optionsMixed = mk.has('options');
  const optionsDisabled = propDisabled(bm, 'options');

  const docDefaultFontSize = resolveDocumentDefaultFontSizePt(documentStyle);

  const handleFontSizeChange = (value) => {
    if (value == null || value === docDefaultFontSize) {
      onChange('font_size', null);
      return;
    }
    onChange('font_size', value);
  };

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
        <Row label={mk.has('width') ? 'Width (pt) (mixed)' : 'Width (pt)'} isDark={isDark} muted={propDisabled(bm, 'width')}>
          <NumberInput value={mk.has('width') ? null : field.width} onChange={(v) => onChange('width', v)} min={1} isDark={isDark} disabled={propDisabled(bm, 'width')} />
        </Row>
        <Row label={mk.has('height') ? 'Height (pt) (mixed)' : 'Height (pt)'} isDark={isDark} muted={propDisabled(bm, 'height')}>
          <NumberInput value={mk.has('height') ? null : field.height} onChange={(v) => onChange('height', v)} min={1} isDark={isDark} disabled={propDisabled(bm, 'height')} />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row label={optionsMixed ? 'Options (mixed)' : 'Options (one per line, display|export)'} isDark={isDark} fullWidth muted={optionsDisabled}>
          <textarea
            value={optionsMixed ? '' : optionsText}
            onChange={(e) => handleOptionsChange(e.target.value)}
            rows={5}
            placeholder={optionsMixed ? 'Mixed — paste options to set all fields' : 'Option 1\nDisplay|export_value'}
            disabled={optionsDisabled}
            style={{ ...inputStyle(isDark), resize: 'vertical', fontFamily: 'monospace', fontSize: 11, cursor: optionsDisabled ? 'not-allowed' : undefined }}
          />
        </Row>
      </FieldGroup>
      <FieldGroup isDark={isDark} dividerTop>
        <Row
          label={mk.has('font') ? 'Font (mixed)' : 'Font'}
          isDark={isDark}
          fullWidth
          muted={propDisabled(bm, 'font')}
        >
          <PdfStandardFontSelect
            font={mk.has('font') ? undefined : field.font}
            onChange={(v) => onChange('font', v)}
            isDark={isDark}
            disabled={propDisabled(bm, 'font')}
            mixed={mk.has('font')}
          />
        </Row>
        <Row label={mk.has('font_size') ? 'Font size (mixed)' : 'Font size'} isDark={isDark} muted={propDisabled(bm, 'font_size')} fullWidth>
          <NumberInput
            value={mk.has('font_size') ? null : resolveTextFieldFontSizePt(field, documentStyle)}
            onChange={handleFontSizeChange}
            min={4}
            isDark={isDark}
            disabled={propDisabled(bm, 'font_size')}
          />
          {!bm && !mk.has('font_size') && (
            <FontSizeSourceHint
              field={field}
              isDark={isDark}
              onClearOverride={() => onChange('font_size', null)}
            />
          )}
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
          <ColorInput
            value={mk.has('bg_color') ? null : field.bg_color}
            onChange={(v) => onChange('bg_color', v)}
            isDark={isDark}
            disabled={propDisabled(bm, 'bg_color')}
            onRequestSampleFromDocument={!propDisabled(bm, 'bg_color') ? onRequestBgColorSample : undefined}
          />
        </Row>
      </FieldGroup>
    </>
  );
}
