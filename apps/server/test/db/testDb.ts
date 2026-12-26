import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadMigrations, migrate } from '../../src/db/migrate.js';

// The database tests read TEST_DATABASE_URL from the environment or from the root .env.
// Each test gets its own freshly created schema, dropped afterwards, so the tests need
// no CREATEDB permission and never touch other data.

const ROOT_ENV = fileURLToPath(new URL('../../../../.env', import.meta.url));
if (process.env.TEST_DATABASE_URL === undefined && existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

/**
 * The same database URL with search_path set to one schema, through libpq's `options`
 * parameter. Anything given this URL (a Client, a Pool, startServer) works inside that schema.
 */
export function urlForSchema(schema: string): string {
  if (!TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set');
  const sep = TEST_DATABASE_URL.includes('?') ? '&' : '?';
  return `${TEST_DATABASE_URL}${sep}options=${encodeURIComponent(`-c search_path=${schema}`)}`;
}

function newSchemaName(): string {
  // generated here, never from input, so it is safe to put into SQL as an identifier
  return `kb_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
}

export interface TestSchema {
  client: pg.Client;
  schema: string;
  drop(): Promise<void>;
}

/** An empty schema and one client inside it. */
export async function freshSchema(): Promise<TestSchema> {
  const schema = newSchemaName();
  const client = new pg.Client({ connectionString: urlForSchema(schema) });
  await client.connect();
  await client.query(`CREATE SCHEMA ${schema}`);
  return {
    client,
    schema,
    async drop() {
      await client.query(`DROP SCHEMA ${schema} CASCADE`);
      await client.end();
    },
  };
}

export interface TestDatabase {
  schema: string;
  url: string;
  pool: pg.Pool;
  /** ends every pool made with newPool(), then drops the schema */
  drop(): Promise<void>;
  /** another pool on the same schema (a "restarted process") */
  newPool(): pg.Pool;
}

/** A schema with every migration applied, and a pool inside it. */
export async function freshDatabase(options: { migrated?: boolean } = {}): Promise<TestDatabase> {
  const admin = await freshSchema();
  if (options.migrated ?? true) await migrate(admin.client, await loadMigrations());
  const url = urlForSchema(admin.schema);
  const pools: pg.Pool[] = [];
  const newPool = () => {
    const p = new pg.Pool({ connectionString: url, max: 4 });
    pools.push(p);
    return p;
  };
  const pool = newPool();
  return {
    schema: admin.schema,
    url,
    pool,
    newPool,
    async drop() {
      await Promise.all(pools.map((p) => p.end().catch(() => undefined)));
      await admin.drop();
    },
  };
}

/** The Postgres error code a statement fails with, or undefined if it succeeds. */
export async function pgErrorCode(query: Promise<unknown>): Promise<string | undefined> {
  try {
    await query;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

/** Postgres SQLSTATE codes used in the tests. */
export const PG = {
  UNIQUE: '23505',
  CHECK: '23514',
  FOREIGN_KEY: '23503',
  NOT_NULL: '23502',
  OUT_OF_RANGE: '22003',
} as const;
