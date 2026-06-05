import { describe, it, expect } from 'vitest';
import {
  isCombTextFieldSpec,
  resolveCombFontSizePt,
  enrichCombFieldSpecFromLayout,
} from '../combFieldPdf.js';

describe('combFieldPdf', () => {
  it('detects comb specs with positive max_length', () => {
    expect(isCombTextFieldSpec({ comb: true, max_length: 4 })).toBe(true);
    expect(isCombTextFieldSpec({ comb: true })).toBe(false);
    expect(isCombTextFieldSpec({ comb: false, max_length: 4 })).toBe(false);
  });

  it('derives font size from field height when spec omits font_size', () => {
    const size = resolveCombFontSizePt({ comb: true, max_length: 4 }, 20);
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThanOrEqual(20);
  });

  it('enrichCombFieldSpecFromLayout does not infer font_size from height', () => {
    const spec = { comb: true, max_length: 13, height: 18 };
    enrichCombFieldSpecFromLayout(spec);
    expect(spec.font_size).toBeUndefined();
  });

  it('does not override an explicit positive font_size', () => {
    const spec = { comb: true, max_length: 4, font_size: 11, height: 20 };
    enrichCombFieldSpecFromLayout(spec);
    expect(spec.font_size).toBe(11);
  });
});
