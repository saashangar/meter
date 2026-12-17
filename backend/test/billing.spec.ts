import { admin, call, newCustomer } from './api';

async function issued(id: string, key: Record<string, string>) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { data } = await call('GET', `/invoices/${id}`, key);
    if (data.status === 'ISSUED') return data;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('invoice was not issued');
}

describe('close cycle', () => {
  it('issues an invoice with lines and a file, then starts fresh', async () => {
    const { id, key } = await newCustomer();
    await call('POST', '/usage', key, {
      event_id: 'a',
      eventType: 'TOKENS',
      units: 1_420_000,
    });

    const closed = await call('POST', `/usage/billing/${id}`, admin);
    expect(closed.status).toBe(202);
    const invoice = await issued(closed.data.invoiceId, key);

    expect(invoice.totalAmount).toBe(34.04);
    expect(
      invoice.lines.map((l: any) => [l.description, l.amount]),
    ).toEqual([
      ['Basic plan · base fee', 29],
      ['Tokens included · 1,000,000', 0],
      ['Token overage · 420,000 at $12 per million', 5.04],
      ['Total due', 34.04],
    ]);
    const file = await call('GET', `/invoices/${invoice.id}/download`, key);
    expect(file.text).toContain('"TOTAL","Total due","","34.04"');
    const summary = await call('GET', '/usage/summary', key);
    expect(summary.data.totalTokens).toBe(0);

    const other = await newCustomer();
    expect((await call('GET', `/invoices/${invoice.id}`, other.key)).status).toBe(
      404,
    );
  });

  it('runs periods month by month, each starting where the last ended', async () => {
    const { id, key } = await newCustomer();
    const monthEnd = (iso: string) => {
      const d = new Date(iso);
      return new Date(
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - 1,
      ).toISOString();
    };
    const after = (iso: string) =>
      new Date(new Date(iso).getTime() + 1).toISOString();

    const first = (await call('POST', `/usage/billing/${id}`, admin)).data;
    expect(first.periodEnd).toBe(monthEnd(first.periodStart));
    const second = (await call('POST', `/usage/billing/${id}`, admin)).data;
    expect(second.periodStart).toBe(after(first.periodEnd));
    expect(second.periodEnd).toBe(monthEnd(second.periodStart));

    const { data } = await call('GET', '/usage/summary', key);
    expect(data.currentPeriodStart).toBe(after(second.periodEnd));
    expect(data.currentPeriodEnd).toBe(monthEnd(data.currentPeriodStart));
  });

  it('deletes open usage but keeps invoices and their files', async () => {
    const { id, key } = await newCustomer();
    const event = (event_id: string) =>
      call('POST', '/usage', key, {
        event_id,
        eventType: 'API_CALL',
        units: 3,
      });
    await event('billed');
    const closed = await call('POST', `/usage/billing/${id}`, admin);
    const invoice = await issued(closed.data.invoiceId, key);
    const file = await call('GET', `/invoices/${invoice.id}/download`, key);
    await event('open');
    const before = (await call('GET', '/usage/summary', key)).data;

    expect((await call('DELETE', `/usage/${id}`, admin)).status).toBe(200);

    expect((await call('GET', '/invoices', key)).data).toHaveLength(1);
    expect((await call('GET', `/invoices/${invoice.id}`, key)).data).toEqual(
      invoice,
    );
    expect(
      (await call('GET', `/invoices/${invoice.id}/download`, key)).text,
    ).toBe(file.text);
    const events = (await call('GET', '/usage', key)).data;
    expect(events.map((e: any) => e.eventId)).toEqual(['billed']);
    // a billed event cannot be sent and charged a second time
    expect((await event('billed')).status).toBe(200);
    const summary = (await call('GET', '/usage/summary', key)).data;
    expect(summary.totalUnits).toBe(0);
    expect(summary.currentPeriodStart).toBe(before.currentPeriodStart);
    expect(summary.currentPeriodEnd).toBe(before.currentPeriodEnd);
  });

  it('answers 404 when deleting usage of an unknown customer', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await call('DELETE', `/usage/${unknown}`, admin)).status).toBe(404);
  });
});
