import type { BallDto, ScoreDto } from '@krikbuzz/shared';
import { resultText, scoreLine } from '../lib/ballText.js';
import type { Connection } from '../lib/feedClient.js';
import { currentBowler, eventOf, teamsOf } from '../lib/overView.js';
import { StatusBadge } from './StatusBadge.js';

interface Props {
  title: string;
  score: ScoreDto | null;
  /** the balls held, oldest first: for the bowler and the highlight (never for adding runs) */
  balls: readonly BallDto[];
  /** the ball that just arrived live, if any: only that one flashes */
  newestSeq: number;
  connection: Connection;
  confirmedAt: number | null;
  offline: boolean;
}

const FLASH = { wicket: 'flash-wicket', six: 'flash-boundary', four: 'flash-boundary' } as const;

/** The sticky top of the screen: the heaviest element, never covered. */
export function ScoreHeader({ title, score, balls, newestSeq, connection, confirmedAt, offline }: Props) {
  const stale = connection === 'stale';
  const teams = teamsOf(title);
  const last = balls.at(-1);
  const event = last && last.seq === newestSeq ? eventOf(last) : null;
  const bowler = currentBowler(balls);
  const required = score?.status === 'in_progress' ? score.required : null;
  const result = score ? resultText(score) : null;

  return (
    <header className="sticky top-0 z-10 border-b border-line bg-surface/95 px-4 pb-3 pt-2 backdrop-blur">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-base font-medium">
            {teams ? <>{teams[0]} <span className="text-muted">vs</span> {teams[1]}</> : title}
            <span className="ml-2 rounded-md bg-raised px-1.5 py-0.5 align-middle text-[12px] font-normal text-muted">Simulated</span>
          </p>
          <StatusBadge connection={connection} overs={score?.overs ?? null} confirmedAt={confirmedAt} offline={offline} />
        </div>

        {score === null ? (
          <p className="mt-2 text-lg text-muted">Waiting for the first ball…</p>
        ) : (
          <div className={`mt-1 grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr] sm:items-end ${stale ? 'opacity-80' : ''}`}>
            <div>
              <p className="text-[13px] text-muted">Innings {score.innings}{score.target !== null && <> · Target <span className="tabular text-primary">{score.target}</span></>}</p>
              {/* key: a new event restarts the highlight; reduced motion turns it off */}
              <p key={event ? newestSeq : 'quiet'} className={`flex items-baseline gap-3 rounded-lg ${event ? FLASH[event] : ''}`}>
                <span className="tabular text-5xl font-bold leading-tight" aria-label={`${score.runs} runs for ${score.wickets} wickets`}>{scoreLine(score)}</span>
                <span className="tabular text-2xl text-muted" aria-label={`${score.overs} overs`}>({score.overs})</span>
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-base sm:grid-cols-[repeat(auto-fit,minmax(9rem,max-content))] sm:justify-end">
              <Stat label="Run rate" value={score.runRate.toFixed(2)} />
              {required && (
                <>
                  <Stat label="Need" value={`${required.runsNeeded} from ${required.ballsLeft}`} />
                  {required.rate !== null && <Stat label="Required rate" value={required.rate.toFixed(2)} />}
                </>
              )}
              {score.freeHit && score.status === 'in_progress' && <Stat label="Next ball" value="Free hit" accent />}
            </dl>

            <p className="text-base sm:col-span-2">
              {result ?? (score.status === 'innings_complete' ? (
                <span className="text-muted">Innings complete. The chase starts next ball.</span>
              ) : (
                <>
                  <span className="sr-only">Batting: </span>
                  <span className="font-medium">{score.striker}</span><span className="text-muted" aria-label="on strike">*</span>
                  <span className="text-muted"> · </span>{score.nonStriker}
                  {bowler && <><span className="text-muted"> · Bowling: </span>{bowler}</>}
                </>
              ))}
            </p>
          </div>
        )}
      </div>
    </header>
  );
}

function Stat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className={`tabular font-semibold ${accent ? 'text-boundary' : ''}`}>{value}</dd>
    </div>
  );
}
