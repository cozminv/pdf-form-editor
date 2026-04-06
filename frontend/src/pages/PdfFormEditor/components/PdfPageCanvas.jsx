/**
 * PdfPageCanvas
 *
 * Renders a single PDF page using pdfjs-dist and places an overlay div of
 * identical dimensions on top for mouse interaction.
 *
 * Coordinate conventions
 * ──────────────────────
 * PDF space  : origin = bottom-left, y increases upward
 * Screen space: origin = top-left,   y increases downward
 *
 * Conversion helpers (exported for the parent):
 *   pdfToScreen(pdfX, pdfY, fieldH, pageH, scale) → { sx, sy, sw, sh }
 *   screenToPdf(sx, sy, sw, sh, pageH, scale)      → { x, y, width, height }
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import PropTypes from 'prop-types';
import * as pdfjsLib from 'pdfjs-dist';
import FieldBox from './FieldBox';
import { isBindingConfigured } from '../utils/mappingDownloadSerialization';

// Configure worker — use CDN so we don't need a custom Vite config
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

// ── Coordinate helpers ───────────────────────────────────────────────────────

export function pdfToScreen(pdfX, pdfY, fieldW, fieldH, pageH, scale) {
  return {
    sx: pdfX * scale,
    sy: (pageH - pdfY - fieldH) * scale,
    sw: fieldW * scale,
    sh: fieldH * scale,
  };
}

export function screenToPdf(sx, sy, sw, sh, pageH, scale) {
  const x = sx / scale;
  const h = sh / scale;
  const y = pageH - sy / scale - h;
  return { x, y, width: sw / scale, height: h };
}

// Default display width in pixels; scale is derived from page width
const CANVAS_DISPLAY_WIDTH = 780;

// ── Component ────────────────────────────────────────────────────────────────

export default function PdfPageCanvas({
  pdfDoc,
  pageData,
  fields,
  selectedIds,
  activeTool,
  isDark,
  onFieldPlace,
  onFieldMove,
  onFieldResize,
  onFieldSelect,
  mappings,
}) {
  const canvasRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [canvasH, setCanvasH] = useState(0);
  const drawingRef = useRef(null); // tracks in-progress draw gesture

  const pageH = pageData.height_pt;
  const pageW = pageData.width_pt;

  // ── Render PDF page ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;

    (async () => {
      const page = await pdfDoc.getPage(pageData.page_number);
      if (cancelled) return;

      const computedScale = CANVAS_DISPLAY_WIDTH / pageW;
      const viewport = page.getViewport({ scale: computedScale });

      const canvas = canvasRef.current;
      canvas.width = viewport.width;
      canvas.height = viewport.height;

      setScale(computedScale);
      setCanvasH(viewport.height);

      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    })();

    return () => { cancelled = true; };
  }, [pdfDoc, pageData.page_number, pageW]);

  // ── Place new field by drawing a rectangle ─────────────────────────────────
  const handleOverlayMouseDown = useCallback(
    (e) => {
      if (!activeTool || e.button !== 0) return;
      e.preventDefault();

      const rect = e.currentTarget.getBoundingClientRect();
      const startSx = e.clientX - rect.left;
      const startSy = e.clientY - rect.top;
      drawingRef.current = { startSx, startSy };

      // Temporary ghost div
      const ghost = document.createElement('div');
      ghost.style.cssText = `position:absolute;border:2px dashed #3b82f6;background:rgba(59,130,246,0.08);box-sizing:border-box;pointer-events:none;left:${startSx}px;top:${startSy}px;width:0;height:0;z-index:50`;
      e.currentTarget.appendChild(ghost);

      const overlay = e.currentTarget;

      function onMouseMove(mv) {
        const ox = mv.clientX - rect.left;
        const oy = mv.clientY - rect.top;
        const sx = Math.min(startSx, ox);
        const sy = Math.min(startSy, oy);
        const sw = Math.abs(ox - startSx);
        const sh = Math.abs(oy - startSy);
        ghost.style.left = `${sx}px`;
        ghost.style.top  = `${sy}px`;
        ghost.style.width  = `${sw}px`;
        ghost.style.height = `${sh}px`;
      }

      function onMouseUp(mu) {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        overlay.removeChild(ghost);
        drawingRef.current = null;

        const ox = mu.clientX - rect.left;
        const oy = mu.clientY - rect.top;
        const sx = Math.min(startSx, ox);
        const sy = Math.min(startSy, oy);
        const sw = Math.max(Math.abs(ox - startSx), 12);
        const sh = Math.max(Math.abs(oy - startSy), 12);

        const { x, y, width, height } = screenToPdf(sx, sy, sw, sh, pageH, scale);
        onFieldPlace(activeTool, pageData.page_number, x, y, width, height);
      }

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    },
    [activeTool, pageH, scale, pageData.page_number, onFieldPlace],
  );

  // ── Coordinate-convert each field for rendering ────────────────────────────
  const renderedFields = fields.map((f) => {
    const bindingForField = mappings?.[f.name];
    const hasDataMapping = isBindingConfigured(bindingForField);

    // Radio groups: x and y are arrays — render each button separately
    if (f.widget_type === 'radio' && Array.isArray(f.x)) {
      const size = (f.size ?? 14);
      return f.x.map((px, idx) => {
        const py = Array.isArray(f.y) ? f.y[idx] : f.y;
        const { sx, sy, sw, sh } = pdfToScreen(px, py, size, size, pageH, scale);
        return (
          <FieldBox
            key={`${f.id}_r${idx}`}
            field={{ ...f, id: `${f.id}_r${idx}`, _radioIdx: idx }}
            screenX={sx} screenY={sy} screenW={sw} screenH={sh}
            isSelected={selectedIds.has(f.id)}
            hasDataMapping={hasDataMapping}
            onSelect={() => onFieldSelect(f.id, false)}
            onMove={(_, nsx, nsy) => {
              const { x: nx, y: ny } = screenToPdf(nsx, nsy, sw, sh, pageH, scale);
              onFieldMove(f.id, nx, ny, idx);
            }}
            onResize={() => {}}
          />
        );
      });
    }

    const w = f.width  ?? f.size ?? 14;
    const h = f.height ?? f.size ?? 14;
    const { sx, sy, sw, sh } = pdfToScreen(f.x, f.y, w, h, pageH, scale);

    return (
      <FieldBox
        key={f.id}
        field={f}
        screenX={sx} screenY={sy} screenW={sw} screenH={sh}
        isSelected={selectedIds.has(f.id)}
        hasDataMapping={hasDataMapping}
        onSelect={onFieldSelect}
        onMove={(id, nsx, nsy) => {
          const { x: nx, y: ny } = screenToPdf(nsx, nsy, sw, sh, pageH, scale);
          onFieldMove(id, nx, ny);
        }}
        onResize={(id, nsx, nsy, nsw, nsh) => {
          const { x: nx, y: ny, width: nw, height: nh } = screenToPdf(nsx, nsy, nsw, nsh, pageH, scale);
          onFieldResize(id, nx, ny, nw, nh);
        }}
      />
    );
  });

  return (
    <div
      style={{
        position: 'relative',
        display: 'inline-block',
        boxShadow: '0 2px 12px rgba(0,0,0,0.18)',
        marginBottom: 24,
        background: isDark ? '#e2e8f0' : '#fff',
        userSelect: 'none',
      }}
    >
      <canvas ref={canvasRef} style={{ display: 'block' }} />

      {/* Interaction overlay */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          cursor: activeTool ? 'crosshair' : 'default',
        }}
        onMouseDown={handleOverlayMouseDown}
      >
        {renderedFields}
      </div>

      {/* Page number badge */}
      <div
        style={{
          position: 'absolute',
          bottom: 4,
          right: 6,
          fontSize: 10,
          color: isDark ? '#64748b' : '#94a3b8',
          pointerEvents: 'none',
        }}
      >
        Page {pageData.page_number}
      </div>
    </div>
  );
}

PdfPageCanvas.propTypes = {
  pdfDoc:        PropTypes.object,
  pageData:      PropTypes.shape({
    page_number: PropTypes.number.isRequired,
    width_pt:    PropTypes.number.isRequired,
    height_pt:   PropTypes.number.isRequired,
  }).isRequired,
  fields:        PropTypes.array.isRequired,
  selectedIds:   PropTypes.instanceOf(Set).isRequired,
  activeTool:    PropTypes.string,
  isDark:        PropTypes.bool.isRequired,
  onFieldPlace:  PropTypes.func.isRequired,
  onFieldMove:   PropTypes.func.isRequired,
  onFieldResize: PropTypes.func.isRequired,
  onFieldSelect: PropTypes.func.isRequired,
  mappings:      PropTypes.object,
};

PdfPageCanvas.defaultProps = {
  mappings: {},
};
