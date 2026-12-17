import { describe, expect, it } from 'vitest';
import { call } from './client';

describe('health', () => {
  it('reports the database, queue and storage connected', async () => {
    const { status, data } = await call('GET', '/healthcheck');
    expect(status).toBe(200);
    expect(data).toMatchObject({ status: 'OK', database: 'connected', queue: 'connected', storage: 'connected' });
  });
});
