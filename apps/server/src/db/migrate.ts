import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClientBase } from 'pg';

// A tiny migration runner: numbered .sql files, applied in name order, each in its own
// transaction together with its schema_migrations row. Safe to run twice.

/** src/db/migrations, found the same way from src/db (tests) and dist/db (built). */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../../src/db/migrations/', import.meta.url));

/** Any fixed number; two processes migrating at once queue on this advisory lock. */
const MIGRATION_LOCK_KEY = 727_001;

const FILENAME = /^\d{4}_[a-z0-9_]+\.sql$/;

export type MigrationErrorCode = 'BAD_FILENAME' | 'CHECKSUM_MISMATCH' | 'MISSING_FILE';

export class MigrationError extends Error {
  readonly code: MigrationErrorCode;

  constructor(code: MigrationErrorCode, message: string) {
    super(message);
    this.name = 'MigrationError';
    this.code = code;
  }
}

export interface Migration {
  filename: string;
  sql: string;
  checksum: string;
}

export interface MigrateResult {
  applied: string[];
  skipped: string[];
}

/** sha256 of the file after CRLF becomes LF, so a Windows checkout and a Linux deploy agree. */
export function checksum(sql: string): string {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

export async function loadMigrations(dir: string = MIGRATIONS_DIR): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const migrations: Migration[] = [];
  for (const filename of files) {
    if (!FILENAME.test(filename)) {
      throw new MigrationError('BAD_FILENAME', `${filename} must look like 0001_name.sql`);
    }
    const sql = await readFile(join(dir, filename), 'utf8');
    migrations.push({ filename, sql, checksum: checksum(sql) });
  }
  return migrations;
}

/**
 * Applies every migration not yet recorded. Refuses to run if an applied file has changed
 * or disappeared: an applied migration is never edited; a new one is added instead.
 * Takes one client (not a pool) because the advisory lock belongs to the session.
 */
export async function migrate(client: ClientBase, migrations: readonly Migration[]): Promise<MigrateResult> {
  await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename   text        PRIMARY KEY,
        checksum   text        NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    const { rows } = await client.query<{ filename: string; checksum: string }>(
      'SELECT filename, checksum FROM schema_migrations',
    );
    const applied = new Map(rows.map((r) => [r.filename, r.checksum]));
    checkAppliedFiles(applied, migrations);

    const result: MigrateResult = { applied: [], skipped: [] };
    for (const m of migrations) {
      if (applied.has(m.filename)) {
        result.skipped.push(m.filename);
        continue;
      }
      await applyOne(client, m);
      result.applied.push(m.filename);
    }
    return result;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
  }
}

function checkAppliedFiles(applied: ReadonlyMap<string, string>, migrations: readonly Migration[]): void {
  const byName = new Map(migrations.map((m) => [m.filename, m]));
  for (const [filename, recorded] of applied) {
    const file = byName.get(filename);
    if (file === undefined) {
      throw new MigrationError('MISSING_FILE', `${filename} was applied but its file is missing`);
    }
    if (file.checksum !== recorded) {
      throw new MigrationError('CHECKSUM_MISMATCH', `${filename} changed after it was applied; add a new migration instead`);
    }
  }
}

async function applyOne(client: ClientBase, m: Migration): Promise<void> {
  await client.query('BEGIN');
  try {
    // no parameters, so pg sends it as a simple query and a file may hold several statements
    await client.query(m.sql);
    await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [m.filename, m.checksum]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
