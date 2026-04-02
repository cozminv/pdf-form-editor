import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const backendHost = process.env.PDF_EDITOR_BACKEND_HOST || 'pdf-form-editor-backend';
const backendPort = process.env.PDF_EDITOR_BACKEND_PORT || '8001';

// Load the shared SSL certificate when available so the dev server can serve
// HTTPS. This is required for the editor to be embeddable as an iframe from
// the main app, which also runs on HTTPS (browsers block mixed-content iframes).
// In Docker, ssl/ is mounted at /ssl which resolves to ../../ssl from here.
let https = false;
const certPath = path.resolve(__dirname, '..', '..', 'ssl', 'cert.pem');
const keyPath  = path.resolve(__dirname, '..', '..', 'ssl', 'key.pem');
if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
  https = { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) };
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3001,
    host: '0.0.0.0',
    https,
    proxy: {
      '/api': {
        target: `http://${backendHost}:${backendPort}`,
        changeOrigin: true,
      },
    },
  },
});
