import { Pool } from 'pg';
import {
  adoptIntoDefaultAgent,
  migrateTo,
  runMigrations,
} from '../../src/migrate';

// Builds a throwaway database at the schema from before agents, fills it
// the old way, then migrates it the way an upgrade would.
function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const server = required('TEST_DATABASE_URL'); // any database on a server we may CREATE DATABASE on
const name = `meter_adopt_${Date.now()}`;
const urlFor = (db: string) => {
  const url = new URL(server);
  url.pathname = `/${db}`;
  return url.toString();
};

describe('upgrading an install from before agents', () => {
  const admin = new Pool({ connectionString: server });
  let pool: Pool;

  beforeAll(async () => {
    await admin.query(`CREATE DATABASE ${name}`);
    pool = new Pool({ connectionString: urlFor(name) });
    await migrateTo(pool, '0000_baseline');
  });

  afterAll(async () => {
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.end();
  });

  it('moves customers and plans into one default agent, invoices identical to the cent', async () => {
    await pool.query(`
      INSERT INTO billing_plans (name, tier, base_fee, included_units, overage_rate, included_tokens, token_overage_per_million, is_active)
      VALUES ('Basic Plan', 'BASIC', 29, 1000, 0.008, 1000000, 12, true),
             ('Pro Plan', 'PRO', 39, 5000, 0.005, 500000, 12, true);
      INSERT INTO customers (id, name, plan, api_key_hash) VALUES
        ('11111111-1111-4111-8111-111111111111', 'Atlas AI', 'BASIC', 'h1'),
        ('22222222-2222-4222-8222-222222222222', 'Vector Labs', 'PRO', 'h2');
      INSERT INTO usage_summaries (customer_id, current_period_start, current_period_end, total_units, total_tokens) VALUES
        ('11111111-1111-4111-8111-111111111111', '2026-11-01', '2026-11-30 23:59:59.999', 3, 0),
        ('22222222-2222-4222-8222-222222222222', '2026-11-01', '2026-11-30 23:59:59.999', 0, 0);
      INSERT INTO invoices (id, customer_id, status, period_start, period_end, total_units, total_tokens, plan, total_amount, issued_at)
      VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'ISSUED',
              '2026-10-01', '2026-10-31 23:59:59.999', 0, 1420000, '{"tier":"BASIC","baseFee":"29.00"}', 34.04, now());
      INSERT INTO invoice_lines (invoice_id, position, kind, description, quantity, amount) VALUES
        ('33333333-3333-4333-8333-333333333333', 0, 'BASE', 'Basic plan · base fee', 1, 29),
        ('33333333-3333-4333-8333-333333333333', 1, 'OVERAGE', 'Token overage · 420,000 at $12 per million', 420000, 5.04),
        ('33333333-3333-4333-8333-333333333333', 2, 'TOTAL', 'Total due', null, 34.04);
      INSERT INTO usage_events (customer_id, event_id, event_type, units, invoice_id) VALUES
        ('11111111-1111-4111-8111-111111111111', 'billed', 'TOKENS', 1420000, '33333333-3333-4333-8333-333333333333'),
        ('11111111-1111-4111-8111-111111111111', 'open', 'API_CALL', 3, null);
    `);
    const fingerprint = async () =>
      (
        await pool.query(`
          SELECT (SELECT md5(string_agg(i::text, '|' ORDER BY i.id)) FROM invoices i) AS invoices,
                 (SELECT md5(string_agg(l::text, '|' ORDER BY l.id)) FROM invoice_lines l) AS lines,
                 (SELECT count(*) FROM usage_events) AS events`)
      ).rows[0];
    const before = await fingerprint();

    await runMigrations(pool);

    expect(await fingerprint()).toEqual(before);
    const { rows } = await pool.query(`
      SELECT c.name, p.tier, a.slug, a.kind FROM customers c
      JOIN billing_plans p ON p.id = c.plan_id JOIN agents a ON a.id = c.agent_id
      ORDER BY c.name`);
    expect(rows).toEqual([
      { name: 'Atlas AI', tier: 'BASIC', slug: 'default', kind: 'other' },
      { name: 'Vector Labs', tier: 'PRO', slug: 'default', kind: 'other' },
    ]);
    const plans = await pool.query('SELECT count(*)::int AS n FROM billing_plans WHERE agent_id IS NULL');
    expect(plans.rows[0].n).toBe(0);
  });

  it('runs again as a no-op', async () => {
    await runMigrations(pool);
    expect(await adoptIntoDefaultAgent(pool)).toEqual({ adopted: false });
    const agents = await pool.query('SELECT count(*)::int AS n FROM agents');
    expect(agents.rows[0].n).toBe(1);
  });
});
