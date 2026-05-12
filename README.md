# PDF Form Editor

In-browser PDF AcroForm field editor (pdf-lib + pdf.js). Used inside the main Medarobs app at `/pdf-form-editor` via a Vite path alias, and can also be built as a **standalone static site**.

## Host app (Medarobs monorepo)

The main app imports `frontend/src/vendor/pdf-form-editor/embeddedEntry.jsx`. That path is a
**symlink or junction** to this package’s `src/` directory, created by
`frontend/scripts/ensure-pdf-form-editor-vendor.mjs` (runs on `npm install` / `predev` / `prebuild`).
Clone the repo with `pdf-form-editor/` next to `frontend/` so `../pdf-form-editor/src` exists.

## Package layout (future npm)

- **`package.json`** uses the unscoped name **`pdf-form-editor`**, pre-1.0 semver (e.g. `0.1.0-beta.x`), and `"exports": { ".": "./src/embeddedEntry.jsx" }` for a future published package independent of any host app.
- **Peer dependencies**: `react`, `react-dom` (provided by the host app). For **`npm start`** / **`npm test`** here, `devDependencies` include React.

## Standalone development

```bash
npm install --legacy-peer-deps
npm start
```

Serves Vite on port **3001** (with HTTPS when repo `ssl/` certs exist).

## Self-deploy (static hosting)

```bash
npm install --legacy-peer-deps
npm run build
```

Serve the **`dist/`** directory from any static host (configure SPA fallback to `index.html`). For field mapping UI, build with:

```bash
VITE_ENABLE_FIELD_MAPPING=true npm run build
```

## Tests

```bash
npm test
```

## Docker

The editor is **not** a separate production container in the main stack. The host frontend image copies this folder and bundles it via `../pdf-form-editor` in the Vite config.
