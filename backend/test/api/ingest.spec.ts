import { call, newCustomer } from './api';

const tokens = (id: string, units = 1000) => ({
  event_id: id,
  eventType: 'TOKENS',
  units,
});

describe('idempotent ingest', () => {
  it('accepts once and reports a replay as duplicate', async () => {
    const { key } = await newCustomer();
    const first = await call('POST', '/usage', key, tokens('a'));
    const replay = await call('POST', '/usage', key, tokens('a'));

    expect([first.status, first.data.duplicate]).toEqual([201, false]);
    expect([replay.status, replay.data.duplicate]).toEqual([200, true]);
    const summary = await call('GET', '/usage/summary', key);
    expect(summary.data.totalTokens).toBe(1000);
  });

  it('counts concurrent replays once', async () => {
    const { key } = await newCustomer();
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        call('POST', '/usage', key, tokens('b')),
      ),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 200)).toHaveLength(19);
    const summary = await call('GET', '/usage/summary', key);
    expect(summary.data.totalTokens).toBe(1000);
  });

  it('scopes event_id to the customer', async () => {
    const one = await newCustomer();
    const two = await newCustomer();
    expect((await call('POST', '/usage', one.key, tokens('c'))).status).toBe(
      201,
    );
    expect((await call('POST', '/usage', two.key, tokens('c'))).status).toBe(
      201,
    );
  });

  it('rejects fractional tokens and a missing event_id', async () => {
    const { key } = await newCustomer();
    const fraction = await call('POST', '/usage', key, tokens('d', 1.5));
    const unnamed = await call('POST', '/usage', key, {
      eventType: 'API_CALL',
      units: 1,
    });
    expect([fraction.status, unnamed.status]).toEqual([422, 422]);
  });

  it('names the allowed values when a field takes a fixed list', async () => {
    const { key } = await newCustomer();
    const res = await call('POST', '/usage', key, {
      event_id: 'e',
      eventType: 'PHONE_CALL',
      units: 1,
      outcome: 'maybe',
    });
    expect(res.status).toBe(422);
    const message = JSON.parse(res.text).message as string;
    expect(message).toContain(
      'eventType must be one of the following values: API_CALL,',
    );
    expect(message).toMatch(
      /outcome must be one of the following values: booked, resolved, failed, none/,
    );
  });
});
