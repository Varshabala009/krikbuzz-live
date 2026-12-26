import type { BallDto, CommentaryDto } from '@krikbuzz/shared';
import { describeBall, labelOf, outcomeOf } from '../lib/ballText.js';
import type { OutcomeKind } from '../lib/ballText.js';
import { eventOf } from '../lib/overView.js';

export const CHIP: Record<OutcomeKind, string> = {
  wicket: 'bg-wicket text-on-accent',
  boundary: 'bg-boundary text-on-accent',
  extra: 'border border-info text-info',
  runs: 'bg-raised text-primary',
  dot: 'bg-raised text-muted',
};

const CARD = {
  wicket: { box: 'border-l-4 border-wicket bg-wicket/10', word: 'WICKET', wordClass: 'text-wicket', flash: 'flash-wicket' },
  six: { box: 'border-l-4 border-boundary bg-boundary/10', word: 'SIX', wordClass: 'text-boundary', flash: 'flash-boundary' },
  four: { box: 'border-l-4 border-boundary bg-boundary/5', word: 'FOUR', wordClass: 'text-boundary', flash: 'flash-boundary' },
} as const;

/** Small and quiet: who wrote the line, for anyone who wants to know. */
function SourceTag({ source }: { source: CommentaryDto['source'] }) {
  return source === 'ai'
    ? <span className="ml-1.5 text-[12px] not-italic text-muted/70" title="Written by AI from this ball's data, then checked">· AI</span>
    : <span className="ml-1.5 text-[12px] not-italic text-muted/70" title="Written from a template: the AI was off, slow or its line failed the checks">· auto</span>;
}

/**
 * One delivery. Fours, sixes and wickets are event cards; the rest are compact rows. The
 * meaning is always in words too, so colour is never the only cue.
 */
export function BallRow({ ball, isNew, commentary = null }: { ball: BallDto; isNew: boolean; commentary?: CommentaryDto | null }) {
  const outcome = outcomeOf(ball);
  const event = eventOf(ball);
  const card = event ? CARD[event] : null;
  return (
    <li className={`flex gap-3 border-b border-line px-4 py-3 ${card ? card.box : ''} ${isNew ? `ball-enter ${card ? card.flash : ''}` : ''}`}>
      <span className="tabular w-11 shrink-0 pt-1.5 text-[14px] text-muted">{labelOf(ball)}</span>
      <span className={`tabular flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-1 text-base font-bold ${CHIP[outcome.kind]}`} aria-hidden>
        {outcome.chip}
      </span>
      <div className="min-w-0 flex-1">
        {card && <p className={`text-[13px] font-bold tracking-widest ${card.wordClass}`} aria-hidden>{card.word}</p>}
        <p className={`text-base ${card ? 'font-semibold' : ''}`}>{describeBall(ball)}</p>
        {/* the line comes a moment after the ball; until then the row is complete without it */}
        {commentary && (
          <p className="mt-1 text-base italic text-primary/85">
            {commentary.text}
            <SourceTag source={commentary.source} />
          </p>
        )}
        <p className="tabular mt-0.5 text-[13px] text-muted">{ball.score.runs}/{ball.score.wickets} after {ball.score.overs}</p>
      </div>
    </li>
  );
}
