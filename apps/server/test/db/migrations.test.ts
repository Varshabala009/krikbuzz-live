import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { ballColumns } from '../../src/db/queries/balls.js';
import { checksum, loadMigrations, migrate, MigrationError } from '../../src/db/migrate.js';
import type { Migration } from '../../src/db/migrate.js';
import { generateScript } from '../../src/sim/index.js';
import type { ScriptEntry } from '../../src/sim/index.js';
import { freshSchema, PG, pgErrorCode, TEST_DATABASE_URL } from './testDb.js';
import type { TestSchema } from './testDb.js';
import { REAL_TIME_TEST_TIMEOUT_MS } from '../timeouts.js';

// These tests need a real PostgreSQL. Without TEST_DATABASE_URL they are skipped (and reported
// as skipped by vitest), never silently passed.
const describeDb = describe.skipIf(!TEST_DATABASE_URL);

const ALL_TABLES = [
  'ai_calls', 'ai_usage', 'balls', 'chat', 'commentary', 'matches', 'overs', 'prediction_scores',
  'predictions', 'schema_migrations', 'sim_state', 'user_points', 'users',
];

// Each test applies migrations to a real database; with the whole suite sharing one local
// database they can take longer than vitest's 5 s default, and the tests here share a schema.
describeDb('migrations on an empty database', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  let db: TestSchema;
  let migrations: Migration[];
  beforeAll(async () => {
    db = await freshSchema();
    migrations = await loadMigrations();
  });
  afterAll(async () => db?.drop());

  it('apply every file and create every table', async () => {
    const result = await migrate(db.client, migrations);
    expect(result).toEqual({ applied: migrations.map((m) => m.filename), skipped: [] });
    const { rows } = await db.client.query<{ table_name: string }>(
      'SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name', [db.schema],
    );
    expect(rows.map((r) => r.table_name)).toEqual(ALL_TABLES);
  });

  it('are harmless to run twice', async () => {
    const result = await migrate(db.client, migrations);
    expect(result).toEqual({ applied: [], skipped: migrations.map((m) => m.filename) });
    const { rows } = await db.client.query('SELECT count(*)::int AS n FROM schema_migrations');
    expect(rows[0]).toEqual({ n: migrations.length });
  });

  it('seed the demo match exactly once', async () => {
    const { rows } = await db.client.query('SELECT id, title, simulated, max_overs FROM matches');
    expect(rows).toEqual([{ id: 'demo', title: 'Coastal Comets vs Highland Hawks', simulated: true, max_overs: 20 }]);
  });

  it('accept the same files checked out with CRLF line endings', async () => {
    // checksums recomputed from the CRLF text must match the ones recorded from the LF files
    const crlf = migrations.map((m) => {
      const sql = m.sql.replace(/\r?\n/g, '\r\n');
      return { ...m, sql, checksum: checksum(sql) };
    });
    const result = await migrate(db.client, crlf);
    expect(result.applied).toEqual([]);
  });

  it('refuse to run when an applied file has changed', async () => {
    const [first, ...rest] = migrations;
    if (!first) throw new Error('no migrations');
    const edited = { ...first, sql: `${first.sql}\n-- edited`, checksum: 'different' };
    await expect(migrate(db.client, [edited, ...rest])).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' });
  });

  it('refuse to run when an applied file is missing', async () => {
    await expect(migrate(db.client, migrations.slice(1))).rejects.toThrow(MigrationError);
    await expect(migrate(db.client, migrations.slice(1))).rejects.toMatchObject({ code: 'MISSING_FILE' });
  });
});

describeDb('constraints', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  let db: TestSchema;
  let c: pg.Client;
  const entries = generateScript(1).entries;

  beforeAll(async () => {
    db = await freshSchema();
    c = db.client;
    await migrate(c, await loadMigrations());
  });
  afterAll(async () => db?.drop());

  let nextUser = 0;
  async function user(role = 'fan'): Promise<number> {
    nextUser += 1;
    const { rows } = await c.query<{ id: number }>(
      'INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [`fan${nextUser}@example.com`, `Fan ${nextUser}`, 'hash', role],
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error('no user id');
    return id;
  }

  function over(cycle: number, innings: number, overNo: number) {
    return c.query('INSERT INTO overs (match_id, cycle, innings, over) VALUES ($1, $2, $3, $4)', ['demo', cycle, innings, overNo]);
  }

  /** One stored ball with an explicit seq, built from a real script entry through the server's ballColumns mapping. */
  function ball(entry: ScriptEntry, seq: number, cycle = 1, scriptIndex = entry.index) {
    const b = ballColumns({ cycle, seed: 1, nextSeed: 2, entry: { ...entry, index: scriptIndex } });
    return c.query(
      `INSERT INTO balls (match_id, seq, cycle, script_index, innings, over, ball_in_over, legal, striker,
         non_striker, bowler, batter_runs, extra_type, extra_runs, total_runs, bowler_runs, wicket_type,
         player_out, delivery, state)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      ['demo', seq, b.cycle, b.scriptIndex, b.innings, b.over, b.ballInOver, b.legal, b.striker,
        b.nonStriker, b.bowler, b.batterRuns, b.extraType, b.extraRuns, b.totalRuns, b.bowlerRuns,
        b.wicketType, b.playerOut, JSON.stringify(b.delivery), JSON.stringify(b.state)],
    );
  }

  async function prediction(userId: number, cycle: number, innings: number, overNo: number, bucket: string) {
    return c.query<{ id: number }>(
      'INSERT INTO predictions (user_id, match_id, cycle, innings, over, bucket) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [userId, 'demo', cycle, innings, overNo, bucket],
    );
  }

  const e0 = entries[0];
  const e1 = entries[1];
  if (!e0 || !e1) throw new Error('script too short');

  // --- balls ---
  it('stores a real script entry in the balls table', async () => {
    expect(await pgErrorCode(ball(e0, 1))).toBeUndefined();
    const { rows } = await c.query('SELECT delivery, state FROM balls WHERE match_id = $1 AND seq = 1', ['demo']);
    expect(rows[0]).toEqual({ delivery: e0.delivery, state: e0.state });
  });

  it('rejects a duplicate (match_id, seq)', async () => {
    expect(await pgErrorCode(ball(e1, 1, 1, 1))).toBe(PG.UNIQUE);
  });

  it('rejects a second ball for the same script entry, even with a new seq', async () => {
    expect(await pgErrorCode(ball(e0, 2, 1, 0))).toBe(PG.UNIQUE);
  });

  it('rejects a ball whose legal flag disagrees with its extra type', async () => {
    // a wide stored as legal: every other column is consistent, so only that check can fail
    const code = await pgErrorCode(c.query(
      `INSERT INTO balls (match_id, seq, cycle, script_index, innings, over, ball_in_over, legal, striker,
         non_striker, bowler, batter_runs, extra_type, extra_runs, total_runs, bowler_runs, delivery, state)
       VALUES ('demo', 99, 9, 0, 1, 0, 0, true, 'A', 'B', 'X', 0, 'wide', 1, 1, 1, '{"kind":"wide"}', '{}')`,
    ));
    expect(code).toBe(PG.CHECK);
  });

  // --- users ---
  it('rejects role owner', async () => {
    expect(await pgErrorCode(user('owner'))).toBe(PG.CHECK);
  });

  it('rejects the same email in a different case', async () => {
    const insert = (email: string) => c.query(
      'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)', [email, 'Case Test', 'hash'],
    );
    expect(await pgErrorCode(insert('Case@Example.com'))).toBeUndefined();
    expect(await pgErrorCode(insert('case@example.COM'))).toBe(PG.UNIQUE);
  });

  it('rejects an email over 254 characters and a name over 80', async () => {
    const long = `${'a'.repeat(243)}@example.com`; // 255
    expect(await pgErrorCode(c.query('INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)', [long, 'N', 'h']))).toBe(PG.CHECK);
    expect(await pgErrorCode(c.query('INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)', ['ok@example.com', 'n'.repeat(81), 'h']))).toBe(PG.CHECK);
  });

  it('makes a new user a fan by default', async () => {
    const { rows } = await c.query("INSERT INTO users (email, name, password_hash) VALUES ('new@example.com', 'New', 'h') RETURNING role");
    expect(rows[0]).toEqual({ role: 'fan' });
  });

  // --- overs and predictions ---
  it('rejects an overs status outside open, locked, scored, void', async () => {
    expect(await pgErrorCode(c.query("INSERT INTO overs (match_id, cycle, innings, over, status) VALUES ('demo', 1, 1, 7, 'done')"))).toBe(PG.CHECK);
  });

  it('rejects a duplicate overs row', async () => {
    await over(1, 1, 0);
    expect(await pgErrorCode(over(1, 1, 0))).toBe(PG.UNIQUE);
  });

  it('rejects a duplicate prediction for the same fan and over', async () => {
    const fan = await user();
    await over(1, 1, 1);
    expect(await pgErrorCode(prediction(fan, 1, 1, 1, '0-5'))).toBeUndefined();
    expect(await pgErrorCode(prediction(fan, 1, 1, 1, '11+'))).toBe(PG.UNIQUE);
  });

  it("rejects bucket '7-9'", async () => {
    const fan = await user();
    await over(1, 1, 2);
    expect(await pgErrorCode(prediction(fan, 1, 1, 2, '7-9'))).toBe(PG.CHECK);
  });

  it('rejects a prediction for an over row that does not exist', async () => {
    const fan = await user();
    expect(await pgErrorCode(prediction(fan, 1, 1, 19, '0-5'))).toBe(PG.FOREIGN_KEY);
  });

  it('rejects a duplicate score row for one prediction', async () => {
    const fan = await user();
    await over(1, 1, 3);
    const { rows } = await prediction(fan, 1, 1, 3, '6-10');
    const id = rows[0]?.id;
    const score = (points: number) => c.query('INSERT INTO prediction_scores (prediction_id, points) VALUES ($1, $2)', [id, points]);
    expect(await pgErrorCode(score(10))).toBeUndefined();
    expect(await pgErrorCode(score(3))).toBe(PG.UNIQUE);
    expect(await pgErrorCode(c.query('INSERT INTO prediction_scores (prediction_id, points) VALUES ($1, 5)', [id]))).toBe(PG.CHECK);
  });

  it('deleting an over removes its predictions and their scores', async () => {
    const fan = await user();
    await over(2, 1, 0);
    const { rows } = await prediction(fan, 2, 1, 0, '0-5');
    await c.query('INSERT INTO prediction_scores (prediction_id, points) VALUES ($1, 10)', [rows[0]?.id]);
    await c.query("DELETE FROM overs WHERE match_id = 'demo' AND cycle = 2");
    const left = await c.query('SELECT count(*)::int AS n FROM predictions WHERE cycle = 2');
    const scores = await c.query('SELECT count(*)::int AS n FROM prediction_scores WHERE prediction_id = $1', [rows[0]?.id]);
    expect([left.rows[0], scores.rows[0]]).toEqual([{ n: 0 }, { n: 0 }]);
  });

  it('keeps one user_points row per match and fan', async () => {
    const fan = await user();
    await c.query("INSERT INTO user_points (match_id, user_id, points) VALUES ('demo', $1, 10)", [fan]);
    expect(await pgErrorCode(c.query("INSERT INTO user_points (match_id, user_id, points) VALUES ('demo', $1, 3)", [fan]))).toBe(PG.UNIQUE);
  });

  // --- chat and commentary ---
  it('requires chat to carry its cycle, and caps it at 280 characters', async () => {
    const fan = await user();
    expect(await pgErrorCode(c.query("INSERT INTO chat (match_id, user_id, text) VALUES ('demo', $1, 'hi')", [fan]))).toBe(PG.NOT_NULL);
    expect(await pgErrorCode(c.query("INSERT INTO chat (match_id, user_id, cycle, text) VALUES ('demo', $1, 1, 'hi')", [fan]))).toBeUndefined();
    expect(await pgErrorCode(c.query("INSERT INTO chat (match_id, user_id, cycle, text) VALUES ('demo', $1, 1, $2)", [fan, 'x'.repeat(281)]))).toBe(PG.CHECK);
  });

  it('keeps one commentary line per ball, only for a stored ball, from ai or template', async () => {
    const line = (seq: number, source: string) => c.query(
      "INSERT INTO commentary (match_id, seq, text, source) VALUES ('demo', $1, 'Full and straight, defended.', $2)", [seq, source],
    );
    expect(await pgErrorCode(line(1, 'template'))).toBeUndefined();
    expect(await pgErrorCode(line(1, 'ai'))).toBe(PG.UNIQUE);
    expect(await pgErrorCode(line(5000, 'ai'))).toBe(PG.FOREIGN_KEY);
    expect(await pgErrorCode(c.query("DELETE FROM commentary WHERE seq = 1"))).toBeUndefined();
    expect(await pgErrorCode(line(1, 'human'))).toBe(PG.CHECK);
  });

  // --- sim_state and ai_usage ---
  it('stores seeds from 0 to 2147483647 and nothing outside that range', async () => {
    const put = (seed: number) => c.query(
      `INSERT INTO sim_state (match_id, cycle, seed, next_seed) VALUES ('demo', 1, $1, $1)
       ON CONFLICT (match_id) DO UPDATE SET seed = excluded.seed, next_seed = excluded.next_seed`, [seed],
    );
    expect(await pgErrorCode(put(0))).toBeUndefined();
    expect(await pgErrorCode(put(2_147_483_647))).toBeUndefined();
    expect(await pgErrorCode(put(-1))).toBe(PG.CHECK);
    expect(await pgErrorCode(put(2_147_483_648))).toBe(PG.OUT_OF_RANGE);
  });

  it('counts AI usage atomically per hour and kind, on whole UTC hours only', async () => {
    const bump = () => c.query<{ count: number }>(
      `INSERT INTO ai_usage (hour, kind, count) VALUES (date_trunc('hour', now() AT TIME ZONE 'UTC'), 'ask', 1)
       ON CONFLICT (hour, kind) DO UPDATE SET count = ai_usage.count + 1 RETURNING count`,
    );
    expect((await bump()).rows[0]?.count).toBe(1);
    expect((await bump()).rows[0]?.count).toBe(2);
    expect(await pgErrorCode(c.query("INSERT INTO ai_usage (hour, kind) VALUES ('2026-12-25 10:30:00', 'ask')"))).toBe(PG.CHECK);
    expect(await pgErrorCode(c.query("INSERT INTO ai_usage (hour, kind) VALUES ('2026-12-25 10:00:00', 'chat')"))).toBe(PG.CHECK);
  });
});
