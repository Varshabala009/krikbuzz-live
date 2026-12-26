import type { LiveDto } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BallRow } from '../src/components/BallRow.js';
import { Feed } from '../src/components/Feed.js';
import { ScoreHeader } from '../src/components/ScoreHeader.js';
import { OverChips } from '../src/components/ThisOver.js';
import { liveFor, parseLive } from '../src/lib/live.js';
import { animateSeqFor, currentBowler, eventOf, teamsOf, thisOver } from '../src/lib/overView.js';
import { lockedProgress, lockText } from '../src/lib/pickCard.js';
import { ball, score } from './helpers.js';

const W = { type: 'bowled' as const, playerOut: 'A Batter', newBatter: null };
const liveAt = (seq: number, over: number, legalBalls: number, runs = 5): LiveDto => ({ seq, innings: 1, over: { over, runs, legalBalls }, partnership: { runs: 23, balls: 15 } });
const header = (extra: Partial<Parameters<typeof ScoreHeader>[0]>) => renderToStaticMarkup(
  <ScoreHeader title="Coastal Comets vs Highland Hawks" score={score(10)} balls={[ball(1)]} live={null} newestSeq={0} connection="live" confirmedAt={0} offline={false} {...extra} />,
);

describe('over view (labels only, never sums)', () => {
  it('picks the balls of the latest over, extras included, and says when it is complete', () => {
    const balls = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ball(n));
    const wide = ball(9, { over: 1, ballInOver: 2, legal: false, extras: { wides: 1, noBalls: 0, byes: 0, legByes: 0 } });
    const over = thisOver([...balls, wide]);
    expect(over?.number).toBe(2);
    expect(over?.balls.map((b) => b.seq)).toEqual([7, 8, 9]);
    expect(over?.complete).toBe(false);
    expect(thisOver(balls.slice(0, 6))?.complete).toBe(true);
    expect(thisOver([])).toBeNull();
  });

  it('names the bowler only while an over is in progress', () => {
    expect(currentBowler([ball(1)])).toBe('C Bowler');
    expect(currentBowler([1, 2, 3, 4, 5, 6].map((n) => ball(n)))).toBeNull();
  });

  it('marks wickets, sixes (also off a no-ball) and fours', () => {
    expect(eventOf(ball(1, { wicket: W }))).toBe('wicket');
    expect(eventOf(ball(1, { batterRuns: 6, legal: false, extras: { wides: 0, noBalls: 1, byes: 0, legByes: 0 } }))).toBe('six');
    expect(eventOf(ball(1, { batterRuns: 4 }))).toBe('four');
    expect(eventOf(ball(1))).toBeNull();
    expect(teamsOf('Coastal Comets vs Highland Hawks')).toEqual(['Coastal Comets', 'Highland Hawks']);
  });
});

describe('server totals (never stale, never summed here)', () => {
  it('reads live totals from a commentary message, and uses them only for the ball shown', () => {
    const live = liveAt(7, 1, 1);
    expect(parseLive({ type: 'commentary', seq: 7, text: 'x', source: 'ai', live })).toEqual(live);
    expect(parseLive({ type: 'commentary', seq: 7, text: 'x', source: 'ai' })).toBeNull();
    expect(parseLive({ type: 'commentary', seq: 7, live: { seq: 'x' } })).toBeNull();
    expect(liveFor(ball(7), live)).toBe(live);
    expect(liveFor(ball(8), live)).toBeNull();
  });

  it('lock text comes from the latest ball and the server count of legal balls', () => {
    const target = { cycle: 1, innings: 1 as const, over: 1 };
    expect(lockText(target, ball(3), liveAt(3, 0, 3))).toBe('Locks when over 2 starts, 3 balls left');
    expect(lockText(target, ball(3), null)).toBe('Locks when over 2 starts');
    expect(lockText(target, ball(6), liveAt(6, 0, 6))).toBe('Locks with the next ball, the first of over 2');
    expect(lockText({ ...target, innings: 2, over: 0 }, ball(6, { score: score(6, 6, { status: 'innings_complete' }) }), null)).toBe('Locks when innings 2 starts');
  });

  it('a locked pick shows the server over total only for its own over', () => {
    const pick = { cycle: 1, innings: 1 as const, over: 0 };
    expect(lockedProgress(pick, ball(3), liveAt(3, 0, 3, 7))).toEqual({ runs: 7, legalBalls: 3 });
    expect(lockedProgress({ ...pick, over: 1 }, ball(3), liveAt(3, 0, 3))).toBeNull();
  });
});

describe('scoreboard rows', () => {
  it('row 1-3: both teams, innings, simulated tag, score, CRR, batters, bowler and the server partnership', () => {
    const out = header({ live: liveAt(1, 0, 1) });
    for (const text of ['Coastal Comets', 'Highland Hawks', 'Innings 1', 'Simulated match', '10/0', 'CRR', 'A Batter', 'B Batter', 'C Bowler', 'Partnership', '23 (15)']) expect(out).toContain(text);
    expect(header({ live: null })).not.toContain('23 (15)'); // never a guess or an old value
    expect(header({ live: null })).toContain('Partnership <span class="tabular text-primary">…</span>');
  });

  it('innings 2: target, RRR and "Need X from Y balls"', () => {
    const s = score(120, 100, { innings: 2, target: 150, required: { runsNeeded: 30, ballsLeft: 20, rate: 9 } });
    const out = header({ score: s });
    for (const text of ['Target', '150', 'RRR', '9.00', 'Need 30 from 20 balls']) expect(out).toContain(text);
  });

  it('after an over ends: no bowler named yet; at the innings break: no batters', () => {
    const six = [1, 2, 3, 4, 5, 6].map((n) => ball(n));
    expect(header({ balls: six })).toContain('bowler not named yet');
    expect(header({ score: score(10, 10, { status: 'innings_complete', target: 11 }) })).toContain('Innings break: target 11');
  });

  it('row 4: this over as chips, a dot as •', () => {
    const out = renderToStaticMarkup(<OverChips balls={[ball(1, { batterRuns: 0, totalRuns: 0 }), ball(2, { batterRuns: 4 }), ball(3, { wicket: W })]} />);
    expect(out).toContain('This over');
    expect(out).toContain('•');
    expect(out).toContain('>4<');
    expect(out).toContain('>W<');
  });

  it('highlights only the ball allowed to animate: wicket strong, boundary smaller, others soft', () => {
    expect(header({ balls: [ball(3, { wicket: W })], newestSeq: 3 })).toContain('flash-wicket');
    expect(header({ balls: [ball(3, { batterRuns: 6 })], newestSeq: 3 })).toContain('flash-boundary');
    expect(header({ balls: [ball(3)], newestSeq: 3 })).toContain('score-change');
    expect(header({ balls: [ball(3, { wicket: W })], newestSeq: 0 })).not.toMatch(/flash-|score-change/);
  });
});

describe('feed rows', () => {
  it('bowler to batter once, then the line; only fallback lines are tagged Auto; event cards', () => {
    const ai = renderToStaticMarkup(<BallRow ball={ball(1, { batterRuns: 4 })} isNew={false} commentary={{ text: 'Cracked away.', source: 'ai' }} />);
    // once on screen (the screen-reader sentence is separate, and the visible copy is aria-hidden)
    const visible = ai.replace(/<span class="sr-only">[^<]*<\/span>/g, '');
    expect(visible.match(/C Bowler to A Batter/g)?.length).toBe(1);
    expect(ai).toContain('Cracked away.');
    expect(ai).toContain('FOUR');
    expect(ai).not.toContain('Auto');
    // a line that already names both: the names are not repeated above it
    const named = renderToStaticMarkup(<BallRow ball={ball(1)} isNew={false} commentary={{ text: 'C Bowler to A Batter, 1 run.', source: 'ai' }} />)
      .replace(/<span class="sr-only">[^<]*<\/span>/g, '');
    expect(named.match(/C Bowler to A Batter/g)?.length).toBe(1);
    const auto = renderToStaticMarkup(<BallRow ball={ball(1)} isNew={false} commentary={{ text: 'Single.', source: 'template' }} />);
    expect(auto).toContain('>Auto<');
    expect(renderToStaticMarkup(<BallRow ball={ball(1, { wicket: W })} isNew />)).toContain('flash-wicket');
  });

  it('no score on every ball: it appears once, in the end-of-over summary', () => {
    const balls = [1, 2, 3, 4, 5, 6, 7].map((n) => ball(n));
    const out = renderToStaticMarkup(<Feed balls={balls} newestSeq={0} />);
    expect(out.match(/End of over/g)).toHaveLength(1);
    expect(out).toContain('End of over 1');
    expect(out.match(/after 0\./g)).toBeNull();
  });
});

describe('catch-up notice', () => {
  it('uses the real counts and says when balls could not be recovered', async () => {
    const { catchUpText } = await import('../src/components/CatchUpCard.js');
    expect(catchUpText({ recovered: 14, missing: 0, at: 1 })).toBe('Caught up: 14 balls recovered, none missing.');
    expect(catchUpText({ recovered: 1, missing: 2, at: 1 })).toBe("Caught up: 1 ball recovered, 2 balls could not be recovered (removed by the server's cleanup).");
    expect(catchUpText({ recovered: 0, missing: 0, at: 1 })).toBe('Back live: no balls were bowled while you were away.');
  });
});

describe('Ask: the working under each answer', () => {
  it('always shows how it was worked out; loaded source balls are buttons, others plain', async () => {
    const { AnswerCard, EXAMPLES } = await import('../src/components/AskPanel.js');
    const reply = {
      answer: 'Top scorer: A (12 from 8).', kind: 'answer' as const, intent: 'top_scorer', scope: 'This loop, innings 1.',
      computation: 'Runs off the bat per batter.', classifiedBy: 'code' as const,
      evidence: [{ seq: 4, label: '0.4', text: 'FOUR' }, { seq: 9, label: '1.3', text: 'SIX' }],
    };
    const out = renderToStaticMarkup(<AnswerCard exchange={{ question: 'Who is the top scorer?', reply }} onJump={() => undefined} isLoaded={(s) => s === 4} />);
    expect(out).toContain('How this was worked out');
    expect(out).not.toContain('<details'); // shown, not hidden behind a toggle
    expect(out).toContain('Runs off the bat per batter.');
    expect(out.match(/<button/g)).toHaveLength(1);
    expect(out).toContain('Show ball 0.4 in the feed');
    expect(out).toContain('(not loaded in the feed)');
    expect(EXAMPLES).toHaveLength(3);
  });
});

describe('useful empty states', () => {
  it('the empty leaderboard explains how to get on it and offers the prediction card', async () => {
    const { EmptyState } = await import('../src/components/States.js');
    const out = renderToStaticMarkup(<EmptyState title="No points yet" action={{ label: 'Make a pick', onClick: () => undefined }}>Fans get on the board by predicting.</EmptyState>);
    expect(out).toContain('Make a pick');
    expect(out).toContain('min-h-11');
  });
});

describe('no animation during replay', () => {
  it('only a single ball arriving while live may animate', () => {
    expect(animateSeqFor([ball(5)], true)).toBe(5);
    expect(animateSeqFor([ball(5)], false)).toBe(0);
    expect(animateSeqFor([ball(4), ball(5)], true)).toBe(0);
  });
});

describe('Live AI tag', () => {
  it('only on lines written live; saved AI lines and templates do not get it', () => {
    const live = renderToStaticMarkup(<BallRow ball={ball(1, { batterRuns: 6 })} isNew={false} commentary={{ text: 'Huge.', source: 'ai', writtenLive: true }} />);
    expect(live).toContain('>Live AI<');
    expect(live).not.toContain('>Auto<');
    const saved = renderToStaticMarkup(<BallRow ball={ball(1)} isNew={false} commentary={{ text: 'Single.', source: 'ai' }} />);
    expect(saved).not.toContain('Live AI');
  });

  it('keeps the flag from the socket message', async () => {
    const { parseCommentary } = await import('../src/lib/commentary.js');
    expect(parseCommentary({ type: 'commentary', seq: 3, text: 'x', source: 'ai', writtenLive: true })).toEqual({ seq: 3, text: 'x', source: 'ai', writtenLive: true });
    expect(parseCommentary({ type: 'commentary', seq: 3, text: 'x', source: 'ai', writtenLive: 'yes' })).toEqual({ seq: 3, text: 'x', source: 'ai' });
  });
});
