import { admin, call, newCustomer } from './api';

describe('auth', () => {
  it('rejects a missing or unknown API key', async () => {
    for (const headers of [{}, { 'x-api-key': 'nope' }]) {
      expect((await call('GET', '/usage/summary', headers)).status).toBe(401);
      expect((await call('POST', '/usage', headers, {})).status).toBe(401);
      expect((await call('GET', '/invoices', headers)).status).toBe(401);
    }
  });

  it('keeps admin routes closed to customer keys', async () => {
    const { id, key } = await newCustomer();
    expect((await call('GET', '/admin/customers', key)).status).toBe(401);
    expect((await call('POST', `/usage/billing/${id}`, key)).status).toBe(401);
    expect((await call('DELETE', `/usage/${id}`, key)).status).toBe(401);
  });

  it('does not accept the admin key as a customer key', async () => {
    const headers = { 'x-api-key': admin['x-admin-key'] };
    expect((await call('GET', '/usage/summary', headers)).status).toBe(401);
  });

  it('leaves the health check open', async () => {
    expect((await call('GET', '/healthcheck')).status).toBe(200);
  });
});
