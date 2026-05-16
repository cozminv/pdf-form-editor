import { describe, it, expect } from 'vitest';
import {
  isBindingConfigured,
  normalizeBindingForEditor,
  normalizeMappingsForEditor,
} from '../mappingDownloadSerialization.js';

describe('normalizeBindingForEditor', () => {
  it('sets source_kind from provider', () => {
    const b = normalizeBindingForEditor({ provider: 'admission.patient_full_name' });
    expect(b.source_kind).toBe('provider');
  });

  it('sets source_kind from expression', () => {
    const b = normalizeBindingForEditor({ expression: 'patient.last_name' });
    expect(b.source_kind).toBe('expression');
  });
});

describe('normalizeMappingsForEditor', () => {
  it('normalizes every field entry', () => {
    const out = normalizeMappingsForEditor({
      a: { expression: 'x' },
      b: { provider: 'y' },
    });
    expect(out.a.source_kind).toBe('expression');
    expect(out.b.source_kind).toBe('provider');
  });
});

describe('isBindingConfigured', () => {
  it('is true for expression and provider bindings', () => {
    expect(isBindingConfigured({ expression: 'patient.cnp' })).toBe(true);
    expect(isBindingConfigured({ provider: 'admission.patient_full_name' })).toBe(true);
    expect(isBindingConfigured({ expression: '  ' })).toBe(false);
  });
});
