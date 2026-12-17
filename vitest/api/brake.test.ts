import { describe, expect, it } from 'vitest';
import { admin, call, unique } from './client';
import { founderWith, monthOf } from './setup';

// The check endpoint and caps. A cap is counted on usage Meter has already
// received this month; a check reserves nothing.

const month = monthOf(new Date());

/** One usage event that cost the founder `amount` dollars. */
const spend = (key: Record<string, string>, amount: number) =>
  call('POST', '/usage', key, {
    event_id: unique('ev'),
    eventType: 'COMPUTE',
    units: 1,
    outcome: 'resolved',
    duration_ms: 60_000,
    cost_lines: [{ item: 'model', units: 1, amount }],
  });

const check = (key: Record<string, string>, session_id?: string) =>
  call('POST', '/check', key, session_id ? { session_id } : {});

const setCap = (customerId: string, cap: object) => call('PUT', `/admin/customers/${customerId}/cap`, admin, cap);

describe('check', () => {
  it('needs the customer key', async () => {
    expect((await call('POST', '/check', {}, {})).status).toBe(401);
    expect((await call('POST', '/check', { 'x-api-key': 'nope' }, {})).status).toBe(401);
  });

  it('says ok with no cap, however much was spent', async () => {
    const c = await founderWith({ baseFee: 10 });
    expect((await spend(c.key, 30)).status).toBe(201);
    const { status, data } = await check(c.key);
    expect(status).toBe(200);
    expect(data).toMatchObject({ decision: 'ok', reason: 'No cap is set for this customer.' });
  });

  it('goes ok, then go_cheap, then hand_off, each at its threshold exactly', async () => {
    const c = await founderWith({ baseFee: 10 });
    expect((await setCap(c.customerId, { measure: 'money', limit: 10, go_cheap_at: 0.5, hand_off_at: 1 })).status).toBe(200);
    await spend(c.key, 4.99);
    expect((await check(c.key)).data).toMatchObject({ decision: 'ok', spent: 4.99 });
    await spend(c.key, 0.01);
    const cheap = (await check(c.key)).data;
    expect(cheap).toMatchObject({ decision: 'go_cheap', spent: 5, cap: { goCheapFrom: 5, handOffFrom: 10 } });
    expect(cheap.reason).toBe('This month has reached $5.00, past the cheaper-model point of $5.00.');
    await spend(c.key, 5);
    expect((await check(c.key)).data).toMatchObject({ decision: 'hand_off', spent: 10 });
  });

  it('counts events when the cap is in events', async () => {
    const c = await founderWith({ baseFee: 10 });
    await setCap(c.customerId, { measure: 'events', limit: 3, go_cheap_at: 0.6, hand_off_at: 1 });
    // 60% of 3 is 1.8: the cheaper model starts at the 2nd event
    await spend(c.key, 0);
    expect((await check(c.key)).data.decision).toBe('ok');
    await spend(c.key, 0);
    expect((await check(c.key)).data.decision).toBe('go_cheap');
    await spend(c.key, 0);
    expect((await check(c.key)).data).toMatchObject({ decision: 'hand_off', spent: 3 });
  });

  it('never tells a session that started under the cap to stop', async () => {
    const c = await founderWith({ baseFee: 10 });
    await setCap(c.customerId, { measure: 'money', limit: 10, go_cheap_at: 0.5, hand_off_at: 1 });
    const first = (await check(c.key, 'call-1')).data;
    expect(first).toMatchObject({ decision: 'ok', sessionId: 'call-1' });

    // the call runs long, past the whole cap
    await spend(c.key, 25);
    const again = (await check(c.key, 'call-1')).data;
    expect(again).toMatchObject({ decision: 'ok', sessionId: 'call-1', sessionStartedAt: first.sessionStartedAt });
    // the next call is the one that hands off
    expect((await check(c.key, 'call-2')).data.decision).toBe('hand_off');
    expect((await check(c.key)).data.decision).toBe('hand_off');
  });

  it('refuses a session id with odd characters', async () => {
    const c = await founderWith({ baseFee: 10 });
    expect((await check(c.key, 'a b')).status).toBe(422);
    expect((await call('POST', '/check', c.key, { session_id: 'x'.repeat(129) })).status).toBe(422);
  });
});

describe('parallel checks at the edge of a cap', () => {
  it('give every new session the same answer, from the usage already counted', async () => {
    const c = await founderWith({ baseFee: 10 });
    await setCap(c.customerId, { measure: 'money', limit: 10, go_cheap_at: 0.5, hand_off_at: 1 });
    await spend(c.key, 4.99); // a cent under the cheaper-model point
    const under = await Promise.all(Array.from({ length: 25 }, (_, i) => check(c.key, `under-${i}`)));
    expect(new Set(under.map((r) => r.status))).toEqual(new Set([200]));
    expect(new Set(under.map((r) => r.data.decision))).toEqual(new Set(['ok']));

    await spend(c.key, 0.01); // exactly at it
    const at = await Promise.all(Array.from({ length: 25 }, (_, i) => check(c.key, `at-${i}`)));
    expect(new Set(at.map((r) => r.data.decision))).toEqual(new Set(['go_cheap']));
  });

  it('give one session one answer, however many ask at once', async () => {
    const c = await founderWith({ baseFee: 10 });
    await setCap(c.customerId, { measure: 'money', limit: 10, go_cheap_at: 0.5, hand_off_at: 1 });
    await spend(c.key, 4.99);
    // the same session asks 25 times at once while spending crosses the line
    const [answers] = await Promise.all([
      Promise.all(Array.from({ length: 25 }, () => check(c.key, 'same-call'))),
      spend(c.key, 6),
    ]);
    expect(new Set(answers.map((r) => r.status))).toEqual(new Set([200]));
    expect(new Set(answers.map((r) => r.data.decision)).size).toBe(1);
    expect(new Set(answers.map((r) => r.data.sessionStartedAt)).size).toBe(1);
    // and it keeps that answer afterwards
    expect((await check(c.key, 'same-call')).data.decision).toBe(answers[0].data.decision);
  });

  it('record each change of state once, however many events cross it at once', async () => {
    const c = await founderWith({ baseFee: 10 });
    await setCap(c.customerId, { measure: 'money', limit: 10, go_cheap_at: 0.5, hand_off_at: 1 });
    const sent = await Promise.all(Array.from({ length: 12 }, () => spend(c.key, 1)));
    expect(new Set(sent.map((r) => r.status))).toEqual(new Set([201]));
    const { data } = await call('GET', `/admin/customers/${c.customerId}/timeline?month=${month}`, admin);
    const moves = data.changes.map((x: { from: string; to: string }) => `${x.from}>${x.to}`).sort();
    // events can land in any order, but the path only goes up: spend never falls,
    // so a move down would be a slow request writing back an older total
    for (const m of moves) expect(['ok>go_cheap', 'ok>hand_off', 'go_cheap>hand_off']).toContain(m);
    expect(moves.filter((m: string) => m === 'ok>go_cheap' || m === 'ok>hand_off').length).toBe(1);
    expect(new Set(moves).size).toBe(moves.length);
    expect((await check(c.key)).data.decision).toBe('hand_off');
  });
});

describe('caps', () => {
  it('are set, read, listed and removed by the admin only', async () => {
    const c = await founderWith({ baseFee: 10 });
    expect((await call('GET', `/admin/customers/${c.customerId}/cap`, c.key)).status).toBe(401);
    expect((await call('GET', `/admin/customers/${c.customerId}/cap`, admin)).data).toMatchObject({ decision: 'ok', spent: 0 });
    expect((await call('GET', `/admin/customers/${c.customerId}/cap`, admin)).data.cap).toBeUndefined();

    const set = await setCap(c.customerId, { measure: 'money', limit: 200, go_cheap_at: 0.8, hand_off_at: 1 });
    expect(set.data.cap).toEqual({ measure: 'money', limit: 200, goCheapAt: 0.8, handOffAt: 1, goCheapFrom: 160, handOffFrom: 200 });
    const list = await call('GET', '/admin/caps', admin);
    expect(list.data.caps.map((x: { customerId: string }) => x.customerId)).toContain(c.customerId);

    const removed = await call('DELETE', `/admin/customers/${c.customerId}/cap`, admin);
    expect(removed.data.cap).toBeUndefined();
    expect((await call('GET', '/admin/caps', admin)).data.caps.map((x: { customerId: string }) => x.customerId)).not.toContain(c.customerId);
  });

  it('refuse a hand-off point before the cheaper-model point, and a fraction of an event', async () => {
    const c = await founderWith({ baseFee: 10 });
    expect((await setCap(c.customerId, { measure: 'money', limit: 10, go_cheap_at: 0.9, hand_off_at: 0.5 })).status).toBe(422);
    expect((await setCap(c.customerId, { measure: 'events', limit: 2.5, go_cheap_at: 0.5, hand_off_at: 1 })).status).toBe(422);
    expect((await setCap(c.customerId, { measure: 'money', limit: -1, go_cheap_at: 0.5, hand_off_at: 1 })).status).toBe(422);
    expect((await setCap(c.customerId, { measure: 'money', limit: 10, go_cheap_at: 0.5, hand_off_at: 1, note: 'x' })).status).toBe(422);
  });

  it('move the state when the cap changes, and back when it is removed', async () => {
    const c = await founderWith({ baseFee: 10 });
    await spend(c.key, 8);
    await setCap(c.customerId, { measure: 'money', limit: 10, go_cheap_at: 0.5, hand_off_at: 1 });
    await call('DELETE', `/admin/customers/${c.customerId}/cap`, admin);
    const { data } = await call('GET', `/admin/customers/${c.customerId}/timeline?month=${month}`, admin);
    expect(data.changes.map((x: { from: string; to: string }) => `${x.from}>${x.to}`)).toEqual(['go_cheap>ok', 'ok>go_cheap']);
  });
});
