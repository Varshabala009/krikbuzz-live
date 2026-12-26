import type { BallDto } from '@krikbuzz/shared';
import { labelOf, outcomeOf } from '../lib/ballText.js';
import { thisOver } from '../lib/overView.js';
import { CHIP } from './BallRow.js';

/**
 * The over in progress as a row of chips, one per delivery (extras included, so an over can
 * have more than six). Labels only: the over's runs are not summed here.
 */
export function ThisOver({ balls }: { balls: readonly BallDto[] }) {
  const over = thisOver(balls);
  if (!over) return null;
  return (
    <section aria-label={`Over ${over.number} of innings ${over.innings}`} className="border-b border-line px-4 py-3">
      <p className="text-[13px] text-muted">
        {over.complete ? `Over ${over.number} complete` : `This over · ${over.number}`}
      </p>
      <ol className="mt-1.5 flex flex-wrap gap-2">
        {over.balls.map((b) => {
          const o = outcomeOf(b);
          return (
            <li key={b.seq} className={`tabular flex h-11 min-w-11 items-center justify-center rounded-full px-2 text-base font-bold ${CHIP[o.kind]}`}>
              <span aria-hidden>{o.chip}</span>
              <span className="sr-only">{labelOf(b)}: {o.kind === 'wicket' ? 'wicket' : o.chip}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
