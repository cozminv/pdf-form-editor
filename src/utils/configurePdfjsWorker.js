/**
 * pdfjs worker URL: bundled via Vite ?url (same-origin, CSP-friendly).
 * Call once per app load; optional override for hosts with custom worker hosting.
 */
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let configured = false;

export function configurePdfjsWorker(overrideSrc) {
  if (configured) return;
  configured = true;
  pdfjsLib.GlobalWorkerOptions.workerSrc = overrideSrc || pdfWorkerUrl;
}
