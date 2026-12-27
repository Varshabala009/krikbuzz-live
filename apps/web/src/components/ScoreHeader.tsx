import type { BallDto, LiveDto, ScoreDto } from '@krikbuzz/shared';
import { Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { resultText, scoreLine } from '../lib/ballText.js';
import type { Connection } from '../lib/feedClient.js';
import { inningsFigures } from '../lib/figures.js';
import { currentBowler, eventOf, teamsOf } from '../lib/overView.js';
import { watchingText } from '../lib/watching.js';
import { StatusBadge } from './StatusBadge.js';
import { OverChips } from './ThisOver.js';

interface Props {
  title: string;
  score: ScoreDto | null;
  /** the balls held, oldest first: names, figures (only when exactly known) and the over's chips */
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
export const MOMENT = { wicket: { text: 'OUT', cls: 'bg-wicket' }, six: { text: 'SIX', cls: 'bg-boundary' }, four: { text: 'FOUR', cls: 'bg-four' } } as const;

const initials = (team: string) => team.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 3).toUpperCase();

export function TeamBadge({ name, tone }: { name: string; tone: 'a' | 'b' }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className={`inline-flex h-7 min-w-9 items-center justify-center rounded-sm px-1.5 text-xs font-bold text-on-fill ${tone === 'a' ? 'bg-team-a' : 'bg-team-b'}`}>{initials(name)}</span>
      <span className="sr-only sm:not-sr-only sm:font-semibold">{name}</span>
    </span>
  );
}

/**
 * The scoreboard. Phone: compact, sticky at the top. Wide screens: a hero across the page, the
 * score on the left (the largest text on the page, fixed-width digits so it never jumps) and the
 * players and this over on the right. Every value is the server's, after the latest ball; player
 * figures appear only when the whole innings is held, so they are exact.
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
  // figures only for the innings on screen, and only when exactly known
  const figures = last && score && last.innings === score.innings ? inningsFigures(balls) : null;
  const bat = (name: string) => figures?.batters.get(name) ?? null;
  const bowl = bowler ? figures?.bowlers.get(bowler) ?? null : null;

  return (
    <div className="bg-surface">
      <div className="page-x grid gap-x-10 gap-y-1 py-2 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,auto)] lg:py-4">
        {/* row 1, across: teams, innings, simulated; watching, voice, connection */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 lg:col-span-2">
          <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            {teams ? <><TeamBadge name={teams[0]} tone="a" /><span className="text-muted">vs</span><TeamBadge name={teams[1]} tone="b" /></> : <span className="font-semibold">{title}</span>}
            <span className="whitespace-nowrap text-muted">· {score ? `Innings ${score.innings}` : 'Not started'}</span>
          </p>
          {/* phone: on its own line under the teams; wide: in the row */}
          <span className="order-last flex w-full items-center gap-3 lg:order-none lg:w-auto">
            <span className="whitespace-nowrap rounded-sm bg-raised px-1.5 text-xs text-muted">Simulated match</span>
            {/* the space is kept before the first count arrives, so nothing moves when it does */}
            <span className="tabular inline-flex min-w-[11ch] items-center gap-1 whitespace-nowrap text-xs text-muted lg:justify-end" title="Open connections to this match right now, from the server (each open tab counts)">
              {watchers && <><Users className="h-4 w-4" aria-hidden />{watchers}</>}
            </span>
          </span>
          {voiceControl}
          <StatusBadge connection={connection} overs={score?.overs ?? null} confirmedAt={confirmedAt} offline={offline} />
        </div>

        {score === null ? (
          <p className="text-lg text-muted lg:col-span-2">Waiting for the first ball…</p>
        ) : (
          <>
            {/* left: the score, overs and rates; in a chase, what is needed, large */}
            <div className={connection === 'stale' ? 'text-muted' : ''}>
              <div key={newestSeq} className={`-mx-1 flex flex-wrap items-baseline gap-x-4 gap-y-0 rounded-md px-1 ${event ? FLASH[event] : last?.seq === newestSeq ? 'score-change' : ''}`}>
                <span className="tabular text-score font-bold lg:text-hero" aria-label={`${score.runs} runs for ${score.wickets} wickets`}>{scoreLine(score)}</span>
                <span className="tabular text-lg text-muted lg:text-xl" aria-label={`${score.overs} overs`}>({score.overs})</span>
                <span className="flex flex-wrap items-baseline gap-x-4 text-sm lg:text-base">
                  <span className="tabular"><span className="text-muted">CRR </span>{score.runRate.toFixed(2)}</span>
                  {score.innings === 2 && score.target !== null && <span className="tabular"><span className="text-muted">Target </span>{score.target}</span>}
                  {required?.rate != null && <span className="tabular"><span className="text-muted">RRR </span>{required.rate.toFixed(2)}</span>}
                </span>
                {/* a moment for the ball that just arrived live: beside the score, never over it, no taps
                    (pointer-events off), gone in 1.2 s; hidden under reduced motion; screen readers get
                    the ball from the feed's own announcement, so this is aria-hidden */}
                {event && (
                  <span aria-hidden className={`moment pointer-events-none select-none self-center rounded-sm px-2 text-sm font-extrabold tracking-wide text-on-fill ${MOMENT[event].cls}`} data-moment={event}>
                    {MOMENT[event].text}
                  </span>
                )}
              </div>
              {required && (
                <p className="tabular text-lg font-bold lg:mt-1 lg:text-2xl">Need {required.runsNeeded} from {required.ballsLeft} ball{required.ballsLeft === 1 ? '' : 's'}</p>
              )}
              {result && <p className="text-base font-semibold lg:text-lg">{result}</p>}
              {!result && !inPlay && <p className="text-sm text-muted">Innings break{score.target !== null ? `: target ${score.target}` : ''}. The chase starts next ball.</p>}
            </div>

            {/* right: who is in, who is bowling, this over */}
            {inPlay && (
              <div className="min-w-0 text-sm lg:self-end lg:text-base">
                <dl className="flex flex-wrap gap-x-4 gap-y-0.5 lg:grid lg:grid-cols-[auto_auto] lg:justify-start lg:gap-x-6">
                  <Batter name={score.striker} onStrike line={bat(score.striker)} />
                  <Batter name={score.nonStriker} line={bat(score.nonStriker)} />
                </dl>
                {score.freeHit && <p><span className="rounded-sm bg-boundary px-1.5 text-xs font-semibold text-on-fill">Free hit</span></p>}
                <p className="text-muted">
                  {bowler ? <>Bowling: <span className="text-primary">{bowler}</span>{bowl && <span className="tabular text-primary"> {bowl.wickets}/{bowl.runs} ({bowl.overs})</span>}</> : 'New over: bowler not named yet'}
                  {/* the server's figure for this ball, or a placeholder for the moment until it arrives (never an old one) */}
                  {' · '}Partnership <span className="tabular text-primary">{live ? `${live.partnership.runs} (${live.partnership.balls})` : '…'}</span>
                </p>
                {last && <OverChips balls={balls} />}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Batter({ name, onStrike = false, line }: { name: string; onStrike?: boolean; line: { runs: number; balls: number } | null }) {
  return (
    <div className="flex items-baseline gap-2 lg:contents">
      <dt className={onStrike ? 'font-semibold' : ''}>
        {name}{onStrike && <span aria-label="on strike" className="text-muted">*</span>}
      </dt>
      {line && <dd className="tabular text-primary">{line.runs} <span className="text-muted">({line.balls})</span></dd>}
    </div>
  );
}
