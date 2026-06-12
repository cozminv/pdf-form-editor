# PDF Form Editor

In-browser visual editor for PDF **AcroForm** fields. Upload a PDF, add or edit text fields, checkboxes, dropdowns, radio groups, and signatures, then download an updated PDF — entirely in the browser using [pdf.js](https://mozilla.github.io/pdf.js/) and [@cantoo/pdf-lib](https://www.npmjs.com/package/@cantoo/pdf-lib).

**Live demo:** [https://cozminv.github.io/pdf-form-editor/](https://cozminv.github.io/pdf-form-editor/)

---

## Features

- Visual placement: drag, resize, multi-select on PDF pages
- Field types: text (including comb), checkbox, dropdown, radio, signature
- Import existing AcroForm widgets from uploaded PDFs
- Export PDF with embedded fields; optional mapping JSON download when enabled at build time
- Keyboard shortcuts (nudge, resize, delete) — see the in-app help panel
- Dark mode follows OS `prefers-color-scheme`

PDF analysis and generation run **client-side**; no backend is required.

---

## Quick start

**Requirements:** Node.js 20+, npm

```bash
git clone https://github.com/cozminv/pdf-form-editor.git
cd pdf-form-editor
npm install --legacy-peer-deps
npm start
```

Dev server: [http://localhost:3001](http://localhost:3001)

Optional HTTPS for local iframe testing: place `cert.pem` and `key.pem` in `ssl/` (not committed).

---

## Scripts

| Command | Description |
|---------|-------------|
| `npm start` | Vite dev server (port 3001) |
| `npm run build` | Production build → `dist/` |
| `npm run preview` | Preview production build |
| `npm test` | Vitest unit tests |

---

## Configuration

Copy `.env.example` to `.env.local` to override build-time flags.

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_ENABLE_FIELD_MAPPING` | `false` | Enables the Data Mapping panel (expression/provider bindings). Set to `true` only when embedding in an app that supplies a registry. |

```bash
# Example: build with mapping UI enabled
VITE_ENABLE_FIELD_MAPPING=true npm run build
```

---

## GitHub Pages

Pushes to `main` deploy via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml).

The workflow builds with `GITHUB_PAGES=true` (asset base `/pdf-form-editor/`) and `VITE_ENABLE_FIELD_MAPPING=false`.

**Local Pages preview:**

```bash
# bash
GITHUB_PAGES=true npm run build
npx vite preview --base /pdf-form-editor/
```

```powershell
# PowerShell
$env:GITHUB_PAGES='true'; npm run build
npx vite preview --base /pdf-form-editor/
```

Enable **Settings → Pages → GitHub Actions** on the repository if this is a new fork.

---

## Docker (optional)

```bash
docker build -f Dockerfile.production -t pdf-form-editor .
docker run -p 8080:8080 pdf-form-editor
```

Serves static files on port 8080 (`GET /health` for health checks).

---

## Embedding

This package exports a React entry for host apps:

```jsx
import PdfFormEditor from 'pdf-form-editor';

<PdfFormEditor hostIntegration={{ registry, pdfBytes, mapping, ... }} />
```

Peer dependencies: `react`, `react-dom` (^18.2).

For cross-origin iframe use, the editor supports `postMessage` (`channel: 'pdf-form-editor'`). See `src/pages/PdfFormEditor/PdfFormEditorPage.jsx`.

---

## Tests

```bash
npm test
```

---

## License

Private repository — all rights reserved unless a `LICENSE` file is added later.
