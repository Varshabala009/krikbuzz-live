import type { BallDto } from '@krikbuzz/shared';
import { describeBall, labelOf, outcomeOf } from '../lib/ballText.js';
import type { OutcomeKind } from '../lib/ballText.js';

const CHIP: Record<OutcomeKind, string> = {
  wicket: 'bg-wicket text-on-accent',
  boundary: 'bg-boundary text-on-accent',
  extra: 'border border-info text-info',
  runs: 'bg-raised text-primary',
  dot: 'bg-raised text-muted',
};

/** One delivery. The chip's meaning is also in the sentence, so colour is never the only cue. */
export function BallRow({ ball, isNew }: { ball: BallDto; isNew: boolean }) {
  const outcome = outcomeOf(ball);
  return (
    <li className={`flex gap-3 border-b border-line px-4 py-3 ${isNew ? 'ball-enter' : ''} ${outcome.kind === 'wicket' ? 'bg-wicket/10' : ''}`}>
      <span className="tabular w-10 shrink-0 pt-1 text-sm text-muted">{labelOf(ball)}</span>
      <span className={`tabular flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full px-1 text-sm font-bold ${CHIP[outcome.kind]}`} aria-hidden>
        {outcome.chip}
      </span>
      <div className="min-w-0">
        <p className="text-[15px]">{describeBall(ball)}</p>
        <p className="tabular text-[13px] text-muted">
          {ball.score.runs}/{ball.score.wickets} after {ball.score.overs}
        </p>
      </div>
    </li>
  );
}
