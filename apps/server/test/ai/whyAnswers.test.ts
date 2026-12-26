import { describe, expect, it } from 'vitest';
import { momentum, pressure, sinceLastWicket } from '../../src/ai/ask/answers.js';
import type { AskBall } from '../../src/ai/ask/answers.js';
import { classifyByCode, parseClassification, REFUSE_FUTURE, REFUSE_OUTSIDE } from '../../src/ai/ask/intents.js';
import { answerFor, PLAYERS } from '../../src/ai/ask/ask.js';

/**
 * Hand-built balls, so every number below is worked out by hand. A token is one delivery:
 * '0'..'6' off the bat, 'W' bowled (0 runs), 'wd' a wide (1 run, not legal).
 */
function innings(n: 1 | 2, tokens: string[], opts: { striker?: (i: number) => string; current?: [string, string]; status?: string; seqFrom?: number } = {}): AskBall[] {
  let legal = 0;
  return tokens.map((t, i) => {
    const wide = t === 'wd';
    const wicket = t === 'W';
    const runs = wide || wicket ? 0 : Number(t);
    const over = Math.floor(legal / 6);
    const ballInOver = legal % 6;
    if (!wide) legal += 1;
    const striker = opts.striker?.(i) ?? 'Rohan Pillai';
    return {
      seq: (opts.seqFrom ?? 1) + i, innings: n, over, ball_in_over: ballInOver, legal: !wide,
      striker, non_striker: 'Ishaan Rao', bowler: 'Omkar Hegde', batter_runs: runs, total_runs: wide ? 1 : runs,
      player_out: wicket ? striker : null,
      delivery: { kind: wide ? 'wide' : 'bat', runs: 0, bowler: 'Omkar Hegde', wicket: wicket ? { kind: 'bowled', playerOut: striker, newBatter: 'Dev Malhotra' } : null },
      state: { status: opts.status ?? 'in_progress', current: { innings: n, striker: opts.current?.[0] ?? 'Rohan Pillai', nonStriker: opts.current?.[1] ?? 'Ishaan Rao' } },
    } as unknown as AskBall;
  });
}
const rep = (t: string, k: number) => Array<string>(k).fill(t);

describe('"Why did the momentum change?"', () => {
  // 6 early balls (left out), then the 12 before: eleven 1s, a wide, a 1 = 13 runs;
  // then the last 12: 4 0 0 4 W 0 4 0 0 4 0 0 = 16 runs and 1 wicket
  const balls = innings(1, [...rep('1', 6), ...rep('1', 11), 'wd', '1', '4', '0', '0', '4', 'W', '0', '4', '0', '0', '4', '0', '0']);

  it('compares runs and wickets in the last 12 legal balls with the 12 before, with exact numbers', () => {
    const a = momentum(balls);
    expect(a.answer).toBe(
      'In innings 1, the last 12 legal balls went for 16 runs and 1 wicket (8.00 an over). '
      + 'The 12 before went for 13 runs and 0 wickets (6.50 an over). '
      + 'So 3 runs more came, and 1 wicket more fell. The stored balls show what changed, not why.',
    );
    expect(a.computation).toMatch(/wide or no-ball counts with the legal ball after it/);
    // evidence: the boundaries and the wicket of those 24 legal balls, all real seqs
    expect(a.evidence.map((e) => e.text)).toEqual([
      'Omkar Hegde to Rohan Pillai: 4 runs', 'Omkar Hegde to Rohan Pillai: 4 runs', 'Omkar Hegde to Rohan Pillai: OUT (Rohan Pillai, bowled)',
      'Omkar Hegde to Rohan Pillai: 4 runs', 'Omkar Hegde to Rohan Pillai: 4 runs',
    ]);
  });

  it('says plainly when there are too few balls, and counts only this innings', () => {
    expect(momentum(innings(1, rep('1', 20))).answer).toBe('Too few balls to compare yet: innings 1 has 20 legal balls, and the comparison needs 24 (the last 12 and the 12 before).');
    const second = [...balls, ...innings(2, ['1', 'wd', '4', '0', '6'], { seqFrom: 100 })];
    const a = momentum(second);
    expect(a.answer).toMatch(/^Too few balls to compare yet: innings 2 has 4 legal balls/);
    expect(a.evidence.length).toBe(5);
  });

  it('never names a cause', () => {
    for (const a of [momentum(balls), sinceLastWicket(balls), pressure(innings(1, rep('1', 20)))]) {
      expect(a.answer).not.toMatch(/\bbecause\b|\bdue to\b|\bthanks to\b|\bnerves?\b|\bconfiden/i);
    }
  });
});

describe('"What changed after the last wicket?"', () => {
  it('run rate before and after it, exact', () => {
    // 10 singles, then W (11 legal balls, 10 runs), then 4 6 0 1 1 2 = 14 from 6
    const a = sinceLastWicket(innings(1, [...rep('1', 10), 'W', '4', '6', '0', '1', '1', '2']));
    expect(a.answer).toBe(
      'The last wicket was Rohan Pillai at Inn 1, 1.5. Up to and including that ball: 10 runs from 11 legal balls, 5.45 an over. '
      + 'Since then: 14 runs from 6 legal balls, 14.00 an over. The stored balls show what changed, not why.',
    );
    expect(a.evidence[0]?.text).toBe('Omkar Hegde to Rohan Pillai: OUT (Rohan Pillai, bowled)');
    expect(a.evidence).toHaveLength(7);
  });

  it('too few balls after it, none after it, and no wicket at all', () => {
    expect(sinceLastWicket(innings(1, ['1', 'W', '4', 'wd', '1'])).answer).toBe(
      'The last wicket was Rohan Pillai at Inn 1, 0.2. Up to and including that ball: 1 run from 2 legal balls, 3.00 an over. '
      + 'Since then: 6 runs from 2 legal balls, 18.00 an over. That is only 2 legal balls, too few for the rate to mean much.',
    );
    expect(sinceLastWicket(innings(1, ['1', 'W'])).answer).toMatch(/No legal ball has been bowled since, so there is nothing to compare yet\.$/);
    expect(sinceLastWicket(innings(1, ['1', '2'])).answer).toBe('No wicket has fallen in innings 1 yet.');
  });
});

describe('"Which batter is under pressure?"', () => {
  // A = Rohan Pillai faces 1 0 0 0 4 0 0 1 and a wide; B = Ishaan Rao faces 1 1 2 0 1 1
  const A = 'Rohan Pillai';
  const B = 'Ishaan Rao';
  const tokens = ['1', '0', '0', 'wd', '0', '4', '0', '0', '1', '1', '1', '2', '0', '1', '1'];
  const who = (i: number) => (i < 9 ? A : B);

  it('compares strike rate and dot balls of the two current batters, and states the rule', () => {
    const a = pressure(innings(1, tokens, { striker: who, current: [A, B] }));
    expect(a.answer).toBe(
      'By this rule, Rohan Pillai is under more pressure (lower strike rate). '
      + 'Rohan Pillai 6 from 8 balls (strike rate 75.0, 5 dot balls); Ishaan Rao 6 from 6 balls (strike rate 100.0, 1 dot ball). '
      + 'This is a rule about scoring, not about how they feel.',
    );
    expect(a.computation).toMatch(/^Rule: the batter with the lower strike rate .* more dot balls\. Each needs at least 6 balls faced\./);
    expect(a.evidence.length).toBeGreaterThan(0);
  });

  it('equal strike rates fall back to dot balls; equal everything says neither', () => {
    // A: 2 0 0 2 2 2 (8 from 6, 2 dots); B: 1 1 2 1 2 1 (8 from 6, 0 dots)
    const tie = pressure(innings(1, ['2', '0', '0', '2', '2', '2', '1', '1', '2', '1', '2', '1'], { striker: (i) => (i < 6 ? A : B), current: [A, B] }));
    expect(tie.answer).toMatch(/^By this rule, Rohan Pillai is under more pressure \(same strike rate, more dot balls\)\./);
    const same = pressure(innings(1, [...rep('1', 6), ...rep('1', 6)], { striker: (i) => (i < 6 ? A : B), current: [A, B] }));
    expect(same.answer).toMatch(/^By this rule neither is under more pressure: same strike rate and same dot balls\./);
  });

  it('says plainly when a batter has faced too few balls, or no innings is in progress', () => {
    const a = pressure(innings(1, ['1', '0', '4', '1', '1', '1', '1', '0'], { striker: (i) => (i < 7 ? A : B), current: [A, B] }));
    expect(a.answer).toBe(
      'Too few balls to say: Ishaan Rao has faced 1 ball, and the rule needs at least 6 each. '
      + 'Rohan Pillai 9 from 7 balls (strike rate 128.6, 1 dot ball); Ishaan Rao 0 from 1 ball (strike rate 0.0, 1 dot ball).',
    );
    expect(pressure(innings(1, rep('1', 10), { status: 'innings_complete' })).answer).toBe('No innings is in progress right now, so there are no current batters to compare.');
  });
});

describe('the new questions are matched by code; refusals still come first', () => {
  it.each([
    ['Why did the momentum change?', 'momentum'],
    ['Has the momentum shifted?', 'momentum'],
    ['What changed after the last wicket?', 'since_wicket'],
    ['How has scoring been since the last wicket?', 'since_wicket'],
    ['Which batter is under pressure?', 'pressure'],
    ['Is either batsman struggling?', 'pressure'],
  ])('%s → %s', (q, kind) => {
    expect(classifyByCode(q, PLAYERS)).toEqual({ type: 'intent', intent: { kind } });
  });

  it.each([
    ['Will the momentum change?', REFUSE_FUTURE],
    ['Which batter is going to be under pressure next over?', REFUSE_FUTURE],
    ['Who will win after the last wicket?', REFUSE_FUTURE],
    ['Did the momentum change in the IPL final?', REFUSE_OUTSIDE],
  ])('refuses %s', (q, message) => {
    expect(classifyByCode(q, PLAYERS)).toEqual({ type: 'refuse', message });
  });

  it('the model may pick them, but supplies no number; the answer is computed', () => {
    const c = parseClassification('{"intent":"pressure","player":null,"over":null,"answer":"Rao, strike rate 12"}', PLAYERS);
    expect(c).toEqual({ type: 'intent', intent: { kind: 'pressure' } });
    const balls = innings(1, rep('1', 20));
    expect(answerFor({ kind: 'momentum' }, balls).answer).not.toContain('12 legal balls went for');
  });
});
