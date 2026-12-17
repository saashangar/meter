import { describe, expect, it } from 'vitest';
import { admin, call, unique } from './client';
import {
  founderWith,
  marginOf,
  midLastMonth,
  monthOf,
  pricedItems,
  startOfMonthsAgo,
} from './setup';

const thisMonth = () => monthOf(new Date());

describe('cost lines', () => {
  it('shows one call with four cost lines as one total that opens into the four', async () => {
    const { key } = await founderWith({ baseFee: 149 });
    const items = await pricedItems([
      { name: 'phone', unitPrice: 0.013, from: startOfMonthsAgo(2) },
      { name: 'stt', unitPrice: 0.0077, from: startOfMonthsAgo(2) },
      { name: 'model', unitPrice: 0.045, from: startOfMonthsAgo(2) },
      { name: 'tts', unitPrice: 0.05, from: startOfMonthsAgo(2) },
    ]);
    const recorded = await call('POST', '/usage', key, {
      event_id: unique('call'),
      eventType: 'COMPUTE',
      units: 4.5,
      outcome: 'booked',
      cost_lines: Object.values(items).map((item) => ({ item, units: 4.5 })),
    });
    expect(recorded.status).toBe(201);

    const { status, data } = await call('GET', `/admin/events/${recorded.data.id}`, admin);
    expect(status).toBe(200);
    // 4.5 min × (0.013 + 0.0077 + 0.045 + 0.05)
    expect(data.cost).toEqual({ total: 0.52065, setup: 0, running: 0.52065 });
    expect(data.costLines.map((l: { amount: number }) => l.amount)).toEqual([0.0585, 0.03465, 0.2025, 0.225]);
    expect(data.outcome).toBe('booked');
    // every figure says which price it used and that price's date
    for (const line of data.costLines) {
      expect(line.priceId).toEqual(expect.any(String));
      expect(new Date(line.priceEffectiveFrom).toISOString()).toBe(startOfMonthsAgo(2).toISOString());
    }
    expect(data.costLines.map((l: { unitPrice: number }) => l.unitPrice)).toEqual([0.013, 0.0077, 0.045, 0.05]);
  });

  it('keeps last month the same when a price changes today', async () => {
    const { customerId, key } = await founderWith({ baseFee: 100 });
    const { model } = await pricedItems([{ name: 'model', unitPrice: 0.5, from: startOfMonthsAgo(2) }]);
    const lastMonth = monthOf(midLastMonth());

    const old = await call('POST', '/usage', key, {
      event_id: unique('old'),
      eventType: 'COMPUTE',
      units: 10,
      timestamp: midLastMonth().toISOString(),
      cost_lines: [{ item: model, units: 10 }],
    });
    expect(old.status).toBe(201);
    const before = await marginOf(customerId, lastMonth);
    expect(before.row.runningCost).toBe(5);

    // a new price from now, and one back-dated into last month after the fact
    for (const [unitPrice, from] of [
      [2, new Date()],
      [9, startOfMonthsAgo(1)],
    ] as const) {
      const set = await call('POST', '/admin/prices', admin, {
        item: model,
        unit: 'minute',
        unitPrice,
        effectiveFrom: from.toISOString(),
      });
      expect(set.status).toBe(201);
    }

    const after = await marginOf(customerId, lastMonth);
    expect(after.row).toEqual(before.row);
    const line = (await call('GET', `/admin/events/${old.data.id}`, admin)).data.costLines[0];
    expect([line.amount, line.unitPrice]).toEqual([5, 0.5]);

    // events from now on take today's price
    const fresh = await call('POST', '/usage', key, {
      event_id: unique('new'),
      eventType: 'COMPUTE',
      units: 10,
      cost_lines: [{ item: model, units: 10 }],
    });
    expect(fresh.data.cost.total).toBe(20);
  });

  it('lists a customer whose cost passes their plan as losing money, with the amount', async () => {
    const { customerId, key } = await founderWith({ baseFee: 10 });
    await call('POST', '/usage', key, {
      event_id: unique('heavy'),
      eventType: 'COMPUTE',
      units: 1,
      cost_lines: [
        { item: 'gpu', amount: 20.25 },
        { item: 'storage', amount: 5.25 },
      ],
    });
    const { row, losing } = await marginOf(customerId, thisMonth());
    expect(row).toMatchObject({ charged: 10, runningCost: 25.5, keep: -15.5, losing: true, loss: 15.5 });
    expect(losing).toMatchObject({ customerId, loss: 15.5 });
  });

  it('splits setup from running, and knows when setup is paid back', async () => {
    const { customerId, key } = await founderWith({ baseFee: 50 });
    await call('POST', '/usage', key, {
      event_id: unique('reread'),
      eventType: 'API_CALL',
      cost_lines: [{ item: 'site_reread', kind: 'setup', amount: 22 }],
    });
    await call('POST', '/usage', key, {
      event_id: unique('chat'),
      eventType: 'API_CALL',
      units: 1,
      cost_lines: [{ item: 'chat_model', amount: 30 }],
    });
    const { row } = await marginOf(customerId, thisMonth());
    expect(row).toMatchObject({ setupCost: 22, runningCost: 30, cost: 52, keep: -2, setupPaidBack: false });
  });
});

describe('replays', () => {
  const lines = [
    { item: 'telephony', amount: 0.1 },
    { item: 'speech', amount: 0.2 },
    { item: 'model', amount: 0.3 },
    { item: 'voice', amount: 0.4 },
  ];

  it('counts a replayed event once, cost lines included', async () => {
    const { customerId, key } = await founderWith({ baseFee: 5 });
    const event = { event_id: unique('replay'), eventType: 'COMPUTE', units: 2, cost_lines: lines };
    const first = await call('POST', '/usage', key, event);
    const replay = await call('POST', '/usage', key, event);
    // a replay with different lines changes nothing either
    const altered = await call('POST', '/usage', key, { ...event, cost_lines: [{ item: 'model', amount: 99 }] });

    expect([first.status, replay.status, altered.status]).toEqual([201, 200, 200]);
    expect([replay.data.duplicate, altered.data.duplicate]).toEqual([true, true]);
    expect(altered.data.costLines).toHaveLength(4);
    const detail = (await call('GET', `/admin/events/${first.data.id}`, admin)).data;
    expect(detail.costLines).toHaveLength(4);
    expect(detail.cost.total).toBe(1);
    expect((await marginOf(customerId, thisMonth())).row.runningCost).toBe(1);
    expect((await call('GET', '/usage/summary', key)).data.totalUnits).toBe(2);
  });

  it('counts a parallel replay once, cost lines included', async () => {
    const { customerId, key } = await founderWith({ baseFee: 5 });
    const event = { event_id: unique('burst'), eventType: 'COMPUTE', units: 2, cost_lines: lines };
    const results = await Promise.all(Array.from({ length: 20 }, () => call('POST', '/usage', key, event)));

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 200)).toHaveLength(19);
    expect(new Set(results.map((r) => r.data.id)).size).toBe(1);
    const detail = (await call('GET', `/admin/events/${results[0].data.id}`, admin)).data;
    expect(detail.costLines).toHaveLength(4);
    expect((await marginOf(customerId, thisMonth())).row.runningCost).toBe(1);
    expect((await call('GET', '/usage/summary', key)).data.totalUnits).toBe(2);
  });
});

describe('ingest contract v1', () => {
  it('rejects fields it does not know, so no text can be stored', async () => {
    const { key } = await founderWith({ baseFee: 5 });
    const base = { event_id: unique('text'), eventType: 'API_CALL', units: 1 };
    const attempts = [
      { ...base, transcript: 'Hi, I would like to book a cleaning' },
      { ...base, metadata: { prompt: 'secret' } },
      { ...base, cost_lines: [{ item: 'model', amount: 1, note: 'gpt said hello' }] },
      { ...base, cost_lines: [{ item: 'Not a key, a sentence', amount: 1 }] },
      { ...base, outcome: 'the caller was happy' },
    ];
    for (const body of attempts) {
      expect((await call('POST', '/usage', key, body)).status).toBe(422);
    }
    expect((await call('GET', '/usage', key)).data).toHaveLength(0);
  });

  it('needs units or cost lines, a price for unpriced units, and no future time', async () => {
    const { key } = await founderWith({ baseFee: 5 });
    const tries = [
      { event_id: unique('empty'), eventType: 'API_CALL' },
      { event_id: unique('noprice'), eventType: 'API_CALL', cost_lines: [{ item: unique('none'), units: 3 }] },
      { event_id: unique('neither'), eventType: 'API_CALL', cost_lines: [{ item: 'model' }] },
      { event_id: unique('later'), eventType: 'API_CALL', units: 1, timestamp: new Date(Date.now() + 86_400_000).toISOString() },
    ];
    for (const body of tries) {
      expect((await call('POST', '/usage', key, body)).status).toBe(422);
    }
  });

  it('keeps an event with no cost lines at zero cost', async () => {
    const { key } = await founderWith({ baseFee: 5 });
    const { status, data } = await call('POST', '/usage', key, { event_id: unique('plain'), eventType: 'API_CALL', units: 3 });
    expect(status).toBe(201);
    expect(data).toMatchObject({ units: 3, outcome: 'none', cost: { total: 0, setup: 0, running: 0 }, costLines: [] });
  });
});
