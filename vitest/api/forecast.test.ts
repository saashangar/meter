import { FORECAST, forecastWarning } from 'meter-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { admin, call, unique } from './client';
import { founderWith } from './setup';

// The forecast against a real API. Customers' days are placed in last month
// and the forecast asked as of a day in it, so the test reads the same on any
// day it runs.

const now = new Date();
const year = now.getUTCFullYear();
const month0 = now.getUTCMonth() - 1; // last month
const at = (day: number) => new Date(Date.UTC(year, month0, day, 12)).toISOString();
const lastMonth = at(1).slice(0, 7);
const days = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
const AS_OF_DAY = 10;
const asOf = at(AS_OF_DAY).slice(0, 10);
const PRICE = 45;

const ramp = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => Math.round((from + ((to - from) * i) / (n - 1)) * 100) / 100);
// a chatbot that cost $1.50 on the 1st and climbs every day; one that costs $1 a day
const climbing = ramp(AS_OF_DAY - 1, 1.5, 6.9);
const steady = Array(AS_OF_DAY - 1).fill(1);

async function customerWith(daily: number[], price = PRICE) {
  const c = await founderWith({ baseFee: price, kind: 'chatbot' });
  for (const [i, amount] of daily.entries()) {
    const res = await call('POST', '/usage', c.key, {
      event_id: unique('day'),
      eventType: 'API_CALL',
      units: 1,
      timestamp: at(i + 1),
      cost_lines: [{ item: 'chat_model', units: 1, amount }],
    });
    if (res.status !== 201) throw new Error(`event: ${res.status} ${res.text}`);
  }
  return c;
}

const forecasts = async (day = asOf) => {
  const res = await call('GET', `/admin/forecasts?asOf=${day}`, admin);
  expect(res.status).toBe(200);
  return res.data;
};

describe('forecast', () => {
  let ramping: Awaited<ReturnType<typeof customerWith>>;
  let flat: Awaited<ReturnType<typeof customerWith>>;

  beforeAll(async () => {
    // the fixture must be one the shipped model warns about, in last month's length
    expect(forecastWarning({ daily: climbing, price: PRICE, days, kind: 'chatbot' })).not.toBeNull();
    ramping = await customerWith(climbing);
    flat = await customerWith(steady);
  });

  it('warns about a customer whose costs keep climbing, with the numbers core gives', async () => {
    const data = await forecasts();
    expect(data).toMatchObject({ asOf, month: lastMonth, model: { synthetic: true, ships: FORECAST.evaluation.ships } });
    const f = data.forecasts.find((x: { customerId: string }) => x.customerId === ramping.customerId);
    const core = forecastWarning({ daily: climbing, price: PRICE, days, kind: 'chatbot' })!;
    expect(f).toMatchObject({
      agentKind: 'chatbot',
      price: PRICE,
      projected: core.projected,
      loss: core.loss,
      since: core.since,
      day: AS_OF_DAY - 1,
      days,
      daily: climbing,
      decision: 'ok',
      watch: null,
    });
    expect(f.spent).toBeCloseTo(core.spent, 2);
    expect(f.score).toBeCloseTo(core.score, 9);
    expect(f.projected).toBeGreaterThan(PRICE * 1.5);
  });

  it('says nothing about a steady customer inside what they pay', async () => {
    const data = await forecasts();
    expect(data.forecasts.map((x: { customerId: string }) => x.customerId)).not.toContain(flat.customerId);
  });

  it('says nothing too early in the month, or once the customer costs more than they pay', async () => {
    expect((await forecasts(at(3).slice(0, 10))).forecasts).toEqual([]);
    const losing = await customerWith(climbing, 30);
    const ids = (await forecasts()).forecasts.map((x: { customerId: string }) => x.customerId);
    expect(ids).not.toContain(losing.customerId);
  });

  it('carries the cap and the watch that answer it', async () => {
    await call('PUT', `/admin/customers/${ramping.customerId}/cap`, admin, { measure: 'money', limit: PRICE, go_cheap_at: 1, hand_off_at: 1.5 });
    await call('PUT', `/admin/customers/${ramping.customerId}/watch`, admin, { amount: PRICE });
    const f = (await forecasts()).forecasts.find((x: { customerId: string }) => x.customerId === ramping.customerId);
    expect(f.cap).toMatchObject({ measure: 'money', limit: PRICE, goCheapFrom: PRICE, handOffFrom: 67.5 });
    expect(f.watch).toBe(PRICE);
    // Undo
    await call('DELETE', `/admin/customers/${ramping.customerId}/cap`, admin);
    await call('DELETE', `/admin/customers/${ramping.customerId}/watch`, admin);
    const after = (await forecasts()).forecasts.find((x: { customerId: string }) => x.customerId === ramping.customerId);
    expect(after.cap).toBeUndefined();
    expect(after.watch).toBeNull();
  });

  it('refuses a day that is not one, and is admin only', async () => {
    expect((await call('GET', '/admin/forecasts?asOf=2026-02-30', admin)).status).toBe(422);
    expect((await call('GET', '/admin/forecasts?asOf=tomorrow', admin)).status).toBe(422);
    expect((await call('GET', '/admin/forecasts', ramping.key)).status).toBe(401);
    expect((await call('PUT', `/admin/customers/${ramping.customerId}/watch`, admin, { amount: 0 })).status).toBe(422);
  });
});
