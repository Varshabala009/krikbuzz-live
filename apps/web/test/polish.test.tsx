import { readFileSync } from 'node:fs';
import type { BallDto } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BallRow, ROW_HOVER } from '../src/components/BallRow.js';
import { Feed } from '../src/components/Feed.js';
import { LeaderboardTable } from '../src/components/LeaderboardPanel.js';
import { ScoreHeader } from '../src/components/ScoreHeader.js';
import { addLine, lineFor } from '../src/lib/commentary.js';
import { overSummary } from '../src/lib/overSummary.js';
import { WATCH_REFRESH_MS, watchCount, watchingText } from '../src/lib/watching.js';
import { ball, score } from './helpers.js';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const src = (f: string) => readFileSync(new URL(`../src/components/${f}`, import.meta.url), 'utf8');

/**
 * A run of balls in one innings, from the server's own running totals (what the page is sent).
 * Each over here is 6 legal balls; `perBall` gives each ball's runs and wicket.
 */
function overs(perOver: [number, number][][], opts: { firstSeq?: number; innings?: 1 | 2 } = {}): BallDto[] {
  const out: BallDto[] = [];
  let runs = 0; let wickets = 0; let seq = opts.firstSeq ?? 1;
  perOver.forEach((balls, over) => balls.forEach(([r, w], i) => {
    runs += r; wickets += w;
    out.push(ball(seq++, { innings: opts.innings ?? 1, over, ballInOver: i, legal: true, batterRuns: r, score: { ...score(runs, over * 6 + i + 1), wickets, innings: opts.innings ?? 1 } }));
  }));
  return out;
}
const o = (...runs: number[]): [number, number][] => runs.map((r) => (r < 0 ? [0, 1] : [r, 0]));

describe('over-end line, made by code from the sent scores', () => {
  // over 1: 4 runs; over 2: 11 runs and a wicket (W = -1)
  const balls = overs([o(1, 0, 1, 1, 0, 1), o(4, 6, -1, 0, 1, 0)]);

  it('"11 runs, 1 wicket. Up from 4 last over." and the first over without a comparison', () => {
    expect(overSummary(balls, 11)).toBe('11 runs, 1 wicket. Up from 4 last over.');
    expect(overSummary(balls, 5)).toBe('4 runs.');
    expect(overSummary(overs([o(4, 4, 4, 0, 0, 0), o(1, 1, 0, 0, 0, 0)]), 11)).toBe('2 runs. Down from 12 last over.');
    expect(overSummary(overs([o(1, 1, 1, 0, 0, 0), o(0, 3, 0, 0, 0, 0)]), 11)).toBe('3 runs. Same as last over.');
    expect(overSummary(balls, 4)).toBeNull(); // not the end of an over
  });

  it('leaves the comparison out when the last over is not fully loaded, and the line out when this one is not', () => {
    const three = overs([o(1, 0, 1, 1, 0, 1), o(4, 6, -1, 0, 1, 0), o(0, 0, 2, 0, 0, 0)]);
    const partial = three.slice(7); // the last over only partly held: its end is held, its start is not
    expect(overSummary(partial, partial.length - 1)).toBe('2 runs.');
    const gap = three.filter((b) => b.seq !== 15); // a ball of this over is missing
    expect(overSummary(gap, gap.length - 1)).toBeNull();
    expect(overSummary(three.slice(12), 5)).toBeNull(); // the end of the over before is not held
  });

  it('is shown in the over-end row with no AI label', () => {
    const html = renderToStaticMarkup(<Feed balls={balls} newestSeq={0} />);
    expect(html).toMatch(/data-over-summary="[^"]*">11 runs, 1 wicket\. Up from 4 last over\.<\/span>/);
    expect(html).not.toMatch(/data-over-summary[^<]*<[^>]*>(Live AI|AI)/);
    const row = html.slice(html.indexOf('data-over-summary'), html.indexOf('</li>', html.indexOf('data-over-summary')));
    expect(row).not.toMatch(/\bAI\b/);
  });
});

describe('hover, focus and pressed states', () => {
  it('each feed row has its own hover and lift; events use their own colours; the list itself has none', () => {
    const plain = renderToStaticMarkup(<BallRow ball={ball(1)} isNew={false} />);
    const six = renderToStaticMarkup(<BallRow ball={ball(2, { batterRuns: 6 })} isNew={false} />);
    const out = renderToStaticMarkup(<BallRow ball={ball(3, { wicket: { kind: 'bowled', playerOut: 'X', newBatter: 'Y' } } as never)} isNew={false} />);
    const four = renderToStaticMarkup(<BallRow ball={ball(4, { batterRuns: 4 })} isNew={false} />);
    expect(plain).toContain('hover:bg-raised/70');
    expect(six).toContain('hover:bg-boundary/15');
    expect(out).toContain('hover:bg-wicket/16');
    expect(four).toContain('hover:bg-four/15');
    for (const h of [plain, six, out, four]) expect(h).toContain(ROW_HOVER);
    for (const h of [plain, six, out, four]) expect(h, 'no green in feed rows').not.toMatch(/\b(bg|text|border)-accent/);
    expect(ROW_HOVER).toContain('motion-safe:hover:-translate-y-px'); // the lift is off under reduced motion
    expect(ROW_HOVER).not.toMatch(/\b(p|m|h|w|border)-/); // transform and colour only: no layout shift
    const feed = renderToStaticMarkup(<Feed balls={[ball(1)]} newestSeq={0} />);
    expect(feed.match(/<ol [^>]*>/)?.[0]).not.toContain('hover:');
  });

  it('the side panels hover per item, never the whole panel; a selected pick differs from a hovered one', () => {
    const predict = src('PredictPanel.tsx');
    // selected is green; hovering an unselected one only shades it, never green
    expect(predict).toContain("selected ? 'pick-selected border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface hover:bg-raised active:bg-page'");
    expect(src('ChatPanel.tsx')).toContain('<li key={m.id} className="px-4 py-2 transition-colors hover:bg-raised">');
    for (const f of ['PredictPanel.tsx', 'ChatPanel.tsx', 'AskPanel.tsx', 'LeaderboardPanel.tsx']) expect(src(f), f).not.toMatch(/hover:[a-z-]*accent/);
    expect(src('LeaderboardPanel.tsx')).toMatch(/<tr key=\{r\.userId\} className=\{`[^`]*hover:bg-raised/);
    expect(src('AskPanel.tsx')).toMatch(/text-left transition-colors hover:bg-surface active:bg-page/);
    for (const f of ['PredictPanel.tsx', 'ChatPanel.tsx', 'AskPanel.tsx', 'LeaderboardPanel.tsx']) {
      // the panel's outer element has no hover
      expect(src(f).match(/return \(\s*<div className="([^"]*)"/)?.[1] ?? '', f).not.toContain('hover:');
    }
  });

  it('buttons get a pressed state; hover only on devices that can hover; focus ring kept; reduced motion respected', () => {
    expect(css).toMatch(/@media \(hover: hover\) \{\s*button:not\(:disabled\):hover \{ filter: brightness\(1\.08\); \}/);
    expect(css).toContain('button:not(:disabled):active { filter: brightness(0.9); }');
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*button:not\(:disabled\):active \{ transform: translateY\(1px\); \}/);
    expect(css).toContain(':focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }');
  });
});

describe('commentary after a reconnect: no duplicate lines', () => {
  it('the same line sent again (replay plus live message) is still one line per ball, and the feed shows it once', () => {
    let lines = addLine(new Map(), 5, { text: 'Four through the gap.', source: 'ai' });
    lines = addLine(lines, 5, { text: 'Four through the gap.', source: 'ai' });
    expect(lines.size).toBe(1);
    const replayed = ball(5, { batterRuns: 4, commentary: { text: 'Four through the gap.', source: 'ai' } });
    expect(lineFor(replayed, lines)?.text).toBe('Four through the gap.');
    const html = renderToStaticMarkup(<Feed balls={[ball(4), replayed]} newestSeq={0} lines={lines} />);
    expect(html.split('Four through the gap.').length - 1).toBe(1);
  });
});

describe('"N watching" from the server', () => {
  it('reads the count now and every 15 s, only while the tab is visible', async () => {
    let visible = true;
    let onVis: () => void = () => undefined;
    const timers = new Map<number, () => void>();
    let next = 1;
    const fetchCount = vi.fn(async () => 3);
    const counts: (number | null)[] = [];
    const stop = watchCount({
      fetchCount, isVisible: () => visible, onVisibility: (fn) => { onVis = fn; return () => undefined; },
      setInterval: (fn, ms) => { expect(ms).toBe(WATCH_REFRESH_MS); timers.set(next, fn); return next++; },
      clearInterval: (id) => timers.delete(id as number), onCount: (n) => counts.push(n),
    });
    await Promise.resolve(); await Promise.resolve();
    expect(fetchCount).toHaveBeenCalledTimes(1);
    expect(counts).toEqual([3]);
    [...timers.values()][0]!();
    expect(fetchCount).toHaveBeenCalledTimes(2);
    visible = false; onVis();
    expect(timers.size).toBe(0); // hidden: no more reads
    visible = true; onVis();
    expect(fetchCount).toHaveBeenCalledTimes(3); // visible again: read at once, then every 15 s
    stop();
    expect(timers.size).toBe(0);
  });

  it('shows the real count beside the status, and nothing (but the same space) before it arrives; no invented number', () => {
    expect(watchingText(1)).toBe('1 watching');
    expect(watchingText(undefined)).toBeNull();
    expect(watchingText(-1)).toBeNull();
    const head = (watching: number | null) => renderToStaticMarkup(<ScoreHeader title="A vs B" score={score(5)} balls={[]} live={null} newestSeq={0} connection="live" confirmedAt={0} offline={false} watching={watching} />);
    expect(head(12)).toContain('12 watching');
    expect(head(null)).not.toMatch(/\d+ watching/);
    expect(head(null)).toContain('min-w-[11ch]');
  });
});

describe('empty states, with nothing invented', () => {
  it('Board with one fan invites friends; with two or more, no invitation; only the real rows are listed', () => {
    const one = renderToStaticMarkup(<LeaderboardTable rows={[{ rank: 1, userId: 7, name: 'Asha', points: 10 }]} myUserId={7} />);
    expect(one).toContain('Share the link to challenge friends.');
    expect(one).toContain('Only you so far.');
    expect(one.match(/<tr /g)).toHaveLength(2); // the header row and Asha: nobody else
    const other = renderToStaticMarkup(<LeaderboardTable rows={[{ rank: 1, userId: 7, name: 'Asha', points: 10 }]} myUserId={null} />);
    expect(other).toContain('Only one fan so far.');
    const two = renderToStaticMarkup(<LeaderboardTable rows={[{ rank: 1, userId: 7, name: 'Asha', points: 10 }, { rank: 2, userId: 8, name: 'Ravi', points: 3 }]} myUserId={7} />);
    expect(two).not.toContain('Share the link');
  });

  it('chat with no messages: "Be the first to talk about this over", and no sample messages', () => {
    const chat = src('ChatPanel.tsx');
    expect(chat).toContain('<EmptyState title="Be the first to talk about this over">');
    const empty = chat.slice(chat.indexOf('messages.length === 0'), chat.indexOf('</EmptyState>'));
    expect(empty).not.toMatch(/\{m\.|name:|userId/);
  });
});
