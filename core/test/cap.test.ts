import { describe, expect, it } from 'vitest';
import { capState } from '../src';

describe('capState', () => {
  it.each([
    [0, 100, 'ok'],
    [79.99, 100, 'ok'],
    [80, 100, 'near'],
    [99.999999, 100, 'near'],
    [100, 100, 'over'],
    [140, 100, 'over'],
    [5, null, 'ok'],
    [5, undefined, 'ok'],
    [0, 0, 'over'],
  ] as const)('%s spent of %s is %s', (spent, cap, state) => {
    expect(capState(spent, cap)).toBe(state);
  });

  it('takes its own warning share', () => {
    expect(capState(50, 100, 0.5)).toBe('near');
    expect(capState(49, 100, 0.5)).toBe('ok');
  });
});
