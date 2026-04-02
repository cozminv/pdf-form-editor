import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backendHost = process.env.PDF_EDITOR_BACKEND_HOST || 'pdf-form-editor-backend';
const backendPort = process.env.PDF_EDITOR_BACKEND_PORT || '8001';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3001,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: `http://${backendHost}:${backendPort}`,
        changeOrigin: true,
      },
    },
  },
});
