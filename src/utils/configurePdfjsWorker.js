/**
 * pdfjs worker URL.
 * Call once per app load; optional override for hosts with custom worker hosting.
 */
import * as pdfjsLib from 'pdfjs-dist';

let configured = false;

export function configurePdfjsWorker(overrideSrc) {
  if (configured) return;
  configured = true;
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    overrideSrc ||
    `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
}
