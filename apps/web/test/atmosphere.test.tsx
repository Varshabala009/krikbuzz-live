import { readFileSync } from 'node:fs';
import type { MyPredictionDto } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecentForm } from '../src/components/PredictPanel.js';
import { ScoreHeader } from '../src/components/ScoreHeader.js';
import { recentForm } from '../src/lib/pickCard.js';
import { ball, score } from './helpers.js';

const header = (b: ReturnType<typeof ball>, newestSeq: number) => renderToStaticMarkup(
  <ScoreHeader title="Coastal Comets vs Highland Hawks" score={score(10)} balls={[b]} live={null} newestSeq={newestSeq} connection="live" confirmedAt={0} offline={false} />,
);
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

describe('SIX, FOUR and OUT moments on the scoreboard', () => {
  it('shows the moment for the ball that just arrived live, beside the score and not over it, with no taps', () => {
    const six = header(ball(7, { batterRuns: 6 }), 7);
    expect(six).toMatch(/<span aria-hidden="true" class="moment pointer-events-none[^"]*" data-moment="six">SIX<\/span>/);
    expect(header(ball(7, { batterRuns: 4 }), 7)).toContain('>FOUR</span>');
    expect(header(ball(7, { wicket: { kind: 'bowled', playerOut: 'X', newBatter: 'Y' } } as never), 7)).toContain('>OUT</span>');
    // inside the score row's flex line, after the score itself: not positioned over anything
    expect(six.indexOf('data-moment')).toBeGreaterThan(six.indexOf('runs for'));
    expect(six).not.toMatch(/class="moment[^"]*\b(absolute|fixed)\b/);
  });

  it('none on replayed balls (not the newest live one) or on other balls', () => {
    expect(header(ball(7, { batterRuns: 6 }), 0)).not.toContain('data-moment');
    expect(header(ball(7, { batterRuns: 1 }), 7)).not.toContain('data-moment');
  });

  it('lasts under 1.5 s, ends invisible, and is hidden under reduced motion', () => {
    const ms = Number(/\.moment \{ animation: moment (\d+)ms ease-out forwards; \}/.exec(css)?.[1]);
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThan(1500);
    expect(css.split(/\r?\n/).find((l) => l.startsWith('@keyframes moment '))).toMatch(/100% \{ opacity: 0; \} \}$/);
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\.moment \{ display: none; \}/);
  });
});

const pick = (id: number, status: MyPredictionDto['status'], points: number | null, overRuns: number | null = 8): MyPredictionDto => ({ id, cycle: 1, innings: 1, over: id, bucket: '6-10', status, overRuns, points });

describe('prediction form: last 5 results and accuracy from saved picks', () => {
  // newest first, as the server returns them
  const picks = [pick(9, 'pending', null, null), pick(8, 'live', null, null), pick(7, 'scored', 10), pick(6, 'void', null, 3), pick(5, 'scored', 3), pick(4, 'scored', 0), pick(3, 'scored', 10), pick(2, 'scored', 0), pick(1, 'scored', 10)];

  it('only finished picks, newest first; accuracy = right range ÷ scored picks, void left out', () => {
    const f = recentForm(picks);
    expect(f.last5.map((r) => r.result)).toEqual(['exact', 'void', 'near', 'miss', 'exact']);
    expect(f.last5[0]).toMatchObject({ id: 7, label: 'Inn 1, over 8', overRuns: 8, points: 10 });
    expect(f).toMatchObject({ scored: 6, exact: 3, accuracy: 50 });
  });

  it('renders the results and the accuracy; nothing at all before the first finished pick', () => {
    const out = renderToStaticMarkup(<RecentForm picks={picks} />);
    expect(out).toContain('Your last 5 results');
    expect(out.match(/<li /g)).toHaveLength(5);
    expect(out).toContain('Accuracy: <span class="font-semibold text-primary">50%</span>, the right range in 3 of 6 scored picks.');
    expect(renderToStaticMarkup(<RecentForm picks={[pick(1, 'pending', null, null)]} />)).toBe('');
    expect(renderToStaticMarkup(<RecentForm picks={[pick(1, 'void', null, 2)]} />)).toContain('No scored picks yet');
  });

  it('the selected range has a short press animation, which reduced motion turns off', () => {
    expect(css).toMatch(/\.pick-selected \{ animation: pick-select 220ms ease-out; \}/);
    const panel = readFileSync(new URL('../src/components/PredictPanel.tsx', import.meta.url), 'utf8');
    expect(panel).toContain("selected ? 'pick-selected border-accent");
  });
});
