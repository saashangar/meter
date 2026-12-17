import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { join } from 'path';
import { Pool } from 'pg';

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await migrate(drizzle(pool), {
    migrationsFolder: join(process.cwd(), 'src/modules/drizzle/migrations'),
  });
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
