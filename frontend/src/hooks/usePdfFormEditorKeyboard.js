/**
 * PDF Form Editor — keyboard shortcuts for selected fields (global keydown).
 *
 * - Escape: clear active tool and selection
 * - Delete / Backspace on document body: delete selection
 * - Arrows: nudge (Shift = 10 pt)
 * - Ctrl/Cmd + Arrows: expand (Shift = 10 pt)
 * - Ctrl/Cmd + Alt + Arrows: shrink toward the arrow (Shift = 10 pt)
 */

import { useEffect } from 'react';

const MIN_FIELD_DIM = 4;

/**
 * Nudge selected field(s) in PDF space (points). dx → right, dy → up (PDF y-axis).
 */
export function nudgeSelectedFields(fields, selectedIds, dx, dy) {
  if (dx === 0 && dy === 0) return fields;
  return fields.map((f) => {
    if (!selectedIds.has(f.id)) return f;
    if (f.widget_type === 'radio' && Array.isArray(f.x) && Array.isArray(f.y)) {
      return {
        ...f,
        x: f.x.map((vx) => vx + dx),
        y: f.y.map((vy) => vy + dy),
      };
    }
    return { ...f, x: f.x + dx, y: f.y + dy };
  });
}

/**
 * Expand selected field(s): rectangular widgets grow toward the arrow;
 * checkbox/radio adjust size (Ctrl+Right/Up increase, Left/Down decrease).
 */
export function expandSelectedFields(fields, selectedIds, key, step) {
  return fields.map((f) => {
    if (!selectedIds.has(f.id)) return f;
    if (f.widget_type === 'checkbox' || f.widget_type === 'radio') {
      const size = f.size ?? 14;
      const delta = key === 'ArrowRight' || key === 'ArrowUp' ? step : -step;
      return { ...f, size: Math.max(MIN_FIELD_DIM, size + delta) };
    }
    const w = f.width ?? 14;
    const h = f.height ?? 14;
    const { x, y } = f;
    switch (key) {
      case 'ArrowRight':
        return { ...f, width: w + step };
      case 'ArrowLeft':
        return { ...f, x: x - step, width: w + step };
      case 'ArrowUp':
        return { ...f, height: h + step };
      case 'ArrowDown':
        return { ...f, y: y - step, height: h + step };
      default:
        return f;
    }
  });
}

/**
 * Shrink selected field(s): inverse of expand — rectangular widgets lose size from the edge
 * in the arrow direction; checkbox/radio adjust size (Ctrl+Alt+Right/Up decrease, Left/Down increase).
 */
export function shrinkSelectedFields(fields, selectedIds, key, step) {
  return fields.map((f) => {
    if (!selectedIds.has(f.id)) return f;
    if (f.widget_type === 'checkbox' || f.widget_type === 'radio') {
      const size = f.size ?? 14;
      const delta = key === 'ArrowRight' || key === 'ArrowUp' ? -step : step;
      return { ...f, size: Math.max(MIN_FIELD_DIM, size + delta) };
    }
    const w = f.width ?? 14;
    const h = f.height ?? 14;
    const { x, y } = f;
    switch (key) {
      case 'ArrowRight': {
        const newW = Math.max(MIN_FIELD_DIM, w - step);
        return { ...f, width: newW };
      }
      case 'ArrowLeft': {
        const newW = Math.max(MIN_FIELD_DIM, w - step);
        return { ...f, x: x + (w - newW), width: newW };
      }
      case 'ArrowUp': {
        const newH = Math.max(MIN_FIELD_DIM, h - step);
        return { ...f, height: newH };
      }
      case 'ArrowDown': {
        const newH = Math.max(MIN_FIELD_DIM, h - step);
        return { ...f, y: y + (h - newH), height: newH };
      }
      default:
        return f;
    }
  });
}

function isEditableEventTarget(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

/**
 * @param {object} params
 * @param {Set<string>} params.selectedIds
 * @param {function} params.setSelectedIds
 * @param {function} params.setActiveTool
 * @param {function} params.setFields
 * @param {function} params.onDeleteSelected
 * @param {boolean} [params.bgColorSampling] — when true, Escape only exits sampling (does not clear selection)
 * @param {function} [params.setBgColorSampling]
 */
export function usePdfFormEditorKeyboard({
  selectedIds,
  setSelectedIds,
  setActiveTool,
  setFields,
  onDeleteSelected,
  bgColorSampling = false,
  setBgColorSampling,
}) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') {
        if (bgColorSampling && typeof setBgColorSampling === 'function') {
          setBgColorSampling(false);
          e.preventDefault();
          return;
        }
        setActiveTool(null);
        setSelectedIds(new Set());
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace')
        && selectedIds.size > 0
        && e.target.tagName === 'BODY'
      ) {
        onDeleteSelected();
      }

      if (selectedIds.size === 0) return;
      if (isEditableEventTarget(e.target)) return;

      const step = e.shiftKey ? 10 : 1;

      if ((e.ctrlKey || e.metaKey) && e.altKey) {
        switch (e.key) {
          case 'ArrowLeft':
          case 'ArrowRight':
          case 'ArrowUp':
          case 'ArrowDown':
            e.preventDefault();
            setFields((prev) => shrinkSelectedFields(prev, selectedIds, e.key, step));
            return;
          default:
            break;
        }
      }

      if (e.ctrlKey || e.metaKey) {
        switch (e.key) {
          case 'ArrowLeft':
          case 'ArrowRight':
          case 'ArrowUp':
          case 'ArrowDown':
            e.preventDefault();
            setFields((prev) => expandSelectedFields(prev, selectedIds, e.key, step));
            return;
          default:
            break;
        }
      }

      let dx = 0;
      let dy = 0;
      switch (e.key) {
        case 'ArrowLeft': dx = -step; break;
        case 'ArrowRight': dx = step; break;
        case 'ArrowUp': dy = step; break;
        case 'ArrowDown': dy = -step; break;
        default: return;
      }
      e.preventDefault();
      setFields((prev) => nudgeSelectedFields(prev, selectedIds, dx, dy));
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedIds, setSelectedIds, setActiveTool, setFields, onDeleteSelected, bgColorSampling, setBgColorSampling]);
}
