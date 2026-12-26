import { describe, expect, it } from 'vitest';
import { createMatch } from '@krikbuzz/shared';
import type { InningsState, PlayerId } from '@krikbuzz/shared';
import {
  BOWLER_QUOTA, chooseBowler, generateScript, MAX_EXTRAS_PER_INNINGS, mulberry32, SCRIPT_MAX_OVERS, TEAMS,
} from '../../src/sim/index.js';
import { buildDelivery, pickOutcome } from '../../src/sim/outcomes.js';

const innings0 = (overrides: Partial<InningsState> = {}): InningsState => ({
  ...createMatch({ openers: { striker: 'A', nonStriker: 'B' } }).current,
  ...overrides,
});

describe('chooseBowler on its own', () => {
  it('always completes 20 overs with 5 bowlers: exactly 4 each, never twice in a row (1000 seeds)', () => {
    const bowlers = TEAMS[0].bowlers;
    for (let seed = 1; seed <= 1000; seed++) {
      const rand = mulberry32(seed);
      const overs = new Map<PlayerId, number>();
      let last: PlayerId | null = null;
      for (let over = 0; over < SCRIPT_MAX_OVERS; over++) {
        const b = chooseBowler(rand, bowlers, overs, last);
        expect(b).not.toBe(last);
        overs.set(b, (overs.get(b) ?? 0) + 1);
        last = b;
      }
      expect([...overs.values()]).toEqual(Array(5).fill(BOWLER_QUOTA));
    }
  });

  it('throws rather than break a rule when nobody is eligible', () => {
    const full = new Map<PlayerId, number>([['P', 4], ['Q', 0]]);
    // P has no overs left and Q bowled the last over
    expect(() => chooseBowler(mulberry32(1), ['P', 'Q'], full, 'Q')).toThrow(/no eligible bowler/);
  });
});

describe('free hit in the generator', () => {
  it('never draws a wicket on a free hit; a "wicket" outcome becomes a dot ball', () => {
    const rand = mulberry32(5);
    const ctx = { state: innings0({ freeHit: true }), bowler: 'X', nextBatter: 'C', allowExtras: true };
    let dots = 0;
    for (let i = 0; i < 20_000; i++) {
      expect(pickOutcome(rand, ctx)).not.toBe('wicket');
      const d = buildDelivery(rand, ctx);
      expect(d.wicket).toBeNull();
      if (d.kind === 'bat' && d.runs === 0) dots += 1;
    }
    // dot (35) plus converted wickets (4) out of 101
    expect(dots / 20_000).toBeCloseTo(39 / 101, 1);
  });
});

describe('extras cap (keeps every script at 300 deliveries or fewer)', () => {
  it('draws no wides or no-balls once the innings quota is used', () => {
    const rand = mulberry32(9);
    const ctx = { state: innings0(), bowler: 'X', nextBatter: 'C', allowExtras: false };
    for (let i = 0; i < 20_000; i++) {
      const { kind } = buildDelivery(rand, ctx);
      expect(kind === 'wide' || kind === 'noball').toBe(false);
    }
  });

  it('no innings in 200 scripts has more than 30 wides and no-balls', () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const innings of [1, 2] as const) {
        const extras = generateScript(seed).entries
          .filter((e) => e.innings === innings && (e.delivery.kind === 'wide' || e.delivery.kind === 'noball'));
        expect(extras.length).toBeLessThanOrEqual(MAX_EXTRAS_PER_INNINGS);
      }
    }
  });
});
