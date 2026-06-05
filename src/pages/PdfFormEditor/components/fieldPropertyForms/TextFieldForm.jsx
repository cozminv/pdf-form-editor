import React, { useEffect, useMemo, useState } from 'react';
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
import {
  estimatedLineCountFromHeightPt,
  hasExplicitTextFieldFontSize,
  resolveDocumentDefaultFontSizePt,
  resolveTextFieldFontSizePt,
  suggestedTextFieldHeightPt,
} from '../../utils/textFieldLayout';
import FontSizeSourceHint from '../FontSizeSourceHint';
import PdfStandardFontSelect from '../PdfStandardFontSelect';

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
  onRequestBgColorSample,
  documentStyle = {},
}) {
  const mk = mixedKeys ?? new Set();
  const bm = !!bulkMultiSelect;

  const effectiveFontSize = useMemo(
    () => resolveTextFieldFontSizePt(field, documentStyle),
    [field.font_size, documentStyle],
  );

  const docDefaultFontSize = useMemo(
    () => resolveDocumentDefaultFontSizePt(documentStyle),
    [documentStyle],
  );

  const handleFontSizeChange = (value) => {
    if (value == null || value === docDefaultFontSize) {
      onChange('font_size', null);
      return;
    }
    onChange('font_size', value);
  };

  const [targetLines, setTargetLines] = useState(() =>
    estimatedLineCountFromHeightPt(field.height, effectiveFontSize),
  );

  // Keep target line count in sync with the drawn box when you select or resize (height / font change).
  useEffect(() => {
    setTargetLines(estimatedLineCountFromHeightPt(field.height, effectiveFontSize));
  }, [field.id, field.height, effectiveFontSize]);

  const suggestedHeightPt = useMemo(
    () => suggestedTextFieldHeightPt(effectiveFontSize, targetLines),
    [effectiveFontSize, targetLines],
  );

  const linesFromDrawnHeight = useMemo(
    () => estimatedLineCountFromHeightPt(field.height, effectiveFontSize),
    [field.height, effectiveFontSize],
  );

  const showLineCountHelper = !bm && !!field.multiline;

  const showMultilineExplicitHint =
    !bm && !field.multiline && linesFromDrawnHeight >= 2;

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
        {showMultilineExplicitHint && (
          <Row label="Hint" isDark={isDark} fullWidth>
            <p
              style={{
                margin: 0,
                fontSize: 11,
                lineHeight: 1.45,
                color: isDark ? '#fbbf24' : '#b45309',
              }}
            >
              This height fits about {linesFromDrawnHeight} lines. Turn on{' '}
              <strong>Multiline</strong> if the field should accept multiple lines of text
              (single-line fields stay one row in PDF viewers).
            </p>
          </Row>
        )}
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
            value={mk.has('font_size') ? null : effectiveFontSize}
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
        {showLineCountHelper && (
          <Row label="Target lines" isDark={isDark} fullWidth>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <NumberInput
                  value={targetLines}
                  onChange={(v) => setTargetLines(v == null || v < 1 ? 1 : Math.min(50, Math.floor(v)))}
                  min={1}
                  step={1}
                  isDark={isDark}
                />
                <span style={{ fontSize: 11, color: isDark ? '#94a3b8' : '#64748b' }}>
                  ≈ {suggestedHeightPt} pt tall
                  {!hasExplicitTextFieldFontSize(field) &&
                    ` (using ${effectiveFontSize} pt document default)`}
                </span>
                <button
                  type="button"
                  onClick={() => onChange('height', suggestedHeightPt)}
                  style={{
                    fontSize: 11,
                    padding: '4px 10px',
                    borderRadius: 5,
                    border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
                    background: isDark ? '#1e3a8a' : '#eff6ff',
                    color: isDark ? '#93c5fd' : '#1d4ed8',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  Apply height
                </button>
              </div>
              <span style={{ fontSize: 10, color: isDark ? '#64748b' : '#94a3b8' }}>
                Drawn box ≈ {linesFromDrawnHeight} line{linesFromDrawnHeight === 1 ? '' : 's'}; value
                updates when you select or resize the field. Edit the number and Apply to set an exact
                line count.
              </span>
            </div>
          </Row>
        )}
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
