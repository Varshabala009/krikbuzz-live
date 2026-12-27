import type { BallDto, CommentaryDto } from '@krikbuzz/shared';
import { Zap } from 'lucide-react';
import { describeBall, labelOf, outcomeOf, resultWords, withoutScore } from '../lib/ballText.js';
import type { Hype } from '../lib/hype.js';
import { CHIP, toneOf } from './ThisOver.js';

const EVENT = {
  wicket: { tint: 'bg-wicket/12', hover: 'hover:bg-wicket/16', word: 'WICKET', wordClass: 'text-wicket', flash: 'flash-wicket' },
  six: { tint: 'bg-boundary/10', hover: 'hover:bg-boundary/15', word: 'SIX', wordClass: 'text-boundary', flash: 'flash-boundary-soft' },
  four: { tint: 'bg-four/10', hover: 'hover:bg-four/15', word: 'FOUR', wordClass: 'text-four', flash: 'flash-boundary-soft' },
} as const;
type EventTone = keyof typeof EVENT;
const eventTone = (ball: BallDto): EventTone | null => { const t = toneOf(ball); return t === 'wicket' || t === 'six' || t === 'four' ? t : null; };

/** each row's own hover (devices that can hover only): a soft background and a 1 px lift, by
 *  transform so nothing below moves; the lift is off under reduced motion */
export const ROW_HOVER = 'transition-[background-color,transform] duration-150 motion-safe:hover:-translate-y-px';
/** tint strengths are capped so every text colour keeps 4.5:1 on surface (measured) */
const PLAIN_HOVER = 'hover:bg-raised/70';

/** the line as shown: the ball's commentary without its score (the scoreboard has it), or the plain result */
function shownLine(ball: BallDto, commentary: CommentaryDto | null): string {
  return commentary ? withoutScore(commentary.text, ball.score) : resultWords(ball);
}
/** "bowler to batter" once: many saved lines already open with both names, so then the line is it */
const names = (ball: BallDto, commentary: CommentaryDto | null) => commentary !== null && commentary.text.includes(ball.bowler) && commentary.text.includes(ball.striker);

function Tags({ commentary }: { commentary: CommentaryDto | null }) {
  if (!commentary) return null;
  return (
    <>
      {commentary.writtenLive && (
        <span className="ml-2 rounded-sm bg-raised px-1 align-middle text-xs text-muted" title="Written live by AI for this ball, from its data only, then checked">Live AI</span>
      )}
      {commentary.source === 'template' && (
        <span className="ml-2 rounded-sm bg-raised px-1 align-middle text-xs text-muted" title="A fallback line from a template: the AI line was not ready or failed the checks">Auto</span>
      )}
    </>
  );
}

/** written by code from the sent scores, under the ball's own line; not AI, so no AI label */
function HypeLine({ hype, big = false }: { hype: Hype | null; big?: boolean }) {
  if (!hype) return null;
  return (
    <p className={`mt-1 flex items-center gap-1.5 font-bold text-boundary ${big ? 'text-base' : 'text-sm'}`} data-hype={hype.kind}>
      <Zap className="h-4 w-4 shrink-0 fill-current" aria-hidden />{hype.text}
    </p>
  );
}

/**
 * One delivery in the feed. Dots, singles and extras are small, quiet rows; fours (blue), sixes
 * (amber) and wickets (red) are bigger and tinted. Only fallback lines are marked ("Auto"); the
 * feed header says once that the rest is AI commentary. The meaning is always in words too.
 */
export function BallRow({ ball, isNew, commentary = null, hype = null }: { ball: BallDto; isNew: boolean; commentary?: CommentaryDto | null; hype?: Hype | null }) {
  const outcome = outcomeOf(ball);
  const tone = toneOf(ball);
  const ev = eventTone(ball);
  const card = ev ? EVENT[ev] : null;
  const named = names(ball, commentary);
  const enter = isNew ? `ball-enter ${card ? card.flash : ''}` : '';
  if (!card) {
    return (
      <li id={`ball-${ball.seq}`} tabIndex={-1} className={`flex scroll-mt-4 items-start gap-3 border-b border-line px-4 py-1.5 ${ROW_HOVER} ${PLAIN_HOVER} ${enter}`}>
        <span className="tabular w-9 shrink-0 pt-1 text-xs text-muted">{labelOf(ball)}</span>
        <span className={`tabular flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-1 text-xs font-bold ${CHIP[tone]}`} aria-hidden>{outcome.chip}</span>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-sm">
            <span className="sr-only">{describeBall(ball)}</span>
            {!named && <span className="text-muted" aria-hidden>{ball.bowler} to {ball.striker} · </span>}
            <span aria-hidden={commentary ? undefined : true}>{shownLine(ball, commentary)}</span>
            <Tags commentary={commentary} />
          </p>
          <HypeLine hype={hype} />
        </div>
      </li>
    );
  }
  return (
    <li id={`ball-${ball.seq}`} tabIndex={-1} className={`flex scroll-mt-4 gap-3 border-b border-line px-4 py-3 ${card.tint} ${ROW_HOVER} ${card.hover} ${enter}`}>
      <span className="tabular w-9 shrink-0 pt-2.5 text-xs text-muted">{labelOf(ball)}</span>
      <span className={`tabular mt-0.5 flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full px-1 text-base font-bold ${CHIP[tone]}`} aria-hidden>{outcome.chip}</span>
      <div className="min-w-0 flex-1">
        <span className="sr-only">{describeBall(ball)}</span>
        <p className="text-sm text-muted" aria-hidden>
          <span className={`mr-2 font-bold tracking-wider ${card.wordClass}`}>{card.word}</span>
          {!named && <>{ball.bowler} to {ball.striker}</>}
        </p>
        <p className="text-base" aria-hidden={commentary ? undefined : true}>{shownLine(ball, commentary)}<Tags commentary={commentary} /></p>
        <HypeLine hype={hype} />
      </div>
    </li>
  );
}

/**
 * The latest ball, as one large card at the top of the feed: its result, who bowled to whom,
 * and its commentary (without the score, which the scoreboard shows).
 */
export function LatestBall({ ball, isNew, commentary = null, hype = null }: { ball: BallDto; isNew: boolean; commentary?: CommentaryDto | null; hype?: Hype | null }) {
  const outcome = outcomeOf(ball);
  const tone = toneOf(ball);
  const ev = eventTone(ball);
  const card = ev ? EVENT[ev] : null;
  return (
    <li id={`ball-${ball.seq}`} tabIndex={-1} aria-label="Latest ball" className={`m-3 scroll-mt-4 rounded-md p-4 ${card ? card.tint : 'bg-raised'} ${isNew ? `ball-enter ${card ? card.flash : ''}` : ''}`} data-latest>
      <span className="sr-only">{describeBall(ball)}</span>
      <div className="flex items-center gap-3" aria-hidden>
        {/* on the raised card a quiet ball's chip takes the surface shade, so it still stands out */}
        <span className={`tabular flex h-12 min-w-12 shrink-0 items-center justify-center rounded-full px-2 text-xl font-bold ${card ? CHIP[tone] : tone === 'dot' ? 'bg-surface text-muted' : 'bg-surface text-primary'}`}>{outcome.chip}</span>
        <div className="min-w-0">
          <p className="text-xs text-muted"><span className="tabular">{labelOf(ball)}</span> · Latest ball</p>
          <p className={`text-xl font-bold ${card ? card.wordClass : ''}`}>{card ? card.word : resultWords(ball)}</p>
          <p className="text-sm text-muted">{ball.bowler} to <span className="text-primary">{ball.striker}</span></p>
        </div>
      </div>
      {commentary && <p className="mt-3 text-lg">{withoutScore(commentary.text, ball.score)}<Tags commentary={commentary} /></p>}
      <HypeLine hype={hype} big />
    </li>
  );
}

/** The short summary at the end of an over (or innings): the server's score after its last ball. */
export function OverEndRow({ ball, summary = null }: { ball: BallDto; summary?: string | null }) {
  const s = ball.score;
  const inningsOver = s.status !== 'in_progress';
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line bg-raised px-4 py-2 text-sm">
      <span className="font-semibold">{inningsOver ? `End of innings ${ball.innings}` : `End of over ${ball.over + 1}`}</span>
      <span className="tabular">
        {s.runs}/{s.wickets} <span className="text-muted">({s.overs}) · CRR</span> {s.runRate.toFixed(2)}
      </span>
      {/* made by code from the sent scores; not AI, so not labelled as AI */}
      {summary && <span className="tabular w-full text-sm text-muted" data-over-summary>{summary}</span>}
    </li>
  );
}
