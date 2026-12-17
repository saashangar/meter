import { describe, expect, it } from 'vitest';
import { FORECAST, forecast, forecastFeatures, forecastWarning, projectMonth, scoreForecast, type ForecastKind } from '../src/forecast';
import PARITY from './forecast-parity.json';

interface Case {
  daily: number[];
  price: number;
  days: number;
  kind: ForecastKind;
  features: number[];
  score: number;
  warn: boolean;
  projected: number;
}
const cases = (PARITY as { cases: Case[] }).cases;

describe('forecast parity with the Python that trained it', () => {
  it('has fixed cases, some warned and some not', () => {
    expect(cases.length).toBeGreaterThanOrEqual(50);
    expect(cases.some((c) => c.warn)).toBe(true);
    expect(cases.some((c) => !c.warn)).toBe(true);
  });

  it('computes the same features', () => {
    for (const c of cases) {
      const x = forecastFeatures(c.daily, c.price, c.days, c.kind);
      x.forEach((v, i) => expect(v).toBeCloseTo(c.features[i], 12));
    }
  });

  it('gives the same score, the same warning and the same projection', () => {
    for (const c of cases) {
      const x = forecastFeatures(c.daily, c.price, c.days, c.kind);
      const s = scoreForecast(FORECAST.model, x, c.daily, c.price, c.days);
      expect(Math.abs(s - c.score)).toBeLessThan(1e-12);
      expect(s >= FORECAST.threshold).toBe(c.warn);
      expect(Math.round(projectMonth(c.daily, c.days))).toBe(c.projected);
    }
  });
});

describe('forecast', () => {
  const ramp = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));

  it('says it was trained on synthetic data', () => {
    expect(FORECAST.synthetic).toBe(true);
  });

  it('warns about a customer whose costs keep climbing past what they pay', () => {
    // $99 a month; a chatbot costing $1.50 a day on the 1st, $9.30 on the 14th
    const f = forecast({ daily: ramp(14, 1.5, 9.9), price: 99, days: 31, kind: 'chatbot' })!;
    expect(f.warn).toBe(true);
    expect(f.projected).toBeGreaterThan(99 * 1.5);
    expect(f.loss).toBe(f.projected - 99);
  });

  it('does not warn about a steady customer well inside what they pay', () => {
    const f = forecast({ daily: Array(16).fill(1.5), price: 99, days: 31, kind: 'chatbot' })!;
    expect(f.warn).toBe(false);
    expect(f.projected).toBe(47);
    expect(forecastWarning({ daily: Array(16).fill(1.5), price: 99, days: 31, kind: 'chatbot' })).toBeNull();
  });

  it('keeps a warning from the day it was given until the loss arrives', () => {
    // $45 a month, climbing: the model warns on the 5th, when the loss is still far off
    const climb = ramp(9, 1.5, 6.9);
    const input = (n: number, price = 45) => ({ daily: climb.slice(0, n), price, days: 31, kind: 'chatbot' });
    expect(forecast(input(5))!.warn).toBe(true);
    expect(forecastWarning(input(4))).toBeNull();
    expect(forecastWarning(input(5))!.since).toBe(5);
    // closer to the loss its own score drops, and the warning holds
    expect(forecast(input(8))!.warn).toBe(false);
    expect(forecastWarning(input(8))).toMatchObject({ since: 5, day: 8, warn: false });
    // once they cost more than they pay, it is a loss, not a forecast
    expect(forecastWarning(input(8, 30))).toBeNull();
  });

  it('lets a warning lapse once the month no longer heads past the price', () => {
    // a one-off $22 on the 1st makes the first days look wild; then nothing much
    const daily = [22.4, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
    const early = forecast({ daily: daily.slice(0, 3), price: 129, days: 31, kind: 'chatbot' })!;
    expect(early.warn).toBe(true);
    const later = forecast({ daily, price: 129, days: 31, kind: 'chatbot' })!;
    expect(later.projected).toBeLessThan(129);
    expect(forecastWarning({ daily, price: 129, days: 31, kind: 'chatbot' })).toBeNull();
  });

  it('says nothing too early, after the loss, past the month, or for a kind it never learned', () => {
    expect(forecast({ daily: [9, 9], price: 99, days: 31, kind: 'chatbot' })).toBeNull();
    expect(forecast({ daily: Array(10).fill(20), price: 99, days: 31, kind: 'chatbot' })).toBeNull();
    expect(forecast({ daily: Array(31).fill(1), price: 99, days: 31, kind: 'chatbot' })).toBeNull();
    expect(forecast({ daily: Array(10).fill(1), price: 99, days: 31, kind: 'image' })).toBeNull();
    expect(forecast({ daily: Array(10).fill(1), price: 0, days: 31, kind: 'chatbot' })).toBeNull();
  });
});
