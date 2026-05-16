/**
 * FieldMappingSection
 *
 * Renders the data-binding configuration for a single PDF form field.
 * Displayed inside FieldPropertiesPanel when mapping is enabled.
 *
 * Source modes:
 *   expression — dot-path from the registry (e.g. "patient.last_name"), or free-text when
 *                no registry has been provided.
 *   provider   — named computed provider (e.g. "admission.patient_full_name"), or free-text
 *                when no registry has been provided.
 *
 * Both modes support an optional ordered transform chain and a static fallback string.
 *
 * Props
 * -----
 * fieldName      {string}         Name of the AcroForm field being configured.
 * binding        {object}         Current binding for this field:
 *                                   { expression, provider, provider_args, transforms, fallback,
 *                                     source_kind? } — source_kind is editor-only (not in mapping JSON)
 * onBindingChange (binding) => void
 * registry       {{ expressions: [...], providers: [{ name, args_placeholder }] } | null}
 * isDark         {boolean}
 */

import React, { useEffect, useState } from 'react';
import PropTypes from 'prop-types';

// ---------------------------------------------------------------------------
// Transform catalogue — sourced from the backend `/data-registry/{form_type}`
// endpoint via the `registry` prop. The fallback below is used only when the
// registry hasn't loaded yet (offline mode); it mirrors the legacy hardcoded
// list so the editor degrades gracefully but never silently hides a backend
// transform.  See ``_TRANSFORM_CATALOGUE`` in
// backend/app/api/v1/endpoints/pdf_form_templates.py for the source of truth.
// ---------------------------------------------------------------------------

const FALLBACK_TRANSFORMS = [
  { name: 'uppercase',        label: 'Uppercase',              arg_kind: 'none'   },
  { name: 'date_dmy',         label: 'Date DD.MM.YYYY',        arg_kind: 'none'   },
  { name: 'date_part',        label: 'Date part',              arg_kind: 'select', arg_choices: ['day', 'month', 'year'] },
  { name: 'time_hms',         label: 'Time HH:MM:SS',          arg_kind: 'none'   },
  { name: 'time_part',        label: 'Time part',              arg_kind: 'select', arg_choices: ['hour', 'minute', 'second'] },
  { name: 'char_at',          label: 'Char at index',          arg_kind: 'int'    },
  { name: 'char_at_or_empty', label: 'Char at index (soft)',   arg_kind: 'int'    },
  { name: 'substring',        label: 'Substring start:end',    arg_kind: 'string', arg_placeholder: '0:4' },
  { name: 'digits_only',      label: 'Digits only',            arg_kind: 'none'   },
  { name: 'pad_left',         label: 'Pad left',               arg_kind: 'string', arg_placeholder: '13:0' },
  { name: 'pad_right',        label: 'Pad right',              arg_kind: 'string', arg_placeholder: '5:.' },
  { name: 'equals',           label: 'Equals(value)',          arg_kind: 'string', arg_placeholder: '1' },
  { name: 'one_of',           label: 'One of (a,b,c)',         arg_kind: 'string', arg_placeholder: '1,2,3' },
  { name: 'yesno',             label: 'Yes / No',              arg_kind: 'none'   },
  { name: 'join_comma',        label: 'Join with comma',       arg_kind: 'none'   },
];

function resolveTransforms(registry) {
  const fromRegistry = Array.isArray(registry?.transforms) ? registry.transforms : null;
  if (!fromRegistry || fromRegistry.length === 0) return FALLBACK_TRANSFORMS;
  return fromRegistry;
}

function transformByName(list) {
  return Object.fromEntries(list.map((t) => [t.name, t]));
}

const EMPTY_BINDING = {
  expression: '',
  provider: '',
  provider_args: null,
  transforms: [],
  fallback: '',
};

/**
 * UI-only mode: inferred from non-empty provider/expression, else `source_kind`,
 * else expression. (Empty `provider` is falsy — we cannot infer "provider mode"
 * without this, or the Source type <select> snaps back to Expression.)
 */
function getSourceKind(binding) {
  const c = binding || {};
  const prov = typeof c.provider === 'string' && c.provider.trim() !== '';
  const expr = typeof c.expression === 'string' && c.expression.trim() !== '';
  if (prov) return 'provider';
  if (expr) return 'expression';
  if (c.source_kind === 'provider' || c.source_kind === 'expression') {
    return c.source_kind;
  }
  return 'expression';
}

/** Text for editor: empty when null or {} so downloaded JSON omits args unless needed. */
function providerArgsToDraftText(providerArgs) {
  if (providerArgs == null) return '';
  if (
    typeof providerArgs === 'object'
    && !Array.isArray(providerArgs)
    && Object.keys(providerArgs).length === 0
  ) {
    return '';
  }
  try {
    return JSON.stringify(providerArgs, null, 2);
  } catch {
    return '';
  }
}

/**
 * @returns {{ ok: true, value: object | null } | { ok: false, error: string }}
 */
function parseProviderArgsDraft(text) {
  const t = text.trim();
  if (t === '') return { ok: true, value: null };
  let parsed;
  try {
    parsed = JSON.parse(t);
  } catch {
    return { ok: false, error: 'Invalid JSON' };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Must be a JSON object, e.g. {"index": 0}' };
  }
  return { ok: true, value: Object.keys(parsed).length === 0 ? null : parsed };
}

function normalizeProviderEntry(raw) {
  if (typeof raw === 'string') return { name: raw, args_placeholder: '' };
  return {
    name: raw?.name ?? '',
    args_placeholder: typeof raw?.args_placeholder === 'string' ? raw.args_placeholder : '',
  };
}

/** Registry-driven hint for the args textarea (not a stored value until blur-commit). */
function providerArgsPlaceholderFor(registry, providerName) {
  const n = (providerName || '').trim();
  if (!n || !registry?.providers?.length) return '';
  for (const raw of registry.providers) {
    const p = normalizeProviderEntry(raw);
    if (p.name === n) return p.args_placeholder || '';
  }
  return '';
}

// ---------------------------------------------------------------------------
// Inline style helpers — must match the editor's existing inline-style theme
// ---------------------------------------------------------------------------

function fieldStyle(isDark) {
  return {
    width: '100%',
    padding: '3px 7px',
    borderRadius: 4,
    border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
    background: isDark ? '#1f2937' : '#fff',
    color: isDark ? '#e2e8f0' : '#1e293b',
    fontSize: 11,
    boxSizing: 'border-box',
  };
}

function labelStyle(isDark) {
  return {
    fontSize: 10,
    color: isDark ? '#94a3b8' : '#64748b',
    fontWeight: 500,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 2,
    display: 'block',
  };
}

function rowStyle() {
  return { display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 8 };
}

// ---------------------------------------------------------------------------
// TransformStepRow — one step in the transform chain
// ---------------------------------------------------------------------------

function TransformStepRow({ step, idx, isDark, transforms, transformByNameMap, onChange, onRemove }) {
  const def = transformByNameMap[step.name] || null;
  const argKind = def?.arg_kind ?? 'none';

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
      <span style={{ fontSize: 10, color: isDark ? '#64748b' : '#94a3b8', minWidth: 14, textAlign: 'right' }}>
        {idx + 1}.
      </span>

      <select
        value={step.name}
        onChange={(e) => onChange({ ...step, name: e.target.value, arg: undefined })}
        style={{ ...fieldStyle(isDark), flex: 1 }}
        title={def?.description || undefined}
      >
        <option value="">— select —</option>
        {transforms.map((t) => (
          <option key={t.name} value={t.name} title={t.description || undefined}>{t.label}</option>
        ))}
      </select>

      {argKind === 'select' && Array.isArray(def?.arg_choices) && (
        <select
          value={step.arg ?? ''}
          onChange={(e) => onChange({ ...step, arg: e.target.value })}
          style={{ ...fieldStyle(isDark), width: 80 }}
        >
          <option value="">—</option>
          {def.arg_choices.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      )}

      {argKind === 'int' && (
        <input
          type="number"
          min={0}
          value={step.arg ?? ''}
          onChange={(e) => onChange({ ...step, arg: parseInt(e.target.value, 10) })}
          placeholder={def?.arg_placeholder || 'idx'}
          style={{ ...fieldStyle(isDark), width: 52 }}
        />
      )}

      {argKind === 'string' && (
        <input
          type="text"
          value={step.arg ?? ''}
          onChange={(e) => onChange({ ...step, arg: e.target.value })}
          placeholder={def?.arg_placeholder || ''}
          style={{ ...fieldStyle(isDark), width: 70 }}
        />
      )}

      <button
        onClick={onRemove}
        title="Remove step"
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: isDark ? '#64748b' : '#94a3b8',
          fontSize: 14,
          lineHeight: 1,
          padding: '0 2px',
          flexShrink: 0,
        }}
      >
        ×
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// FieldMappingSection
// ---------------------------------------------------------------------------

function textareaStyle(isDark) {
  return {
    ...fieldStyle(isDark),
    minHeight: 72,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    fontSize: 10,
    lineHeight: 1.35,
    resize: 'vertical',
  };
}

export default function FieldMappingSection({
  fieldName,
  binding = null,
  onBindingChange,
  registry = null,
  isDark,
}) {
  const current = binding || EMPTY_BINDING;
  const sourceType = getSourceKind(current);

  const [providerArgsDraft, setProviderArgsDraft] = useState(() =>
    providerArgsToDraftText(current.provider_args),
  );
  const [providerArgsError, setProviderArgsError] = useState('');

  const providerArgsSyncKey = JSON.stringify(current.provider_args ?? null);
  useEffect(() => {
    setProviderArgsDraft(providerArgsToDraftText(current.provider_args));
    setProviderArgsError('');
  }, [fieldName, providerArgsSyncKey]);

  function set(patch) {
    onBindingChange({ ...current, ...patch });
  }

  function commitProviderArgsFromDraft() {
    const result = parseProviderArgsDraft(providerArgsDraft);
    if (!result.ok) {
      setProviderArgsError(result.error);
      return;
    }
    setProviderArgsError('');
    set({ provider_args: result.value });
  }

  function handleSourceTypeChange(e) {
    if (e.target.value === 'provider') {
      set({
        expression: '',
        provider: current.provider || '',
        provider_args: null,
        source_kind: 'provider',
      });
    } else {
      set({
        provider: '',
        provider_args: null,
        expression: current.expression || '',
        source_kind: 'expression',
      });
    }
  }

  function handleAddTransform() {
    set({ transforms: [...(current.transforms || []), { name: 'uppercase' }] });
  }

  function handleTransformChange(idx, updated) {
    const steps = [...(current.transforms || [])];
    steps[idx] = updated;
    set({ transforms: steps });
  }

  function handleTransformRemove(idx) {
    const steps = (current.transforms || []).filter((_, i) => i !== idx);
    set({ transforms: steps });
  }

  // Backend-driven transform catalogue (with fallback for offline / first-render)
  const transforms = resolveTransforms(registry);
  const transformByNameMap = transformByName(transforms);

  const sectionBorder = `1px solid ${isDark ? '#1e3a5f' : '#bfdbfe'}`;
  const sectionBg = isDark ? '#0f1e35' : '#eff6ff';
  const argsPlaceholder = providerArgsPlaceholderFor(registry, current.provider);

  return (
    <div
      style={{
        marginTop: 10,
        padding: '10px 10px 8px',
        border: sectionBorder,
        borderRadius: 6,
        background: sectionBg,
      }}
    >
      {/* Section heading */}
      <div style={{ fontSize: 10, fontWeight: 700, color: isDark ? '#93c5fd' : '#2563eb', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
        Field Mapping — {fieldName}
      </div>

      {/* Source type selector */}
      <div style={rowStyle()}>
        <label style={labelStyle(isDark)}>Source type</label>
        <select
          value={sourceType}
          onChange={handleSourceTypeChange}
          style={fieldStyle(isDark)}
        >
          <option value="expression">Expression (dot-path)</option>
          <option value="provider">Provider (computed)</option>
        </select>
      </div>

      {/* Expression input */}
      {sourceType === 'expression' && (
        <div style={rowStyle()}>
          <label style={labelStyle(isDark)}>Expression</label>
          {registry?.expressions?.length > 0 ? (
            <select
              value={current.expression || ''}
              onChange={(e) =>
                set({ expression: e.target.value, source_kind: 'expression' })
              }
              style={fieldStyle(isDark)}
            >
              <option value="">— select field —</option>
              {current.expression
                && !registry.expressions.some((ex) => ex.path === current.expression) && (
                <option value={current.expression}>
                  {current.expression} (from mapping)
                </option>
              )}
              {registry.expressions.map((ex) => (
                <option key={ex.path} value={ex.path}>
                  {ex.label} ({ex.path})
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={current.expression || ''}
              onChange={(e) =>
                set({ expression: e.target.value, source_kind: 'expression' })
              }
              placeholder="e.g. patient.last_name"
              style={fieldStyle(isDark)}
            />
          )}
        </div>
      )}

      {/* Provider input */}
      {sourceType === 'provider' && (
        <div style={rowStyle()}>
          <label style={labelStyle(isDark)}>Provider</label>
          {registry?.providers?.length > 0 ? (
            <select
              value={current.provider || ''}
              onChange={(e) =>
                set({ provider: e.target.value, source_kind: 'provider' })
              }
              style={fieldStyle(isDark)}
            >
              <option value="">— select provider —</option>
              {current.provider
                && !registry.providers.some((raw) => {
                  const p = normalizeProviderEntry(raw);
                  return p.name === current.provider;
                }) && (
                <option value={current.provider}>
                  {current.provider} (from mapping)
                </option>
              )}
              {registry.providers.map((raw) => {
                const p = normalizeProviderEntry(raw);
                return (
                  <option key={p.name} value={p.name}>{p.name}</option>
                );
              })}
            </select>
          ) : (
            <input
              type="text"
              value={current.provider || ''}
              onChange={(e) =>
                set({ provider: e.target.value, source_kind: 'provider' })
              }
              placeholder="e.g. admission.patient_full_name"
              style={fieldStyle(isDark)}
            />
          )}
        </div>
      )}

      {/* Provider arguments (backend: optional dict passed to the provider) */}
      {sourceType === 'provider' && (
        <div style={rowStyle()}>
          <label style={labelStyle(isDark)}>Provider arguments (JSON object)</label>
          <textarea
            value={providerArgsDraft}
            onChange={(e) => {
              setProviderArgsDraft(e.target.value);
              setProviderArgsError('');
            }}
            onBlur={commitProviderArgsFromDraft}
            placeholder={argsPlaceholder || undefined}
            title={argsPlaceholder || undefined}
            spellCheck={false}
            style={{
              ...textareaStyle(isDark),
              borderColor: providerArgsError
                ? (isDark ? '#f87171' : '#dc2626')
                : undefined,
            }}
            aria-invalid={Boolean(providerArgsError)}
          />
          {providerArgsError ? (
            <span
              style={{
                fontSize: 10,
                color: isDark ? '#fca5a5' : '#b91c1c',
              }}
            >
              {providerArgsError}
            </span>
          ) : (
            <span style={{ fontSize: 9, color: isDark ? '#64748b' : '#94a3b8' }}>
              {argsPlaceholder
                ? 'Blur to apply. The hint is not written to the mapping file unless you change it.'
                : 'Optional JSON object. Blur to apply.'}
            </span>
          )}
        </div>
      )}

      {/* Fallback */}
      <div style={rowStyle()}>
        <label style={labelStyle(isDark)}>Fallback (if empty)</label>
        <input
          type="text"
          value={current.fallback || ''}
          onChange={(e) => set({ fallback: e.target.value })}
          placeholder="(leave blank to keep field empty)"
          style={fieldStyle(isDark)}
        />
      </div>

      {/* Transform chain */}
      {(current.transforms || []).length > 0 && (
        <div
          style={{
            borderLeft: `2px solid ${isDark ? '#1e40af' : '#93c5fd'}`,
            paddingLeft: 8,
            marginBottom: 6,
          }}
        >
          {current.transforms.map((step, idx) => (
            <TransformStepRow
              key={idx}
              step={step}
              idx={idx}
              isDark={isDark}
              transforms={transforms}
              transformByNameMap={transformByNameMap}
              onChange={(s) => handleTransformChange(idx, s)}
              onRemove={() => handleTransformRemove(idx)}
            />
          ))}
        </div>
      )}

      {/* Add transform */}
      <button
        onClick={handleAddTransform}
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: isDark ? '#60a5fa' : '#2563eb',
          fontSize: 11,
          padding: 0,
          textDecoration: 'underline',
        }}
      >
        + Add transform step
      </button>
    </div>
  );
}

FieldMappingSection.propTypes = {
  fieldName:       PropTypes.string.isRequired,
  binding:         PropTypes.object,
  onBindingChange: PropTypes.func.isRequired,
  registry:        PropTypes.shape({
    expressions: PropTypes.arrayOf(PropTypes.shape({
      path:  PropTypes.string.isRequired,
      label: PropTypes.string.isRequired,
      type:  PropTypes.string,
    })),
    providers: PropTypes.arrayOf(
      PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.shape({
          name:             PropTypes.string.isRequired,
          args_placeholder: PropTypes.string,
        }),
      ]),
    ),
  }),
  isDark:          PropTypes.bool.isRequired,
};
