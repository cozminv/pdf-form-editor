import React from 'react';
import PropTypes from 'prop-types';
import { hasExplicitTextFieldFontSize } from '../utils/textFieldLayout';

/** Explains whether font size is stored on the widget or inherited from document/default. */
export default function FontSizeSourceHint({ field, isDark, onClearOverride, showClear = true }) {
  const explicit = hasExplicitTextFieldFontSize(field);

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 }}>
      <span
        style={{
          fontSize: 10,
          lineHeight: 1.3,
          padding: '2px 6px',
          borderRadius: 4,
          fontWeight: 600,
          color: explicit
            ? (isDark ? '#fcd34d' : '#92400e')
            : (isDark ? '#93c5fd' : '#1d4ed8'),
          background: explicit
            ? (isDark ? 'rgba(251, 191, 36, 0.12)' : '#fef3c7')
            : (isDark ? 'rgba(59, 130, 246, 0.12)' : '#eff6ff'),
        }}
      >
        {explicit ? 'Field override' : 'Document default'}
      </span>
      {explicit && showClear && onClearOverride && (
        <button
          type="button"
          onClick={onClearOverride}
          style={{
            fontSize: 10,
            padding: 0,
            border: 'none',
            background: 'none',
            color: isDark ? '#93c5fd' : '#2563eb',
            cursor: 'pointer',
            textDecoration: 'underline',
          }}
        >
          Use document default
        </button>
      )}
    </div>
  );
}

FontSizeSourceHint.propTypes = {
  field: PropTypes.object.isRequired,
  isDark: PropTypes.bool,
  onClearOverride: PropTypes.func,
  showClear: PropTypes.bool,
};
