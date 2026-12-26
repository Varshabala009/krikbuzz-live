import pg from 'pg';
import { DatabaseEnv } from '../env.js';
import { loadMigrations, migrate } from './migrate.js';
import { pgConfigFromEnv } from './pool.js';

// `npm run migrate`: applies pending migrations to DATABASE_URL (the server also applies them
// at startup unless MIGRATE_ON_START=false). Reads DATABASE_URL, DATABASE_SSL and DATABASE_CA_CERT from the
// environment; locally `npm run migrate` lets Node read .env first (--env-file-if-exists).

const parsed = DatabaseEnv.safeParse(process.env);
if (!parsed.success) {
  // never print the value: it holds the database password
  console.error(`Invalid environment: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  process.exit(1);
}

// the same settings as the app pool, apart from the pool size
const { connectionString, ssl } = pgConfigFromEnv(parsed.data);
const client = new pg.Client({ connectionString, ssl });
try {
  await client.connect();
  const result = await migrate(client, await loadMigrations());
  console.log(`migrations applied: ${result.applied.length} (${result.applied.join(', ') || 'none'}); already applied: ${result.skipped.length}`);
} catch (error) {
  console.error('migration failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}
