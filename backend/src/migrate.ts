import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Pool } from 'pg';
import { DEFAULT_AGENT_SLUG } from './modules/agents/default-agent';

// run from the backend folder (scripts and the container both do)
export const MIGRATIONS = join(process.cwd(), 'src/modules/drizzle/migrations');

/**
 * Installs from before agents existed have customers and plans with no
 * agent. Migrations run up to this one (agent columns added, still
 * optional), those rows are adopted into a default agent, then the rest run
 * (agent columns required).
 */
export const ADOPT_AFTER = '0001_agents_cost';

/** Applies the migrations up to and including `tag`. Already applied ones are skipped. */
export async function migrateTo(pool: Pool, tag: string) {
  const journalPath = join(MIGRATIONS, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  const last = journal.entries.findIndex((e: { tag: string }) => e.tag === tag);
  if (last < 0) throw new Error(`No migration ${tag}`);
  const folder = mkdtempSync(join(tmpdir(), 'meter-migrations-'));
  try {
    cpSync(MIGRATIONS, folder, { recursive: true });
    writeFileSync(
      join(folder, 'meta/_journal.json'),
      JSON.stringify({
        ...journal,
        entries: journal.entries.slice(0, last + 1),
      }),
    );
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * Moves plans and customers that have no agent into the default agent,
 * keeping each customer on the plan of the same tier. Does nothing on a
 * database that is already past the adoption point or has nothing to adopt.
 */
export async function adoptIntoDefaultAgent(pool: Pool) {
  const legacy = await pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'customers' AND column_name = 'plan'`,
  );
  if (!legacy.rowCount) return { adopted: false };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const orphans = await client.query(
      `SELECT (SELECT count(*) FROM billing_plans WHERE agent_id IS NULL)
            + (SELECT count(*) FROM customers WHERE agent_id IS NULL) AS n`,
    );
    if (Number(orphans.rows[0].n) === 0) {
      await client.query('COMMIT');
      return { adopted: false };
    }
    await client.query(
      `INSERT INTO agents (slug, name, kind) VALUES ($1, 'Default agent', 'other')
       ON CONFLICT (slug) DO NOTHING`,
      [DEFAULT_AGENT_SLUG],
    );
    const agent = await client.query('SELECT id FROM agents WHERE slug = $1', [
      DEFAULT_AGENT_SLUG,
    ]);
    const agentId = agent.rows[0].id;
    await client.query(
      'UPDATE billing_plans SET agent_id = $1 WHERE agent_id IS NULL',
      [agentId],
    );
    await client.query(
      `UPDATE customers c SET agent_id = $1, plan_id = p.id
       FROM billing_plans p
       WHERE c.agent_id IS NULL AND p.agent_id = $1 AND p.tier = c.plan::text`,
      [agentId],
    );
    const stranded = await client.query(
      'SELECT name FROM customers WHERE agent_id IS NULL OR plan_id IS NULL',
    );
    if (stranded.rowCount) {
      throw new Error(
        `No plan to adopt these customers onto: ${stranded.rows.map((r) => r.name).join(', ')}`,
      );
    }
    await client.query('COMMIT');
    return { adopted: true };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function runMigrations(pool: Pool) {
  await migrateTo(pool, ADOPT_AFTER);
  await adoptIntoDefaultAgent(pool);
  await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS });
}

if (require.main === module) {
  // loaded here, not at the top, so tests can import this file with their own database
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PG_DATABASE_URL } = require('../drizzle.config');
  const pool = new Pool({ connectionString: PG_DATABASE_URL });
  runMigrations(pool)
    .then(() => pool.end())
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
