import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BallRow } from '../src/components/BallRow.js';
import { ScoreHeader } from '../src/components/ScoreHeader.js';
import { ThisOver } from '../src/components/ThisOver.js';
import { currentBowler, eventOf, teamsOf, thisOver } from '../src/lib/overView.js';
import { ball, score } from './helpers.js';

const W = { type: 'bowled' as const, playerOut: 'A Batter', newBatter: null };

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
    expect(teamsOf('Demo')).toBeNull();
  });
});

describe('visual pieces', () => {
  it('header: both teams, target, need, required rate, batters and bowler, all from the server score', () => {
    const s = score(120, 100, { innings: 2, target: 150, required: { runsNeeded: 30, ballsLeft: 20, rate: 9 }, striker: 'S One', nonStriker: 'N Two' });
    const out = renderToStaticMarkup(<ScoreHeader title="Coastal Comets vs Highland Hawks" score={s} balls={[ball(1)]} newestSeq={0} connection="live" confirmedAt={0} offline={false} />);
    for (const text of ['Coastal Comets', 'Highland Hawks', '150', '30 from 20', '9.00', 'S One', 'N Two', 'C Bowler', '120/0']) expect(out).toContain(text);
  });

  it('header flashes only for a new boundary or wicket', () => {
    const six = ball(3, { batterRuns: 6 });
    const html = (newest: number) => renderToStaticMarkup(<ScoreHeader title="A vs B" score={score(10)} balls={[six]} newestSeq={newest} connection="live" confirmedAt={0} offline={false} />);
    expect(html(3)).toContain('flash-boundary');
    expect(html(2)).not.toContain('flash-');
  });

  it('event cards for four, six and wicket; a quiet source tag, never TEMPLATE', () => {
    const four = renderToStaticMarkup(<BallRow ball={ball(1, { batterRuns: 4 })} isNew={false} commentary={{ text: 'Cracked away.', source: 'template' }} />);
    expect(four).toContain('FOUR');
    expect(four).toContain('border-boundary');
    expect(four).not.toContain('TEMPLATE');
    expect(four).toContain('· auto');
    expect(renderToStaticMarkup(<BallRow ball={ball(1, { batterRuns: 6 })} isNew />)).toContain('flash-boundary');
    expect(renderToStaticMarkup(<BallRow ball={ball(1, { wicket: W })} isNew={false} />)).toContain('border-wicket');
  });

  it('this-over chips are at least 44 px', () => {
    const out = renderToStaticMarkup(<ThisOver balls={[ball(1), ball(2, { batterRuns: 4 })]} />);
    expect(out).toContain('This over · 1');
    expect(out.match(/h-11 min-w-11/g)).toHaveLength(2);
  });
});
