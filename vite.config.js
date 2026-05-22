import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load the shared SSL certificate when available so the dev server can serve
// HTTPS. This is required for the editor to be embeddable as an iframe from
// the main app, which also runs on HTTPS (browsers block mixed-content iframes).
// Optional repo-local ssl/ for HTTPS dev (iframe embedding from an HTTPS parent).
function loadHttps() {
  const certPath = path.resolve(__dirname, 'ssl', 'cert.pem');
  const keyPath = path.resolve(__dirname, 'ssl', 'key.pem');
  if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    return { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) };
  }
  return false;
}

const isContainer = fs.existsSync('/.dockerenv') || process.env.CONTAINER === 'true';

// Project Pages: https://<user>.github.io/pdf-form-editor/
const isGitHubPages = process.env.GITHUB_PAGES === 'true';

export default defineConfig({
  base: isGitHubPages ? '/pdf-form-editor/' : '/',
  plugins: [react()],
  server: {
    port: 3001,
    host: '0.0.0.0',
    https: loadHttps(),
    watch: isContainer ? { usePolling: true, interval: 2000 } : undefined,
  },
});
