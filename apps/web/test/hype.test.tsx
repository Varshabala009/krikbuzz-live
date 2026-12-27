import type { BallDto } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Feed } from '../src/components/Feed.js';
import { hypeLines, WORDINGS } from '../src/lib/hype.js';
import { ball, score } from './helpers.js';

/**
 * Balls with the server's running score, as sent. Tokens: '0'..'6' off the bat, 'W' a wicket,
 * 'wd' a wide (1), 'wd4' a wide that ran 4 more (5), 'nb' a no-ball (1).
 */
function play(tokens: string[], o: { innings?: 1 | 2; cycle?: number; seqFrom?: number; target?: number; striker?: (i: number) => string } = {}): BallDto[] {
  const innings = o.innings ?? 1;
  let runs = 0; let wickets = 0; let legal = 0;
  return tokens.map((t, i) => {
    const wide = t.startsWith('wd');
    const nb = t === 'nb';
    const isW = t === 'W';
    const batterRuns = wide || nb || isW ? 0 : Number(t);
    const totalRuns = wide ? 1 + (t === 'wd4' ? 4 : 0) : nb ? 1 : batterRuns;
    const isLegal = !wide && !nb;
    const over = Math.floor(legal / 6);
    const inOver = legal % 6;
    runs += totalRuns; if (isW) wickets += 1; if (isLegal) legal += 1;
    const req = o.target ? { runsNeeded: o.target - runs, ballsLeft: 120 - legal, rate: null } : null;
    return ball((o.seqFrom ?? 1) + i, {
      cycle: o.cycle ?? 1, innings, over, ballInOver: inOver, legal: isLegal, striker: o.striker?.(i) ?? 'Rao', batterRuns, totalRuns,
      extraType: wide ? 'wide' : nb ? 'noball' : null, extraRuns: totalRuns - batterRuns,
      wicket: isW ? { type: 'bowled', playerOut: 'Rao', newBatter: 'Dev' } : null,
      score: { ...score(runs, legal), innings, wickets, target: o.target ?? null, required: req },
    } as Partial<BallDto>);
  });
}
const rep = (t: string, n: number) => Array<string>(n).fill(t);
const at = (balls: BallDto[], seq: number) => hypeLines(balls).get(seq);

describe('every trigger, with exact numbers', () => {
  it('two wickets within 6 legal balls, counted from the first wicket to the second', () => {
    const h = at(play(['1', 'W', '0', '1', 'W']), 5);
    expect(h?.kind).toBe('two_wickets');
    expect(h?.text).toMatch(/\b4 balls\b/);
    expect(at(play(['W', '1', '1', '1', '1', '1', '1', 'W']), 8)).toBeUndefined(); // 8 legal balls apart
    expect(at(play(['W', 'wd', 'wd', '0', 'W']), 5)?.text).toMatch(/\b3 balls\b/); // wides are not legal balls
  });

  it('three boundaries in a row, then two in a row', () => {
    const b = play(['1', '4', '6', '4']);
    expect(at(b, 3)?.kind).toBe('two_boundaries');
    expect(at(b, 4)?.kind).toBe('three_boundaries');
  });

  it('10 or more off the last 2 balls, extras included, from the server scores', () => {
    const h = at(play(['1', 'wd4', '6']), 3); // 5 from the wide and its runs, then 6
    expect(h).toEqual({ kind: 'ten_off_two', text: expect.stringContaining('11') });
    expect(at(play(['1', 'nb', '6']), 3)).toBeUndefined(); // 7: not enough
  });

  it('a batter reaches 50, and 100', () => {
    const fifty = play([...rep('6', 8), '1', '1']); // 48, then 49, then 50
    expect(at(fifty, 10)).toEqual({ kind: 'milestone', text: expect.stringMatching(/Rao.*50|50.*Rao/) });
    const hundred = play([...rep('6', 16), '2', '1', '1']); // 96, 98, 99, 100
    expect(at(hundred, 19)?.text).toMatch(/100/);
  });

  it('a batter on 20+ at a strike rate of 180+, at most once an over', () => {
    const b = play(['4', '2', '4', '2', '4', '2', '4', '2', '1']); // after 7 balls: 22 from 7
    expect(at(b, 6)).toBeUndefined(); // 18: not yet 20
    expect(at(b, 7)).toEqual({ kind: 'on_fire', text: expect.stringMatching(/22.*7/) });
    expect(at(b, 8)).toBeUndefined(); // same over (balls 7 to 12): not again
    const wides = play(['4', 'wd', '4', '4', '4', '4']); // wides are not balls faced: 20 from 5
    expect(at(wides, 6)?.text ?? '').not.toContain('from 6');
  });

  it('15 or more in this over, once, from the server score', () => {
    const b = play(['4', '2', '4', '2', '4', '1']);
    expect(at(b, 5)).toEqual({ kind: 'big_over', text: expect.stringContaining('16') });
    expect(at(b, 6)).toBeUndefined(); // already said this over
  });

  it('4 dot balls in a row; a wide breaks the run', () => {
    expect(at(play(['1', '0', '0', '0', '0']), 5)?.kind).toBe('dots');
    expect(at(play(['0', '0', 'wd', '0', '0']), 5)).toBeUndefined();
  });

  it('a chase in its last 3 overs uses the server\'s required runs and balls', () => {
    const b = play(rep('1', 102), { innings: 2, target: 140 });
    expect(at(b, 102)).toEqual({ kind: 'tense_chase', text: expect.stringMatching(/38.*18/) });
    expect(at(b, 101)).toBeUndefined(); // 19 balls left: not yet
    const end = play(rep('1', 115), { innings: 2, target: 140 });
    expect(at(end, 115)?.text).toMatch(/25.*5/);
    expect(at(play(rep('1', 102)), 102)).toBeUndefined(); // no chase in innings 1
  });
});

describe('priority, streaks and replay', () => {
  it('at most one line per ball, most important first', () => {
    const b = play(['6', '6', '6']);
    expect(at(b, 3)?.kind).toBe('three_boundaries'); // not two in a row, not 18 off 2
    const m = play([...rep('6', 8), '2']); // 50 from 9 at 555: the milestone, not "on fire"
    expect(at(m, 9)?.kind).toBe('milestone');
    expect([...hypeLines(b).values()].length).toBeLessThanOrEqual(3);
  });

  it('never carries a streak across an innings change or a loop reset', () => {
    const first = play(['1', '4', '4'], { seqFrom: 1 });
    const second = play(['4'], { innings: 2, seqFrom: 4 });
    expect(at([...first, ...second], 4)).toBeUndefined();
    const reset = play(['4'], { cycle: 2, seqFrom: 4 });
    expect(at([...first, ...reset], 4)).toBeUndefined();
    const dotsThenNew = [...play(['0', '0', '0']), ...play(['0'], { innings: 2, seqFrom: 4 })];
    expect(at(dotsThenNew, 4)).toBeUndefined();
  });

  it('shows no line when a number is not exactly known', () => {
    const b = play(['4', '4', '4']);
    expect(at([b[0]!, b[2]!], 3)).toBeUndefined(); // seq 2 missing
    const late = play([...rep('6', 8), '1', '1']).slice(3); // the innings start is not held
    expect(at(late, 10)).toBeUndefined(); // so no milestone: the batter's runs are not known
  });

  it('replay shows the same lines; nearby lines of one kind are worded differently', () => {
    const b = play(['4', '4', '1', '1', '4', '4', '1', 'W', '0', 'W']);
    expect([...hypeLines(b)]).toEqual([...hypeLines(b.map((x) => ({ ...x })))]);
    const twos = [...hypeLines(b).values()].filter((h) => h.kind === 'two_boundaries').map((h) => h.text);
    expect(twos).toHaveLength(2);
    expect(twos[0]).not.toBe(twos[1]); // seq 2 and seq 6 would pick the same wording; the second moves on
  });
});

describe('wording and display', () => {
  it('at least 4 wordings each, with no shot, crowd, pitch, weather or next-ball talk', () => {
    const v = { n: 4, runs: 11, name: 'Rao', mark: 50, balls: 9, need: 18 };
    for (const [kind, forms] of Object.entries(WORDINGS)) {
      expect(forms.length, kind).toBeGreaterThanOrEqual(4);
      for (const f of forms) expect(f(v), kind).not.toMatch(/\b(drive|cut|pull|sweep|cover|crowd|fans|pitch|wicket is|weather|rain|sun|next ball|next over|will)\b/i);
    }
  });

  it('bold amber text with a small icon, under the ball\'s own line, never green, never labelled AI', () => {
    const b = play(['1', '4', '6']);
    b[2] = { ...b[2]!, commentary: { text: 'Saved AI line.', source: 'ai' } };
    const html = renderToStaticMarkup(<Feed balls={b} newestSeq={0} />);
    const row = html.slice(html.indexOf('id="ball-3"'), html.indexOf('</li>', html.indexOf('id="ball-3"')));
    expect(row.indexOf('Saved AI line.')).toBeLessThan(row.indexOf('data-hype'));
    expect(row).toMatch(/<p class="mt-1 flex items-center gap-1\.5 font-bold text-boundary text-(sm|base)" data-hype="two_boundaries"><svg/);
    expect(row.slice(row.indexOf('data-hype') - 80, row.indexOf('data-hype'))).not.toContain('accent'); // green is only for live, selected and main buttons
    // a hype line under an older, quiet row too
    const older = renderToStaticMarkup(<Feed balls={[...b, play(['1', '4', '6', '0'])[3]!]} newestSeq={0} />);
    const r3 = older.slice(older.indexOf('id="ball-3"'), older.indexOf('</li>', older.indexOf('id="ball-3"')));
    expect(r3).toMatch(/class="mt-1 flex items-center gap-1\.5 font-bold text-boundary text-sm" data-hype="two_boundaries"/);
    const hype = row.slice(row.indexOf('data-hype'));
    expect(hype).not.toMatch(/\bAI\b/);
  });
});
