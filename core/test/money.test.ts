import { describe, expect, it } from 'vitest';
import { lineCost, roundDiv, scaled, toMicros } from '../src';

describe('scaled', () => {
  it.each([
    ['29', 2, 2900n],
    ['0.0080', 4, 80n],
    [0.013, 6, 13000n],
    ['0.0000005', 6, 1n],
    ['0.0000004', 6, 0n],
    ['-1.005', 2, -101n],
    [1_420_000, 0, 1_420_000n],
  ] as const)('%s at %i decimals is %s', (value, decimals, expected) => {
    expect(scaled(value, decimals)).toBe(expected);
  });

  it('refuses what is not a decimal', () => {
    expect(() => scaled('1e3', 2)).toThrow();
    expect(() => scaled('abc', 2)).toThrow();
    expect(() => scaled(Number.NaN, 2)).toThrow();
  });

  it('rounds half up, and half away from zero below it', () => {
    expect(roundDiv(15n, 10n)).toBe(2n);
    expect(roundDiv(14n, 10n)).toBe(1n);
    expect(roundDiv(-15n, 10n)).toBe(-2n);
  });

  it('keeps decimal sums exact where floats drift', () => {
    expect(toMicros(0.1) + toMicros(0.2)).toBe(toMicros('0.3'));
  });
});

describe('lineCost', () => {
  it.each([
    [4.5, 0.013, 0.0585],
    [4.5, 0.0077, 0.03465],
    [1, 22, 22],
    ['3', '0.0000003', 0.000001],
    [1_420_000, '0.00000015', 0.213],
    [1, '0.0000004', 0],
    [0, 0.5, 0],
  ] as const)('%s units at %s cost %s', (units, unitPrice, expected) => {
    expect(lineCost(units, unitPrice)).toBe(expected);
  });
});
