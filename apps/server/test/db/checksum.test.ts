import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checksum, loadMigrations, MigrationError } from '../../src/db/migrate.js';

describe('checksum', () => {
  it('is the same for CRLF and LF line endings', () => {
    expect(checksum('SELECT 1;\r\nSELECT 2;\r\n')).toBe(checksum('SELECT 1;\nSELECT 2;\n'));
  });

  it('is the same for every real migration file checked out with CRLF', async () => {
    for (const m of await loadMigrations()) {
      expect(checksum(m.sql.replace(/\r?\n/g, '\r\n')), m.filename).toBe(m.checksum);
    }
  });

  it('changes when the SQL changes', () => {
    expect(checksum('SELECT 1;\n')).not.toBe(checksum('SELECT 2;\n'));
  });
});

describe('loadMigrations', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('finds the seven numbered files in order', async () => {
    expect((await loadMigrations()).map((m) => m.filename)).toEqual([
      '0001_users_and_matches.sql',
      '0002_balls_and_overs.sql',
      '0003_predictions.sql',
      '0004_chat_and_commentary.sql',
      '0005_sim_state_and_ai_usage.sql',
      '0006_seed_demo_match.sql',
      '0007_ai_calls_and_live_lines.sql',
    ]);
  });

  it('uses no Postgres extensions', async () => {
    for (const m of await loadMigrations()) {
      const statements = m.sql.replace(/--.*$/gm, '').toUpperCase(); // comments may mention them
      expect(statements, m.filename).not.toMatch(/CREATE\s+EXTENSION|CITEXT|PGCRYPTO|GEN_RANDOM_UUID/);
    }
  });

  it('rejects a file that is not named like 0001_name.sql', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kb-mig-'));
    await writeFile(join(dir, 'add users.sql'), 'SELECT 1;');
    await expect(loadMigrations(dir)).rejects.toThrow(MigrationError);
  });
});
