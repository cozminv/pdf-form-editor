/**
 * FieldBox
 *
 * Renders a single form-field rectangle on top of a PDF page canvas.
 * All position/size values are in screen pixels (pre-scaled by the caller).
 *
 * Supports:
 *  - click to select / shift-click to multi-select
 *  - drag to move
 *  - 8 resize handles (corners + edge midpoints)
 */

import React, { useCallback, useRef } from 'react';
import PropTypes from 'prop-types';

// ── Resize handle positions ──────────────────────────────────────────────────
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

const HANDLE_CURSORS = {
  nw: 'nw-resize', n: 'n-resize', ne: 'ne-resize',
  e:  'e-resize',  se: 'se-resize', s: 's-resize',
  sw: 'sw-resize', w: 'w-resize',
};

// Pixel inset for each handle from the box edge
const HANDLE_SIZE = 8;

function handleStyle(pos) {
  const half = HANDLE_SIZE / 2;
  const style = { width: HANDLE_SIZE, height: HANDLE_SIZE };
  if (pos.includes('n')) style.top = -half;
  if (pos.includes('s')) style.bottom = -half;
  if (!pos.includes('n') && !pos.includes('s')) style.top = `calc(50% - ${half}px)`;
  if (pos.includes('w')) style.left = -half;
  if (pos.includes('e')) style.right = -half;
  if (!pos.includes('w') && !pos.includes('e')) style.left = `calc(50% - ${half}px)`;
  return style;
}

// ── Color per field type ─────────────────────────────────────────────────────
// Fills use type color only when a data mapping exists; selection alone does not darken the fill.
const TYPE_COLORS = {
  text: {
    border: '#3b82f6',
    bgMappedUnselected: 'rgba(59,130,246,0.26)',
    bgMappedSelected: 'rgba(59,130,246,0.20)',
  },
  checkbox: {
    border: '#10b981',
    bgMappedUnselected: 'rgba(16,185,129,0.26)',
    bgMappedSelected: 'rgba(16,185,129,0.20)',
  },
  dropdown: {
    border: '#8b5cf6',
    bgMappedUnselected: 'rgba(139,92,246,0.26)',
    bgMappedSelected: 'rgba(139,92,246,0.20)',
  },
  radio: {
    border: '#f59e0b',
    bgMappedUnselected: 'rgba(245,158,11,0.26)',
    bgMappedSelected: 'rgba(245,158,11,0.20)',
  },
  image: {
    border: '#ec4899',
    bgMappedUnselected: 'rgba(236,72,153,0.26)',
    bgMappedSelected: 'rgba(236,72,153,0.20)',
  },
  signature: {
    border: '#ef4444',
    bgMappedUnselected: 'rgba(239,68,68,0.26)',
    bgMappedSelected: 'rgba(239,68,68,0.20)',
  },
};

const BG_UNSELECTED_PLAIN = 'rgba(255,255,255,0.04)';

// ── Component ────────────────────────────────────────────────────────────────
export default function FieldBox({
  field,
  screenX,
  screenY,
  screenW,
  screenH,
  isSelected,
  hasDataMapping,
  onSelect,
  onMove,
  onResize,
}) {
  const dragStart = useRef(null);
  const resizeStart = useRef(null);

  const colors = TYPE_COLORS[field.widget_type] ?? TYPE_COLORS.text;

  const backgroundColor = hasDataMapping
    ? (isSelected ? colors.bgMappedSelected : colors.bgMappedUnselected)
    : BG_UNSELECTED_PLAIN;

  // ── Drag ──────────────────────────────────────────────────────────────────
  const handleMouseDownMove = useCallback(
    (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      onSelect(field.id, e.shiftKey);

      const startX = e.clientX;
      const startY = e.clientY;
      const origX = screenX;
      const origY = screenY;

      dragStart.current = { startX, startY, origX, origY };

      function onMouseMove(mv) {
        const dx = mv.clientX - startX;
        const dy = mv.clientY - startY;
        onMove(field.id, origX + dx, origY + dy);
      }

      function onMouseUp() {
        dragStart.current = null;
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
      }

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    },
    [field.id, screenX, screenY, onSelect, onMove],
  );

  // ── Resize ────────────────────────────────────────────────────────────────
  const handleResizeMouseDown = useCallback(
    (handle, e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      const startX = e.clientX;
      const startY = e.clientY;
      resizeStart.current = { startX, startY, origX: screenX, origY: screenY, origW: screenW, origH: screenH };

      function onMouseMove(mv) {
        const dx = mv.clientX - startX;
        const dy = mv.clientY - startY;
        let { origX, origY, origW, origH } = resizeStart.current;

        let newX = origX, newY = origY, newW = origW, newH = origH;

        if (handle.includes('e')) newW = Math.max(12, origW + dx);
        if (handle.includes('w')) { newX = origX + dx; newW = Math.max(12, origW - dx); }
        if (handle.includes('s')) newH = Math.max(12, origH + dy);
        if (handle.includes('n')) { newY = origY + dy; newH = Math.max(12, origH - dy); }

        onResize(field.id, newX, newY, newW, newH);
      }

      function onMouseUp() {
        resizeStart.current = null;
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
      }

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    },
    [field.id, screenX, screenY, screenW, screenH, onResize],
  );

  // ── Render ────────────────────────────────────────────────────────────────
  const minDim = Math.min(screenW, screenH);
  const labelSize = Math.max(8, Math.min(11, minDim * 0.3));

  return (
    <div
      style={{
        position: 'absolute',
        left: screenX,
        top: screenY,
        width: Math.max(12, screenW),
        height: Math.max(12, screenH),
        border: `2px ${isSelected ? 'solid' : 'dashed'} ${colors.border}`,
        backgroundColor,
        boxSizing: 'border-box',
        cursor: 'move',
        userSelect: 'none',
        zIndex: isSelected ? 20 : 10,
        borderRadius: 2,
        transition: 'box-shadow 0.1s',
        boxShadow: isSelected ? `0 0 0 2px ${colors.border}44` : 'none',
      }}
      onMouseDown={handleMouseDownMove}
    >
      {/* Label */}
      <span
        style={{
          position: 'absolute',
          top: 1,
          left: 2,
          fontSize: labelSize,
          lineHeight: 1,
          color: colors.border,
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          maxWidth: '100%',
          fontFamily: 'monospace',
        }}
      >
        {field.name}
      </span>

      {/* Resize handles — only when selected */}
      {isSelected &&
        HANDLES.map((pos) => (
          <div
            key={pos}
            style={{
              position: 'absolute',
              ...handleStyle(pos),
              background: '#fff',
              border: `1.5px solid ${colors.border}`,
              borderRadius: 2,
              cursor: HANDLE_CURSORS[pos],
              zIndex: 30,
            }}
            onMouseDown={(e) => handleResizeMouseDown(pos, e)}
          />
        ))}
    </div>
  );
}

FieldBox.propTypes = {
  field:          PropTypes.object.isRequired,
  screenX:        PropTypes.number.isRequired,
  screenY:        PropTypes.number.isRequired,
  screenW:        PropTypes.number.isRequired,
  screenH:        PropTypes.number.isRequired,
  isSelected:     PropTypes.bool.isRequired,
  hasDataMapping: PropTypes.bool,
  onSelect:       PropTypes.func.isRequired,  // (id, shiftKey) => void
  onMove:         PropTypes.func.isRequired,  // (id, newScreenX, newScreenY) => void
  onResize:       PropTypes.func.isRequired,  // (id, newSX, newSY, newSW, newSH) => void
};

FieldBox.defaultProps = {
  hasDataMapping: false,
};
