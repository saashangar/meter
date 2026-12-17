import { admin, call, unique } from './client';

/** An agent of its own with one plan, and a customer on it. */
export async function founderWith(plan: {
  tier?: string;
  baseFee: number;
  includedUnits?: number;
  overageRate?: number;
  kind?: string;
}) {
  const agent = await call('POST', '/admin/agents', admin, {
    slug: unique('agent'),
    name: 'Test agent',
    kind: plan.kind ?? 'voice',
  });
  if (agent.status !== 201) throw new Error(`agent: ${agent.status} ${agent.text}`);
  const tier = plan.tier ?? 'BASIC';
  const created = await call('POST', `/admin/agents/${agent.data.id}/plans`, admin, {
    tier,
    name: tier,
    baseFee: plan.baseFee,
    includedUnits: plan.includedUnits ?? 0,
    overageRate: plan.overageRate ?? 0,
  });
  if (created.status !== 201) throw new Error(`plan: ${created.status} ${created.text}`);
  const customer = await newCustomerOf(agent.data.id, tier);
  return { agentId: agent.data.id as string, ...customer };
}

export async function newCustomerOf(agentId: string, tier: string) {
  const { status, data, text } = await call('POST', '/admin/customers', admin, {
    name: unique('customer'),
    plan: tier,
    agentId,
  });
  if (status !== 201) throw new Error(`customer: ${status} ${text}`);
  return { customerId: data.id as string, key: { 'x-api-key': data.apiKey as string } };
}

/** Price rows for fresh item keys, so no other run's prices interfere. */
export async function pricedItems(
  rows: { name: string; unitPrice: number; from: Date }[],
): Promise<Record<string, string>> {
  const items: Record<string, string> = {};
  for (const row of rows) {
    items[row.name] = unique(row.name).toLowerCase();
    const { status, text } = await call('POST', '/admin/prices', admin, {
      item: items[row.name],
      unit: 'minute',
      unitPrice: row.unitPrice,
      effectiveFrom: row.from.toISOString(),
    });
    if (status !== 201) throw new Error(`price: ${status} ${text}`);
  }
  return items;
}

export async function marginOf(customerId: string, month: string) {
  const { status, data, text } = await call('GET', `/admin/margins?month=${month}`, admin);
  if (status !== 200) throw new Error(`margins: ${status} ${text}`);
  return {
    row: data.customers.find((c: { customerId: string }) => c.customerId === customerId),
    losing: data.losing.find((c: { customerId: string }) => c.customerId === customerId),
  };
}

const utc = (offsetMonths: number, day: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, day, 12));
};
export const monthOf = (date: Date) => date.toISOString().slice(0, 7);
export const midLastMonth = () => utc(-1, 15);
export const startOfMonthsAgo = (months: number) => utc(-months, 1);
