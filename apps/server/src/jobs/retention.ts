import type { Pool } from '../db/pool.js';
import { currentCycle, cyclesOf, DELETE_ORDER, deleteBatch } from '../db/queries/retention.js';
import type { CycleInfo, RetentionTable } from '../db/queries/retention.js';

// design-spec §4 retention: keep every cycle that ended in the last 60 minutes, and always at
// least the last 3; never the current cycle or one with an over still open or locked. Batches
// of 1,000 rows, each its own transaction, every 10 minutes and once at startup.

export interface RetentionRules {
  keepMinutes: number;
  keepCycles: number;
  batchSize: number;
}

export const RETENTION_RULES: RetentionRules = { keepMinutes: 60, keepCycles: 3, batchSize: 1000 };
export const RETENTION_INTERVAL_MS = 10 * 60 * 1000;

/**
 * The cycles that may be deleted. Pure, so the rules are tested on their own. `cycles` may be
 * in any order; the result is oldest first.
 */
export function cyclesToDelete(cycles: readonly CycleInfo[], current: number | null, now: Date, rules: RetentionRules = RETENTION_RULES): number[] {
  if (current === null) return [];
  const newestFirst = [...cycles].sort((a, b) => b.cycle - a.cycle);
  // the last N cycles up to the current one (which counts as one of them, even before its first
  // ball). A cycle ahead of it, such as the next cycle's first over opened early, does not count.
  const keepByCount = new Set(newestFirst.filter((c) => c.cycle <= current && (c.lastActivity !== null || c.cycle === current)).slice(0, rules.keepCycles).map((c) => c.cycle));
  const cutoff = now.getTime() - rules.keepMinutes * 60_000;
  return newestFirst
    .filter((c) => c.cycle < current) // never the current cycle, nor one ahead of it (next cycle's first over)
    .filter((c) => !keepByCount.has(c.cycle))
    .filter((c) => c.lastActivity === null || c.lastActivity.getTime() < cutoff)
    .filter((c) => !c.hasLiveOver)
    .map((c) => c.cycle)
    .sort((a, b) => a - b);
}

export type RetentionReport = { matchId: string; cycles: number[]; deleted: Record<RetentionTable, number> };

/** One pass over every match. Each batch is a separate statement; a failure stops the pass, and the next pass carries on. */
export async function runRetention(pool: Pool, now: Date = new Date(), rules: RetentionRules = RETENTION_RULES): Promise<RetentionReport[]> {
  const { rows: matches } = await pool.query<{ id: string }>('SELECT id FROM matches ORDER BY id');
  const reports: RetentionReport[] = [];
  for (const { id } of matches) {
    const cycles = cyclesToDelete(await cyclesOf(pool, id), await currentCycle(pool, id), now, rules);
    const deleted = Object.fromEntries(DELETE_ORDER.map((t) => [t, 0])) as Record<RetentionTable, number>;
    for (const cycle of cycles) {
      for (const table of DELETE_ORDER) {
        for (;;) {
          const n = await deleteBatch(pool, table, id, cycle, rules.batchSize);
          deleted[table] += n;
          if (n < rules.batchSize) break;
        }
      }
    }
    reports.push({ matchId: id, cycles, deleted });
  }
  return reports;
}

/** Runs once at start, then every interval; never two passes at once; failures are logged, not thrown. */
export class RetentionJob {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;

  constructor(private readonly opts: {
    pool: Pool;
    intervalMs?: number;
    rules?: RetentionRules;
    log?: (message: string, detail?: unknown) => void;
  }) {}

  start(): void {
    if (this.timer) return;
    void this.runOnce();
    this.timer = setInterval(() => void this.runOnce(), this.opts.intervalMs ?? RETENTION_INTERVAL_MS);
    this.timer.unref?.();
  }

  /** A pass now, unless one is already running (then that one is awaited). */
  runOnce(): Promise<void> {
    this.running ??= (async () => {
      try {
        for (const r of await runRetention(this.opts.pool, new Date(), this.opts.rules)) {
          if (r.cycles.length > 0) this.opts.log?.(`retention: deleted cycles ${r.cycles.join(', ')} of ${r.matchId}`, r.deleted);
        }
      } catch (error) {
        this.opts.log?.('retention pass failed; the next pass will retry', error);
      }
    })().finally(() => { this.running = null; });
    return this.running;
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }
}
