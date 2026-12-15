import { describe, expect, it } from 'vitest';
import {
  clampInteger,
  parseBoundedInteger
} from '@carlinacms/sveltekit/server/numeric-input';

describe('bounded numeric input', () => {
  it('accepts only in-range integers for strict admin settings', () => {
    expect(parseBoundedInteger('90', 1, 365)).toBe(90);
    expect(parseBoundedInteger('', 1, 365)).toBeUndefined();
    expect(parseBoundedInteger(null, 1, 365)).toBeUndefined();
    expect(parseBoundedInteger('1.5', 1, 365)).toBeUndefined();
    expect(parseBoundedInteger('not-a-number', 1, 365)).toBeUndefined();
    expect(parseBoundedInteger(366, 1, 365)).toBeUndefined();
  });

  it('clamps display controls and preserves the fallback for malformed values', () => {
    expect(clampInteger(101, 50)).toBe(100);
    expect(clampInteger(-1, 50)).toBe(0);
    expect(clampInteger(48.6, 50)).toBe(49);
    expect(clampInteger('', 37)).toBe(37);
    expect(clampInteger(null, 37)).toBe(37);
    expect(clampInteger(Number.NaN, 37)).toBe(37);
  });
});
