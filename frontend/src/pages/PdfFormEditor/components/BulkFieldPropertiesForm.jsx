/**
 * Multi-select field properties: only keys shared across selected widget types.
 */

import React from 'react';
import PropTypes from 'prop-types';
import {
  ColorInput,
  FieldGroup,
  NumberInput,
  Row,
  SelectInput,
  TextInput,
  Toggle,
} from './FieldPropertyInputs';
import {
  getCommonValueForKey,
  intersectionBulkEditableKeys,
  MIXED,
} from '../utils/bulkFieldProperties';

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

export default function BulkFieldPropertiesForm({ selectedFields, onChange, isDark }) {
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
  onChange:       PropTypes.func.isRequired,
  isDark:         PropTypes.bool.isRequired,
};
