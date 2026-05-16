/**
 * Mapping JSON serialization for the "Download mapping" action.
 *
 * Produces text aligned with backend FieldBinding: expression vs provider are mutually
 * exclusive; optional keys omitted when empty; transforms array formatted one entry per line.
 */

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function deepEqual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => keysB.includes(k) && deepEqual(a[k], b[k]));
}

/**
 * Parse registry placeholder text into a plain object, or null if not a JSON object.
 * @param {string} placeholderText
 * @returns {object|null}
 */
function canonicalArgsFromPlaceholder(placeholderText) {
  const t = (placeholderText || '').trim();
  if (!t) return null;
  try {
    const parsed = JSON.parse(t);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * True when committed args are exactly the editor hint for this provider (omit from file).
 * @param {object} providerArgs
 * @param {string} placeholderText
 * @returns {boolean}
 */
function providerArgsMatchesRegistryPlaceholder(providerArgs, placeholderText) {
  const canonical = canonicalArgsFromPlaceholder(placeholderText);
  if (canonical == null) return false;
  return deepEqual(providerArgs, canonical);
}

/**
 * Build the map used when serializing: provider name → args_placeholder from GET data-registry.
 * @param {{ providers?: Array<{name?: string, args_placeholder?: string}|string> } | null} registry
 * @returns {Record<string, string>}
 */
export function buildProviderArgsPlaceholdersByName(registry) {
  const out = {};
  for (const raw of registry?.providers ?? []) {
    if (typeof raw === 'string') {
      if (raw) out[raw] = '';
    } else if (raw && typeof raw.name === 'string' && raw.name) {
      out[raw.name] = raw.args_placeholder ?? '';
    }
  }
  return out;
}

/**
 * Build a JSON-serializable binding where `expression` and `provider` are mutually
 * exclusive (aligned with backend FieldBinding). UI-only keys such as `source_kind`
 * are never written. Omits `provider` / `provider_args` for dot-path bindings and
 * omits `expression` for provider bindings. Omits `fallback`
 * when it is empty or whitespace (backend default is ""). Omits `transforms` when
 * empty (backend default is []).
 *
 * When `options.providerArgsPlaceholdersByName` is set, `provider_args` that match
 * the registry hint for that provider (same JSON object) are omitted so hints are
 * not persisted unless the author changes them.
 *
 * Expression-only bindings with an empty or whitespace `expression` are omitted
 * entirely (not written to the mapping file).
 *
 * @param {object} binding
 * @param {{ providerArgsPlaceholdersByName?: Record<string, string> }} [options]
 * @returns {object|null}
 */
export function serializeBindingForDownload(binding, options = {}) {
  if (!binding || typeof binding !== 'object') return binding;
  const transforms = binding.transforms ?? [];
  const fallbackRaw = binding.fallback ?? '';
  const hasFallback = typeof fallbackRaw === 'string' && fallbackRaw.trim() !== '';
  const prov = binding.provider;
  const hasProvider = typeof prov === 'string' && prov.trim() !== '';
  const placeholders = options.providerArgsPlaceholdersByName || {};

  if (hasProvider) {
    const name = prov.trim();
    const out = { provider: name };
    if (transforms.length > 0) {
      out.transforms = transforms;
    }
    let args = binding.provider_args;
    const ph = placeholders[name] ?? '';
    if (
      args != null
      && providerArgsMatchesRegistryPlaceholder(args, ph)
    ) {
      args = undefined;
    }
    if (args != null) {
      out.provider_args = args;
    }
    if (hasFallback) {
      out.fallback = fallbackRaw;
    }
    return out;
  }

  const exprRaw = binding.expression ?? '';
  if (typeof exprRaw !== 'string' || exprRaw.trim() === '') {
    return null;
  }

  const out = {
    expression: exprRaw.trim(),
  };
  if (transforms.length > 0) {
    out.transforms = transforms;
  }
  if (hasFallback) {
    out.fallback = fallbackRaw;
  }
  return out;
}

/**
 * True when the binding would be written to a mapping file (non-empty expression or provider,
 * with the same rules as {@link serializeBindingForDownload}).
 *
 * @param {object|null|undefined} binding
 * @returns {boolean}
 */
export function isBindingConfigured(binding) {
  return serializeBindingForDownload(binding) != null;
}

/**
 * Editor-only shape: infer `source_kind` from a loaded mapping entry so the
 * Source type control and expression/provider inputs reflect persisted JSON.
 *
 * @param {object|null|undefined} binding
 * @returns {object|null}
 */
export function normalizeBindingForEditor(binding) {
  if (!binding || typeof binding !== 'object') return binding;
  const b = { ...binding };
  const prov = typeof b.provider === 'string' && b.provider.trim() !== '';
  const expr = typeof b.expression === 'string' && b.expression.trim() !== '';
  if (prov) {
    b.source_kind = 'provider';
  } else if (expr) {
    b.source_kind = 'expression';
  }
  return b;
}

/**
 * @param {Record<string, object>|null|undefined} fields
 * @returns {Record<string, object>}
 */
export function normalizeMappingsForEditor(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return {};
  return Object.fromEntries(
    Object.entries(fields).map(([name, binding]) => [
      name,
      normalizeBindingForEditor(binding),
    ]),
  );
}

/**
 * JSON-like string for transform steps: spaces after `{`, before `}`, after `,` and `:`.
 * Supports plain objects, arrays, and JSON primitives (for nested args).
 *
 * @param {unknown} value
 * @returns {string}
 */
function stringifyJsonSpaced(value) {
  if (value === undefined) return 'null';
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean' || t === 'number') return JSON.stringify(value);
  if (t === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[ ]';
    const inner = value.map(stringifyJsonSpaced).join(', ');
    return `[ ${inner} ]`;
  }
  if (value && t === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    if (keys.length === 0) return '{ }';
    const inner = keys
      .map((k) => `${JSON.stringify(k)}: ${stringifyJsonSpaced(value[k])}`)
      .join(', ');
    return `{ ${inner} }`;
  }
  return JSON.stringify(value);
}

/**
 * Pretty-print a serialized field binding: same structure as JSON.stringify(..., 2),
 * but each element of `transforms` is on its own single line (compact object JSON).
 *
 * @param {object} b
 * @returns {string}
 */
function stringifySerializedBindingForDownload(b) {
  if (!b || typeof b !== 'object') return JSON.stringify(b);
  const keys = Object.keys(b).filter((k) => {
    if (k !== 'transforms') return true;
    const t = b.transforms;
    return Array.isArray(t) && t.length > 0;
  });
  const lines = [];
  for (const key of keys) {
    if (key === 'transforms') {
      const transforms = b.transforms;
      const tfLines = transforms
        .map((t) => `        ${stringifyJsonSpaced(t)}`)
        .join(', \n');
      lines.push(`      "transforms": [\n${tfLines}\n      ]`);
    } else {
      lines.push(`      "${key}": ${JSON.stringify(b[key])}`);
    }
  }
  return `{\n${lines.join(',\n')}\n    }`;
}

/**
 * Full mapping file JSON with 2-space indent; transforms arrays use one entry per line.
 *
 * @param {{ version: number, fields: Record<string, object> }} payload
 * @returns {string}
 */
/**
 * @param {{ version: number, fields: Record<string, object> }} payload
 * @param {{ providerArgsPlaceholdersByName?: Record<string, string> }} [options]
 */
export function stringifyMappingDownloadPayload(payload, options = {}) {
  const { version, fields } = payload;
  const fieldBlocks = Object.entries(fields)
    .map(([name, binding]) => {
      const serialized = serializeBindingForDownload(binding, options);
      if (serialized == null) return null;
      const body = stringifySerializedBindingForDownload(serialized);
      return `    ${JSON.stringify(name)}: ${body}`;
    })
    .filter(Boolean);
  return `{\n  "version": ${version},\n  "fields": {\n${fieldBlocks.join(',\n')}\n  }\n}\n`;
}
