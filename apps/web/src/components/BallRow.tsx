import type { BallDto, CommentaryDto } from '@krikbuzz/shared';
import { describeBall, labelOf, outcomeOf, resultWords } from '../lib/ballText.js';
import type { OutcomeKind } from '../lib/ballText.js';
import { eventOf } from '../lib/overView.js';
import type { Hype } from '../lib/hype.js';
import { Zap } from 'lucide-react';

export const CHIP: Record<OutcomeKind, string> = {
  wicket: 'bg-wicket text-on-accent',
  boundary: 'bg-boundary text-on-accent',
  extra: 'border border-info text-info',
  runs: 'bg-raised text-primary',
  dot: 'bg-raised text-muted',
};

const CARD = {
  wicket: { box: 'border-l-4 border-l-wicket bg-wicket/10', hover: 'hover:bg-wicket/12 hover:ring-1 hover:ring-inset hover:ring-wicket/50', word: 'WICKET', wordClass: 'text-wicket', flash: 'flash-wicket' },
  six: { box: 'border-l-4 border-l-boundary bg-boundary/10', hover: 'hover:bg-boundary/15 hover:ring-1 hover:ring-inset hover:ring-boundary/50', word: 'SIX', wordClass: 'text-boundary', flash: 'flash-boundary-soft' },
  four: { box: 'border-l-4 border-l-boundary bg-boundary/5', hover: 'hover:bg-boundary/12 hover:ring-1 hover:ring-inset hover:ring-boundary/40', word: 'FOUR', wordClass: 'text-boundary', flash: 'flash-boundary-soft' },
} as const;
/** each row's own hover (devices that can hover only): a soft background and a 1 px lift, by
 *  transform so nothing below moves; the lift is off under reduced motion */
export const ROW_HOVER = 'transition-[background-color,transform] duration-150 motion-safe:hover:-translate-y-px';
/** tint strengths are capped so every text colour keeps 4.5:1 on page and surface (measured) */
const PLAIN_HOVER = 'hover:bg-raised/70';

/**
 * One delivery: over.ball, a result chip, bowler to batter once, then one commentary line.
 * Fours, sixes and wickets are event cards. Only fallback lines are marked ("Auto"); the feed
 * header says once that the rest is AI commentary. The meaning is always in words too.
 */
export function BallRow({ ball, isNew, commentary = null, hype = null }: { ball: BallDto; isNew: boolean; commentary?: CommentaryDto | null; hype?: Hype | null }) {
  const outcome = outcomeOf(ball);
  const event = eventOf(ball);
  const card = event ? CARD[event] : null;
  // "bowler to batter" once: many saved lines already open with both names, so then the line is it
  const named = commentary !== null && commentary.text.includes(ball.bowler) && commentary.text.includes(ball.striker);
  return (
    <li id={`ball-${ball.seq}`} tabIndex={-1} className={`flex scroll-mt-64 gap-3 border-b border-line/40 px-4 py-2.5 ${ROW_HOVER} ${card ? `${card.box} ${card.hover}` : PLAIN_HOVER} ${isNew ? `ball-enter ${card ? card.flash : ''}` : ''}`}>
      <span className="tabular w-10 shrink-0 pt-2.5 text-[14px] text-muted">{labelOf(ball)}</span>
      <span className={`tabular mt-0.5 flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full px-1 text-base font-bold ${CHIP[outcome.kind]}`} aria-hidden>
        {outcome.chip}
      </span>
      <div className="min-w-0 flex-1">
        <span className="sr-only">{describeBall(ball)}</span>
        {(card || !named) && (
          <p className="text-[14px] text-muted" aria-hidden>
            {card && <span className={`mr-2 font-bold tracking-wider ${card.wordClass}`}>{card.word}</span>}
            {!named && <>{ball.bowler} to {ball.striker}</>}
          </p>
        )}
        {commentary ? (
          <p className="text-base">
            {commentary.text}
            {commentary.writtenLive && (
              <span className="ml-2 rounded border border-accent px-1 align-middle text-[12px] text-accent" title="Written live by AI for this ball, from its data only, then checked">Live AI</span>
            )}
            {commentary.source === 'template' && (
              <span className="ml-2 rounded border border-line px-1 align-middle text-[12px] text-muted" title="A fallback line from a template: the AI line was not ready or failed the checks">Auto</span>
            )}
          </p>
        ) : (
          // the line comes a moment after the ball; until then, the plain result
          <p className="text-base" aria-hidden>{resultWords(ball)}</p>
        )}
        {/* written by code from the sent scores, under the ball's own line; not AI, so no AI label */}
        {hype && (
          <p className="mt-1 flex items-center gap-1.5 text-[15px] font-bold text-accent" data-hype={hype.kind}>
            <Zap className="h-4 w-4 shrink-0 fill-current" aria-hidden />{hype.text}
          </p>
        )}
      </div>
    </li>
  );
}

/** The short summary at the end of an over (or innings): the server's score after its last ball. */
export function OverEndRow({ ball, summary = null }: { ball: BallDto; summary?: string | null }) {
  const s = ball.score;
  const inningsOver = s.status !== 'in_progress';
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line bg-raised px-4 py-2 text-[15px]">
      <span className="font-semibold">{inningsOver ? `End of innings ${ball.innings}` : `End of over ${ball.over + 1}`}</span>
      <span className="tabular">
        {s.runs}/{s.wickets} <span className="text-muted">({s.overs}) · CRR</span> {s.runRate.toFixed(2)}
      </span>
      {/* made by code from the sent scores; not AI, so not labelled as AI */}
      {summary && <span className="tabular w-full text-[15px] text-muted" data-over-summary>{summary}</span>}
    </li>
  );
}
