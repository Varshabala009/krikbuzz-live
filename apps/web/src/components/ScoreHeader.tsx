import type { BallDto, LiveDto, ScoreDto } from '@krikbuzz/shared';
import { resultText, scoreLine } from '../lib/ballText.js';
import type { Connection } from '../lib/feedClient.js';
import { currentBowler, eventOf, teamsOf } from '../lib/overView.js';
import { Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { watchingText } from '../lib/watching.js';
import { StatusBadge } from './StatusBadge.js';
import { OverChips } from './ThisOver.js';

interface Props {
  title: string;
  score: ScoreDto | null;
  /** the balls held, oldest first: names and the over's chips (never for adding runs) */
  balls: readonly BallDto[];
  /** the server's over and partnership totals, already checked to be after the latest ball */
  live: LiveDto | null;
  /** the ball that just arrived live, if any: only that one gets a highlight */
  newestSeq: number;
  connection: Connection;
  confirmedAt: number | null;
  offline: boolean;
  /** the server's count of open connections to this match, or null before the first read */
  watching?: number | null;
  /** the commentary voice button, shown beside the connection status */
  voiceControl?: ReactNode;
}

const FLASH = { wicket: 'flash-wicket', six: 'flash-boundary', four: 'flash-boundary' } as const;
/** the short moment beside the score: text, and its colour (the event colours of the design) */
export const MOMENT = { wicket: { text: 'OUT', cls: 'bg-wicket' }, six: { text: 'SIX', cls: 'bg-boundary' }, four: { text: 'FOUR', cls: 'bg-boundary' } } as const;

/**
 * The scoreboard, in four rows: who and what state; the score; who is in; this over. Every value
 * is the server's, after the latest ball. The heaviest element on screen, never covered.
 */
export function ScoreHeader({ title, score, balls, live, newestSeq, connection, confirmedAt, offline, watching = null, voiceControl = null }: Props) {
  const watchers = watchingText(watching);
  const teams = teamsOf(title);
  const last = balls.at(-1);
  const event = last && last.seq === newestSeq ? eventOf(last) : null;
  const inPlay = score?.status === 'in_progress';
  const bowler = inPlay ? currentBowler(balls) : null;
  const required = inPlay ? score.required : null;
  const result = score ? resultText(score) : null;

  return (
    <div className="border-b border-line bg-surface px-4 pb-2 pt-2">
      <div className="mx-auto max-w-7xl">
        {/* row 1: teams, innings, simulated, connection */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 flex-1 text-[15px]">
            <span className="font-semibold">{teams ? <>{teams[0]} <span className="font-normal text-muted">vs</span> {teams[1]}</> : title}</span>
            <span className="text-[13px] text-muted"> · {score ? `Innings ${score.innings}` : 'Not started'}</span>
            <span className="ml-2 whitespace-nowrap rounded-md border border-line px-1.5 align-middle text-[12px] text-muted">Simulated match</span>
          </p>
          {/* the space is kept before the first count arrives, so nothing moves when it does */}
          <span className="tabular inline-flex min-w-[11ch] items-center justify-end gap-1 whitespace-nowrap text-[13px] text-muted" title="Open connections to this match right now, from the server (each open tab counts)">
            {watchers && <><Users className="h-4 w-4" aria-hidden />{watchers}</>}
          </span>
          {voiceControl}
          <StatusBadge connection={connection} overs={score?.overs ?? null} confirmedAt={confirmedAt} offline={offline} />
        </div>

        {score === null ? (
          <p className="mt-2 text-lg text-muted">Waiting for the first ball…</p>
        ) : (
          <div className={connection === 'stale' ? 'text-muted' : ''}>
            {/* row 2: score, overs, CRR; in a chase also target, RRR and what is needed */}
            <div key={newestSeq} className={`-mx-1 mt-0.5 flex flex-wrap items-baseline gap-x-3 rounded-lg px-1 ${event ? FLASH[event] : last?.seq === newestSeq ? 'score-change' : ''}`}>
              <span className="tabular text-4xl font-bold leading-tight" aria-label={`${score.runs} runs for ${score.wickets} wickets`}>{scoreLine(score)}</span>
              <span className="tabular text-xl text-muted" aria-label={`${score.overs} overs`}>({score.overs})</span>
              <span className="tabular text-[15px]"><span className="text-muted">CRR </span>{score.runRate.toFixed(2)}</span>
              {score.innings === 2 && score.target !== null && (
                <span className="tabular text-[15px]"><span className="text-muted">Target </span>{score.target}</span>
              )}
              {required?.rate != null && <span className="tabular text-[15px]"><span className="text-muted">RRR </span>{required.rate.toFixed(2)}</span>}
              {/* a moment for the ball that just arrived live: beside the score, never over it, no taps
                  (pointer-events off), gone in 1.2 s; hidden under reduced motion; screen readers get
                  the ball from the feed's own announcement, so this is aria-hidden */}
              {event && (
                <span aria-hidden className={`moment pointer-events-none select-none self-center rounded-md px-2 text-[15px] font-extrabold tracking-wide text-on-accent ${MOMENT[event].cls}`} data-moment={event}>
                  {MOMENT[event].text}
                </span>
              )}
            </div>
            {required && (
              <p className="tabular text-[15px] font-semibold text-accent">Need {required.runsNeeded} from {required.ballsLeft} ball{required.ballsLeft === 1 ? '' : 's'}</p>
            )}

            {/* row 3: batters, bowler, partnership; or the result / innings break */}
            <p className="mt-0.5 text-[15px]">
              {result ? <span className="font-semibold">{result}</span> : !inPlay ? (
                <span className="text-muted">Innings break{score.target !== null ? `: target ${score.target}` : ''}. The chase starts next ball.</span>
              ) : (
                <>
                  <span className="font-semibold">{score.striker}</span><span aria-label="on strike" className="text-accent">*</span>
                  <span className="text-muted"> · </span>{score.nonStriker}
                  {score.freeHit && <span className="ml-2 rounded-md bg-boundary px-1.5 text-[13px] font-semibold text-on-accent">Free hit</span>}
                  <span className="block text-[14px] text-muted sm:inline sm:before:content-['·_'] sm:before:mx-1">
                    {bowler ? <>Bowling: <span className="text-primary">{bowler}</span></> : 'New over: bowler not named yet'}
                    {/* the server's figure for this ball, or a placeholder for the moment until it arrives (never an old one) */}
                    {' · '}Partnership <span className="tabular text-primary">{live ? `${live.partnership.runs} (${live.partnership.balls})` : '…'}</span>
                  </span>
                </>
              )}
            </p>

            {/* row 4: this over */}
            {last && <OverChips balls={balls} />}
          </div>
        )}
      </div>
    </div>
  );
}
