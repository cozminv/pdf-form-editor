/**
 * Keyboard shortcuts help: draggable over the PDF canvas viewport (absolute + z-index).
 * Rendered in the non-scrolling canvas shell so it stays visible while pages scroll.
 * Collapsed state shows only the info button (also draggable).
 */

import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect,
} from 'react';
import PropTypes from 'prop-types';

const DEFAULT_POS = { left: 16, top: 16 };
const CLICK_MAX_PX = 5;

/**
 * True for macOS / iOS / iPadOS — show ⌘ and ⌥ in help text; otherwise Ctrl and Alt.
 */
function isApplePlatform() {
  if (typeof navigator === 'undefined') return false;
  const p = (navigator.platform || '').toLowerCase();
  if (/(mac|iphone|ipad|ipod)/.test(p)) return true;
  const ua = navigator.userAgent || '';
  return /macintosh|mac os x/i.test(ua);
}

function kbdStyle(isDark) {
  return {
    display: 'inline-block',
    padding: '1px 6px',
    borderRadius: 4,
    fontSize: 11,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
    background: isDark ? '#0f172a' : '#f1f5f9',
    color: isDark ? '#e2e8f0' : '#1e293b',
  };
}

function clientPointInContainer(clientX, clientY, container) {
  const r = container.getBoundingClientRect();
  return {
    x: clientX - r.left + container.scrollLeft,
    y: clientY - r.top + container.scrollTop,
  };
}

function clampPosition(container, width, height, left, top) {
  if (!container || width <= 0 || height <= 0) return { left, top };
  const maxL = Math.max(0, container.clientWidth - width);
  const maxT = Math.max(0, container.clientHeight - height);
  return {
    left: Math.max(0, Math.min(maxL, left)),
    top: Math.max(0, Math.min(maxT, top)),
  };
}

export default function KeyboardShortcutsFloating({
  isDark,
  open,
  onOpenChange,
  containerRef,
}) {
  const muted = isDark ? '#94a3b8' : '#64748b';
  const border = `1px solid ${isDark ? '#475569' : '#cbd5e1'}`;
  const bg = isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.96)';
  const shadow = isDark ? '0 12px 40px rgba(0,0,0,0.45)' : '0 12px 40px rgba(15, 23, 42, 0.12)';

  const apple = isApplePlatform();
  const modKeyLabel = apple ? '⌘' : 'Ctrl';
  const altKeyLabel = apple ? '⌥' : 'Alt';

  const [pos, setPos] = useState(DEFAULT_POS);
  const panelRef = useRef(null);
  const collapsedRef = useRef(null);

  const dragSessionRef = useRef(null);

  const applyDrag = useCallback((clientX, clientY) => {
    const c = containerRef?.current;
    const s = dragSessionRef.current;
    if (!c || !s) return;
    const el = s.element;
    if (!el) return;
    const p = clientPointInContainer(clientX, clientY, c);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const next = clampPosition(
      c,
      w,
      h,
      p.x - s.grabOffsetX,
      p.y - s.grabOffsetY,
    );
    setPos(next);
  }, [containerRef]);

  const endDrag = useCallback(() => {
    dragSessionRef.current = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  useEffect(() => {
    function onMove(e) {
      if (!dragSessionRef.current) return;
      applyDrag(e.clientX, e.clientY);
    }
    function onUp(e) {
      const session = dragSessionRef.current;
      if (!session) return;

      if (session.mode === 'collapsed') {
        const dist = Math.hypot(
          e.clientX - session.startClientX,
          e.clientY - session.startClientY,
        );
        endDrag();
        if (dist < CLICK_MAX_PX) {
          onOpenChange(true);
        }
        return;
      }

      endDrag();
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [applyDrag, endDrag, onOpenChange]);

  // Keep panel inside the canvas when the container is resized
  useEffect(() => {
    const c = containerRef?.current;
    if (!c || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      const el = open ? panelRef.current : collapsedRef.current;
      if (!el || !c) return;
      setPos((prev) => clampPosition(c, el.offsetWidth, el.offsetHeight, prev.left, prev.top));
    });
    ro.observe(c);
    return () => ro.disconnect();
  }, [containerRef, open]);

  useLayoutEffect(() => {
    const c = containerRef?.current;
    const el = open ? panelRef.current : collapsedRef.current;
    if (!c || !el) return;
    setPos((prev) => clampPosition(c, el.offsetWidth, el.offsetHeight, prev.left, prev.top));
  }, [open, containerRef]);

  const floatBase = {
    position: 'absolute',
    left: pos.left,
    top: pos.top,
    zIndex: 80,
  };

  const startCollapsedDrag = (e) => {
    if (e.button !== 0) return;
    const c = containerRef?.current;
    const el = collapsedRef.current;
    if (!c || !el) return;
    const p = clientPointInContainer(e.clientX, e.clientY, c);
    dragSessionRef.current = {
      mode: 'collapsed',
      element: el,
      grabOffsetX: p.x - pos.left,
      grabOffsetY: p.y - pos.top,
      startClientX: e.clientX,
      startClientY: e.clientY,
    };
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';
    e.preventDefault();
    e.stopPropagation();
    applyDrag(e.clientX, e.clientY);
  };

  const startPanelDrag = (e) => {
    if (e.button !== 0) return;
    const c = containerRef?.current;
    const el = panelRef.current;
    if (!c || !el) return;
    const p = clientPointInContainer(e.clientX, e.clientY, c);
    dragSessionRef.current = {
      mode: 'panel',
      element: el,
      grabOffsetX: p.x - pos.left,
      grabOffsetY: p.y - pos.top,
    };
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';
    e.preventDefault();
    e.stopPropagation();
  };

  if (!open) {
    return (
      <button
        ref={collapsedRef}
        type="button"
        title="Keyboard shortcuts — drag to move"
        aria-expanded={false}
        aria-controls="pdf-form-editor-keyboard-help"
        onPointerDown={startCollapsedDrag}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenChange(true);
          }
        }}
        style={{
          ...floatBase,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 32,
          height: 32,
          padding: 0,
          borderRadius: '50%',
          border,
          background: isDark ? '#1f2937' : '#fff',
          color: isDark ? '#e2e8f0' : '#64748b',
          cursor: 'grab',
          boxShadow: shadow,
          touchAction: 'none',
        }}
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ width: 15, height: 15, pointerEvents: 'none' }}>
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="16" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
      </button>
    );
  }

  return (
    <div
      ref={panelRef}
      id="pdf-form-editor-keyboard-help"
      role="dialog"
      aria-label="Keyboard shortcuts"
      aria-modal={false}
      onClick={(e) => e.stopPropagation()}
      style={{
        ...floatBase,
        maxWidth: 380,
        width: 'min(380px, calc(100vw - 80px))',
        padding: '12px 14px 14px',
        borderRadius: 10,
        border,
        background: bg,
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        boxShadow: shadow,
        fontSize: 12,
        lineHeight: 1.55,
        color: isDark ? '#e2e8f0' : '#334155',
        touchAction: 'none',
      }}
    >
      <div
        onPointerDown={startPanelDrag}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          cursor: 'grab',
          margin: '-4px -4px 8px',
          padding: '4px 4px 4px',
          borderRadius: 6,
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em', color: muted, userSelect: 'none' }}>
          Keyboard shortcuts
        </div>
        <button
          type="button"
          aria-label="Close keyboard shortcuts"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onOpenChange(false); }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 26,
            height: 26,
            padding: 0,
            border: 'none',
            borderRadius: 6,
            background: isDark ? '#334155' : '#e2e8f0',
            color: isDark ? '#e2e8f0' : '#475569',
            cursor: 'pointer',
            fontSize: 18,
            lineHeight: 1,
            flexShrink: 0,
          }}
        >
          ×
        </button>
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
        <li>
          <kbd style={kbdStyle(isDark)}>Esc</kbd>
          {' '}
          Clear the active drawing tool and selection.
        </li>
        <li>
          <kbd style={kbdStyle(isDark)}>Delete</kbd>
          {' / '}
          <kbd style={kbdStyle(isDark)}>Backspace</kbd>
          {' '}
          Delete selected field(s) when focus is on the page (not inside an input).
        </li>
        <li>
          <kbd style={kbdStyle(isDark)}>Arrow keys</kbd>
          {' '}
          Move the selected field by 1 pt. Hold <kbd style={kbdStyle(isDark)}>Shift</kbd> for 10 pt.
        </li>
        <li>
          <kbd style={kbdStyle(isDark)}>{modKeyLabel}</kbd>
          {' + '}
          <kbd style={kbdStyle(isDark)}>Arrow</kbd>
          {' '}
          Expand the selected field: grows toward{' '}
          <kbd style={kbdStyle(isDark)}>→</kbd>
          {' / '}
          <kbd style={kbdStyle(isDark)}>←</kbd>
          {' / '}
          <kbd style={kbdStyle(isDark)}>↑</kbd>
          {' / '}
          <kbd style={kbdStyle(isDark)}>↓</kbd>
          . Hold <kbd style={kbdStyle(isDark)}>Shift</kbd> for 10 pt steps.
        </li>
        <li>
          <kbd style={kbdStyle(isDark)}>{modKeyLabel}</kbd>
          {' + '}
          <kbd style={kbdStyle(isDark)}>{altKeyLabel}</kbd>
          {' + '}
          <kbd style={kbdStyle(isDark)}>Arrow</kbd>
          {' '}
          Shrink the selected field from the edge in that direction. Hold{' '}
          <kbd style={kbdStyle(isDark)}>Shift</kbd> for 10 pt steps.
        </li>
        <li>
          Checkbox and radio:{' '}
          <kbd style={kbdStyle(isDark)}>{modKeyLabel}</kbd>
          {' + '}
          <kbd style={kbdStyle(isDark)}>Right</kbd>
          {' or '}
          <kbd style={kbdStyle(isDark)}>Up</kbd>
          {' '}
          increases size;
          {' '}
          <kbd style={kbdStyle(isDark)}>Left</kbd>
          {' or '}
          <kbd style={kbdStyle(isDark)}>Down</kbd>
          {' '}
          decreases (minimum 4 pt). With <kbd style={kbdStyle(isDark)}>{altKeyLabel}</kbd>,{' '}
          <kbd style={kbdStyle(isDark)}>Right</kbd>
          {' / '}
          <kbd style={kbdStyle(isDark)}>Up</kbd>
          {' '}
          shrink and{' '}
          <kbd style={kbdStyle(isDark)}>Left</kbd>
          {' / '}
          <kbd style={kbdStyle(isDark)}>Down</kbd>
          {' '}
          grow.
        </li>
      </ul>
    </div>
  );
}

KeyboardShortcutsFloating.propTypes = {
  isDark:         PropTypes.bool.isRequired,
  open:           PropTypes.bool.isRequired,
  onOpenChange:   PropTypes.func.isRequired,
  containerRef:   PropTypes.shape({ current: PropTypes.any }).isRequired,
};
