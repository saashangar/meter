import { describe, expect, it } from 'vitest';
import { capDecision, capThresholds, decisionReason, type Cap } from '../src/brake';

const money: Cap = { measure: 'money', limit: '200', goCheapAt: '0.8', handOffAt: '1' };
const events: Cap = { measure: 'events', limit: 300, goCheapAt: 0.8, handOffAt: 1 };

describe('capDecision', () => {
  it('is ok with no cap, however much was spent', () => {
    expect(capDecision(1_000_000, null)).toBe('ok');
  });
  it('turns go_cheap exactly at the threshold, not a micro before', () => {
    expect(capDecision('159.999999', money)).toBe('ok');
    expect(capDecision('160', money)).toBe('go_cheap');
    expect(capDecision('199.999999', money)).toBe('go_cheap');
    expect(capDecision('200', money)).toBe('hand_off');
    expect(capDecision('5000', money)).toBe('hand_off');
  });
  it('counts events', () => {
    expect(capDecision(239, events)).toBe('ok');
    expect(capDecision(240, events)).toBe('go_cheap');
    expect(capDecision(300, events)).toBe('hand_off');
  });
  it('lets a founder skip the cheap step by setting both at the same share', () => {
    expect(capDecision(100, { ...money, goCheapAt: 1 })).toBe('ok');
    expect(capDecision(200, { ...money, goCheapAt: 1 })).toBe('hand_off');
  });
  it('says where the thresholds are', () => {
    expect(capThresholds(money)).toEqual({ goCheap: 160, handOff: 200 });
    expect(capThresholds({ ...events, limit: 7 })).toEqual({ goCheap: 6, handOff: 7 });
    expect(decisionReason('go_cheap', 190, money)).toBe('This month has reached $190.00, past the cheaper-model point of $160.00.');
  });
});
