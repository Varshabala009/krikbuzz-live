import type { ScoreDto } from '@krikbuzz/shared';
import { chaseText, resultText, scoreLine } from '../lib/ballText.js';
import type { Connection } from '../lib/feedClient.js';
import { StatusBadge } from './StatusBadge.js';

interface Props {
  title: string;
  score: ScoreDto | null;
  connection: Connection;
  confirmedAt: number | null;
  offline: boolean;
}

/** The sticky top of the screen: the heaviest element, never covered. */
export function ScoreHeader({ title, score, connection, confirmedAt, offline }: Props) {
  const stale = connection === 'stale';
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-surface/95 px-4 pb-3 pt-2 backdrop-blur">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-muted">
            {title} <span className="ml-1 rounded-md bg-raised px-1.5 py-0.5 text-[12px] text-primary">Simulated match</span>
          </p>
          <StatusBadge connection={connection} overs={score?.overs ?? null} confirmedAt={confirmedAt} offline={offline} />
        </div>
        {score === null ? (
          <p className="mt-2 text-lg text-muted">Waiting for the first ball…</p>
        ) : (
          <div className={`mt-1 ${stale ? 'opacity-80' : ''}`}>
            <p className="text-[13px] text-muted">
              Innings {score.innings}
              {score.target !== null && <> · Target {score.target}</>}
            </p>
            <p className="flex items-baseline gap-3">
              <span className="tabular text-4xl font-bold" aria-label={`${score.runs} runs for ${score.wickets} wickets`}>
                {scoreLine(score)}
              </span>
              <span className="tabular text-lg text-muted" aria-label={`${score.overs} overs`}>({score.overs})</span>
              <span className="tabular text-sm text-muted">RR {score.runRate.toFixed(2)}</span>
            </p>
            <p className="mt-0.5 text-sm text-muted">
              {resultText(score) ?? chaseText(score) ?? (score.status === 'innings_complete' ? 'Innings complete. The chase starts next ball.' : `${score.striker}* · ${score.nonStriker}`)}
              {score.freeHit && score.status === 'in_progress' && <span className="ml-2 font-semibold text-boundary">Free hit</span>}
            </p>
          </div>
        )}
      </div>
    </header>
  );
}
