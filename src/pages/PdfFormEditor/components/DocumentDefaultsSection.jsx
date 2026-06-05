/**
 * Document-wide defaults for newly placed fields and autosize (/Helv 0 Tf) widgets.
 */

import React from 'react';
import PropTypes from 'prop-types';
import { FieldGroup, NumberInput, Row } from './FieldPropertyInputs';
import {
  DEFAULT_TEXT_FIELD_FONT_SIZE_PT,
  resolveDocumentDefaultFontSizePt,
} from '../utils/textFieldLayout';

export default function DocumentDefaultsSection({
  documentStyle,
  onDocumentStyleChange,
  isDark,
}) {
  const defaultFontSize = resolveDocumentDefaultFontSizePt(documentStyle);
  const hasCustomDocDefault =
    typeof documentStyle?.font_size === 'number' && documentStyle.font_size > 0;

  return (
    <FieldGroup isDark={isDark}>
      <Row label="Default font size" isDark={isDark} fullWidth>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <NumberInput
            value={defaultFontSize}
            onChange={(v) => onDocumentStyleChange('font_size', v)}
            min={4}
            isDark={isDark}
          />
          <span style={{ fontSize: 10, color: isDark ? '#64748b' : '#94a3b8', lineHeight: 1.4 }}>
            {hasCustomDocDefault
              ? 'Document default — used by autosize fields and new fields unless overridden.'
              : `Built-in default (${DEFAULT_TEXT_FIELD_FONT_SIZE_PT} pt) — PDF autosize (/Helv 0 Tf).`}
          </span>
        </div>
      </Row>
    </FieldGroup>
  );
}

DocumentDefaultsSection.propTypes = {
  documentStyle: PropTypes.object,
  onDocumentStyleChange: PropTypes.func.isRequired,
  isDark: PropTypes.bool,
};
