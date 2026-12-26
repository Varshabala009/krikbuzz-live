import type { BallDto } from '@krikbuzz/shared';
import { labelOf, outcomeOf } from '../lib/ballText.js';
import type { OutcomeKind } from '../lib/ballText.js';
import { thisOver } from '../lib/overView.js';

const SMALL: Record<OutcomeKind, string> = {
  wicket: 'bg-wicket text-on-accent',
  boundary: 'bg-boundary text-on-accent',
  extra: 'border border-info text-info',
  runs: 'bg-raised text-primary',
  dot: 'bg-raised text-muted',
};

/**
 * The over of the latest ball as small chips, such as 1 • 4 W (extras included, so an over can
 * have more than six). Labels only: nothing is added up here. Not buttons, so they can be small.
 */
export function OverChips({ balls }: { balls: readonly BallDto[] }) {
  const over = thisOver(balls);
  if (!over) return null;
  return (
    <div className="mt-1 flex items-center gap-2" aria-label={`Over ${over.number}${over.complete ? ', complete' : ', in progress'}`} role="group">
      <span className="shrink-0 text-[13px] text-muted">{over.complete ? `Over ${over.number}` : 'This over'}</span>
      <ol className="flex min-w-0 flex-wrap gap-1">
        {over.balls.map((b) => {
          const o = outcomeOf(b);
          return (
            <li key={b.seq} className={`tabular flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-[13px] font-bold ${SMALL[o.kind]}`}>
              <span aria-hidden>{o.kind === 'dot' ? '•' : o.chip}</span>
              <span className="sr-only">{labelOf(b)} {o.kind === 'wicket' ? 'wicket' : o.kind === 'dot' ? 'dot ball' : o.chip}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
