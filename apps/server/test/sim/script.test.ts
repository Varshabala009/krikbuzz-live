import { describe, expect, it } from 'vitest';
import { createMatch, MAX_WICKETS, nextState, startInnings } from '@krikbuzz/shared';
import type { MatchState, PlayerId } from '@krikbuzz/shared';
import {
  avoidWinOnLastWicket, BOWLER_QUOTA, firstOverWindowStart, generateScript, isBoundary, MAX_SEED,
  openersOf, OUTCOME_WEIGHTS, SimulatorError, TEAMS,
} from '../../src/sim/index.js';
import type { Outcome, Script, ScriptEntry } from '../../src/sim/index.js';
import { CPU_HEAVY_TEST_TIMEOUT_MS } from '../timeouts.js';

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const scripts: Script[] = SEEDS.map(generateScript);
const inningsOf = (s: Script, innings: 1 | 2) => s.entries.filter((e) => e.innings === innings);

describe('teams', () => {
  it('has 22 unique names, 11 per side, 5 bowlers each from their own side', () => {
    const all = TEAMS.flatMap((t) => t.players);
    expect(all).toHaveLength(22);
    expect(new Set(all).size).toBe(22);
    for (const t of TEAMS) {
      expect(t.players).toHaveLength(11);
      expect(t.bowlers).toHaveLength(5);
      for (const b of t.bowlers) expect(t.players).toContain(b);
    }
  });
});

describe('generateScript', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  it('gives an identical script for the same seed', () => {
    expect(generateScript(42)).toEqual(generateScript(42));
  });

  it('gives different scripts for different seeds', () => {
    expect(generateScript(42).entries).not.toEqual(generateScript(43).entries);
  });

  it.each([-1, 1.5, MAX_SEED + 1, Number.NaN])('rejects seed %s', (seed) => {
    expect(() => generateScript(seed)).toThrow(SimulatorError);
  });

  it('accepts the smallest and largest seed', () => {
    expect(generateScript(0).entries.length).toBeGreaterThan(0);
    expect(generateScript(MAX_SEED).entries.length).toBeGreaterThan(0);
  });

  it('numbers entries 0, 1, 2, ... in order', () => {
    for (const s of scripts) expect(s.entries.map((e) => e.index)).toEqual(s.entries.map((_, i) => i));
  });

  it('replays through the engine for 200 seeds, ending exactly where the list says', () => {
    for (const s of scripts) {
      let state: MatchState = createMatch({ maxOvers: s.maxOvers, openers: openersOf(s.batting[0]) });
      for (const e of s.entries) {
        if (e.innings === 2 && state.current.innings === 1) {
          expect(state.status).toBe('innings_complete');
          state = startInnings(state, openersOf(s.batting[1]));
        }
        expect([e.innings, e.over, e.ballInOver, e.striker, e.nonStriker]).toEqual([
          state.current.innings, state.current.over, state.current.ballInOver, state.current.striker, state.current.nonStriker,
        ]);
        state = nextState(state, e.delivery);
        expect(state).toEqual(e.state);
      }
      expect(state.status).toBe('match_complete');
      const lastOfFirst = inningsOf(s, 1).at(-1);
      expect(lastOfFirst?.state.status).toBe('innings_complete');
      expect(inningsOf(s, 2).length).toBeGreaterThan(0);
    }
  });

  it('is never longer than 300 deliveries', () => {
    for (const s of scripts) expect(s.entries.length).toBeLessThanOrEqual(300);
  });

  it('always has a wicket and a boundary in innings 1', () => {
    for (const s of scripts) {
      const first = inningsOf(s, 1);
      expect(first.some((e) => e.delivery.wicket !== null)).toBe(true);
      expect(first.some((e) => isBoundary(e.delivery))).toBe(true);
    }
  });
});

describe('bowler rules', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  it('one bowler per over, from the bowling side; none twice in a row; none over 4 overs', () => {
    for (const s of scripts) {
      for (const innings of [1, 2] as const) {
        const bowlingSide = s.batting[innings === 1 ? 1 : 0];
        const byOver = new Map<number, Set<PlayerId>>();
        for (const e of inningsOf(s, innings)) {
          expect(bowlingSide.bowlers).toContain(e.delivery.bowler);
          byOver.set(e.over, (byOver.get(e.over) ?? new Set()).add(e.delivery.bowler));
        }
        const order = [...byOver.keys()].sort((a, b) => a - b).map((over) => {
          const bowlers = [...(byOver.get(over) ?? [])];
          expect(bowlers).toHaveLength(1);
          return bowlers[0];
        });
        for (let i = 1; i < order.length; i++) expect(order[i]).not.toBe(order[i - 1]);
        const counts = new Map<PlayerId | undefined, number>();
        for (const b of order) counts.set(b, (counts.get(b) ?? 0) + 1);
        for (const n of counts.values()) expect(n).toBeLessThanOrEqual(BOWLER_QUOTA);
      }
    }
  });
});

describe('batter rules', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  it('no dismissed batter returns, at most 11 bat, and the next in the order comes in', () => {
    for (const s of scripts) {
      for (const innings of [1, 2] as const) {
        const side = s.batting[innings - 1];
        if (side === undefined) throw new Error('missing side');
        const dismissed = new Set<PlayerId>();
        const batted = new Set<PlayerId>();
        let wickets = 0;
        for (const e of inningsOf(s, innings)) {
          for (const p of [e.striker, e.nonStriker]) {
            expect(dismissed.has(p)).toBe(false);
            expect(side.players).toContain(p);
            batted.add(p);
          }
          const w = e.delivery.wicket;
          if (w) {
            dismissed.add(w.playerOut);
            wickets += 1;
            expect(w.newBatter).toBe(wickets === MAX_WICKETS ? null : side.players[wickets + 1]);
          }
        }
        expect(batted.size).toBeLessThanOrEqual(11);
      }
    }
  });
});

describe('rule 4: never the target and the 10th wicket on the same ball', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  it('holds for every script', () => {
    for (const s of scripts) {
      for (const e of s.entries) {
        expect(e.state.endReason === 'target_reached' && e.state.current.wickets === MAX_WICKETS).toBe(false);
      }
    }
  });

  it('removes the wicket and keeps the runs when a delivery would do both', () => {
    const base = generateScript(7).entries.find((e) => e.innings === 2)?.state;
    if (!base) throw new Error('no innings 2');
    const chasing: MatchState = {
      ...base,
      target: 151,
      status: 'in_progress',
      current: { ...base.current, runs: 150, wickets: 9, freeHit: false },
    };
    const { striker } = chasing.current;
    const stumpedOffWide = { kind: 'wide' as const, runs: 0, bowler: 'X', wicket: { kind: 'stumped' as const, playerOut: striker, newBatter: null } };
    expect(avoidWinOnLastWicket(chasing, stumpedOffWide)).toEqual({ ...stumpedOffWide, wicket: null });
    // a wicket that does not reach the target is kept
    const caught = { kind: 'bat' as const, runs: 0, bowler: 'X', wicket: { kind: 'caught' as const, playerOut: striker, newBatter: null } };
    expect(avoidWinOnLastWicket(chasing, caught)).toBe(caught);
  });
});

describe('outcome mix over 200 scripts', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  function outcomeOf(e: ScriptEntry): Outcome {
    const d = e.delivery;
    if (d.wicket) return 'wicket';
    if (d.kind === 'wide') return 'wide';
    if (d.kind === 'noball') return 'noball';
    if (d.kind === 'bye' || d.kind === 'legbye') return 'byeOrLegbye';
    const byRuns: Record<number, Outcome> = { 0: 'dot', 1: 'single', 2: 'two', 3: 'three', 4: 'four', 6: 'six' };
    const o = byRuns[d.runs];
    if (!o) throw new Error(`unexpected bat runs ${d.runs}`);
    return o;
  }

  it('is within 2 percentage points of each weight', () => {
    const counts = new Map<Outcome, number>();
    let total = 0;
    for (const s of scripts) {
      for (const e of s.entries) {
        const o = outcomeOf(e);
        counts.set(o, (counts.get(o) ?? 0) + 1);
        total += 1;
      }
    }
    const weightSum = Object.values(OUTCOME_WEIGHTS).reduce((a, b) => a + b, 0);
    for (const [outcome, weight] of Object.entries(OUTCOME_WEIGHTS) as [Outcome, number][]) {
      const share = (counts.get(outcome) ?? 0) / total;
      expect(Math.abs(share - weight / weightSum), outcome).toBeLessThan(0.02);
    }
  });
});

describe('firstOverWindowStart', () => {
  it('points at the first delivery of the second-to-last over, leaving at least one full over', () => {
    for (const s of scripts) {
      for (const innings of [1, 2] as const) {
        const idx = firstOverWindowStart(s, innings);
        const ofInnings = inningsOf(s, innings);
        const lastOver = ofInnings.at(-1)?.over ?? -1;
        const e = s.entries[idx];
        expect(e?.innings).toBe(innings);
        expect(e?.over).toBe(lastOver - 1);
        const before = s.entries[idx - 1];
        if (before && before.innings === innings) expect(before.over).toBeLessThan(lastOver - 1);
        const legalAfter = ofInnings.filter((x) => x.index >= idx && x.state.current.innings === innings)
          .filter((x) => x.delivery.kind !== 'wide' && x.delivery.kind !== 'noball').length;
        expect(legalAfter).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('opens at the innings\' first delivery when the innings lasts only one over', () => {
    const shortScript = {
      entries: [
        { index: 0, innings: 1 as const, over: 0 }, { index: 1, innings: 1 as const, over: 0 },
        { index: 2, innings: 2 as const, over: 0 }, { index: 3, innings: 2 as const, over: 1 },
        { index: 4, innings: 2 as const, over: 2 },
      ],
    };
    expect(firstOverWindowStart(shortScript, 1)).toBe(0);
    expect(firstOverWindowStart(shortScript, 2)).toBe(3);
  });
});
