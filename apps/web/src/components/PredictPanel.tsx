import { ADJACENT_POINTS, BUCKETS, EXACT_POINTS } from '@krikbuzz/shared';
import type { BallDto, Bucket, LeaderboardDto, LiveDto, MyPredictionDto, MyPredictionsDto, OpenOversDto, PredictionCreatedDto } from '@krikbuzz/shared';
import { Ban, CheckCircle2, Circle, Lock, Trophy } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useResource } from '../hooks/useResource.js';
import { api, ApiError } from '../lib/api.js';
import { lockedProgress, lockText, recentForm } from '../lib/pickCard.js';
import type { Session } from '../lib/session.js';
import { trackerText } from '../lib/tracker.js';
import { ErrorState, Skeleton } from './States.js';

interface Props {
  matchId: string;
  session: Session | null;
  /** changes once per over (and at each innings change), so the panel reloads only then */
  overKey: string;
  balls: readonly BallDto[];
  /** the server's over totals after the latest ball, or null */
  live: LiveDto | null;
  onSignIn: () => void;
}

/** Over numbers are zero-based in the API; people count overs from 1. */
const overName = (o: { over: number }) => `over ${o.over + 1}`;
const STAKE = `${EXACT_POINTS} points for the right range, ${ADJACENT_POINTS} for the one next to it`;
const card = 'rounded-xl border border-line bg-raised p-3';

/** The prediction card: open → saved → locked → scored or void, all from server state. */
export function PredictPanel({ matchId, session, overKey, balls, live, onSignIn }: Props) {
  const base = `/api/matches/${encodeURIComponent(matchId)}`;
  const open = useResource(() => api<OpenOversDto>(`${base}/predictions/open`), overKey);
  const token = session?.token ?? null;
  const mine = useResource(token ? () => api<MyPredictionsDto>(`${base}/predictions`, { token }) : null, `${overKey}|${token ?? ''}`);
  const board = useResource(token ? () => api<LeaderboardDto>(`${base}/leaderboard`) : null, `${overKey}|${token ?? ''}`);
  const [choice, setChoice] = useState<Bucket | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'done'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  const latest = balls.at(-1);
  const picks = mine.data?.predictions ?? [];
  const pickFor = (t: { cycle: number; innings: number; over: number }) => picks.find((p) => p.cycle === t.cycle && p.innings === t.innings && p.over === t.over);
  const target = open.data?.open[0] ?? null;
  const saved = target ? pickFor(target) : undefined;
  const locked = picks.find((p) => p.status === 'live');
  const finished = picks.find((p) => p.status === 'scored' || p.status === 'void');
  const myRank = board.data?.leaderboard.find((r) => r.userId === session?.user.id) ?? null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target || !choice || !token) return;
    setBusy(true);
    setMessage(null);
    try {
      await api<PredictionCreatedDto>(`${base}/predictions`, { method: 'POST', token, body: { innings: target.innings, over: target.over, bucket: choice } });
      setChoice(null);
      mine.reload();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSignIn();
      setMessage({ kind: 'error', text: error instanceof ApiError && error.status === 409 ? `Not accepted: ${error.message}.` : error instanceof Error ? error.message : 'Could not save your pick.' });
      open.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 p-4">
      <h2 className="text-base font-semibold">Predict the next over</h2>

      {finished && <ResultCard pick={finished} rank={myRank} total={board.data?.leaderboard.length ?? null} />}

      {locked && (
        <section className={`${card} border-accent`} aria-labelledby={`${id}-locked`}>
          <p id={`${id}-locked`} className="flex items-center gap-2 font-semibold"><Lock className="h-4 w-4 text-accent" aria-hidden /> Locked: {locked.bucket} for {overName(locked)}</p>
          {(() => {
            const progress = lockedProgress(locked, latest, live);
            return <p className="tabular mt-1 text-base" aria-live="polite">{progress ? trackerText(locked.bucket, progress) : 'Over in progress. Totals update after each ball.'}</p>;
          })()}
        </section>
      )}

      {!session ? (
        <section className={card}>
          <p className="text-base">Pick how many runs the next over scores, extras included. {STAKE}.</p>
          <button type="button" onClick={onSignIn} className="mt-3 min-h-11 w-full rounded-md bg-accent font-semibold text-on-accent">Sign in to predict</button>
        </section>
      ) : open.loading && !open.data ? (
        <Skeleton rows={2} label="Loading the open over" />
      ) : open.error && !open.data ? (
        <ErrorState title="Could not load the open over" message={open.error} onRetry={open.reload} />
      ) : !target ? (
        <section className={card}>
          <p className="text-base">No over is open for picks right now.</p>
          <p className="mt-1 text-[15px] text-muted">The next one opens as soon as the current over starts. {STAKE}.</p>
        </section>
      ) : saved ? (
        <section className={card} aria-labelledby={`${id}-saved`}>
          <p id={`${id}-saved`} className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-5 w-5 text-accent" aria-hidden /> Saved: {saved.bucket} for {overName(saved)}</p>
          <p className="mt-1 text-[15px] text-muted">{lockText(target, latest, live)}. One pick per over, so it cannot be changed.</p>
        </section>
      ) : (
        <form onSubmit={(e) => void submit(e)} className={card}>
          <fieldset>
            <legend className="text-base font-semibold">Runs in {overName(target)}</legend>
            <p className="text-[15px] text-muted">{lockText(target, latest, live)} · {STAKE}</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {BUCKETS.map((b) => {
                const selected = choice === b;
                const Icon = selected ? CheckCircle2 : Circle;
                return (
                  <label key={b} className={`flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 px-1 text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus ${selected ? 'pick-selected border-accent bg-accent text-on-accent' : 'border-line bg-surface hover:border-accent/70 hover:bg-raised active:bg-page'} transition-colors`}>
                    <input type="radio" name={`${id}-bucket`} value={b} checked={selected} onChange={() => setChoice(b)} className="sr-only" />
                    <Icon className="h-5 w-5" aria-hidden />
                    <span className="tabular text-xl font-bold leading-none">{b}</span>
                    <span className="text-[13px]">{selected ? 'Selected' : 'runs'}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <button type="submit" disabled={!choice || busy} className="mt-3 min-h-11 w-full rounded-md bg-accent font-semibold text-on-accent disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted">
            {busy ? 'Saving…' : choice ? `Lock in ${choice}` : 'Choose a range'}
          </button>
        </form>
      )}
      {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={`text-base ${message.kind === 'error' ? 'text-error' : 'text-success'}`}>{message.text}</p>}

      {session && mine.loading && !mine.data && <Skeleton rows={1} label="Loading your picks" />}
      {session && mine.error && !mine.data && <ErrorState title="Could not load your picks" message={mine.error} onRetry={mine.reload} />}
      {session && mine.data && (
        picks.length === 0 ? (
          <p className="text-[15px] text-muted">No picks yet. Choose a range above; it locks when the over starts and is scored when it ends.</p>
        ) : (
          <>
            <p className="tabular text-[15px] text-muted">Your total: <span className="font-semibold text-primary">{mine.data.totalPoints} points</span> from {picks.length} pick{picks.length === 1 ? '' : 's'}</p>
            <RecentForm picks={picks} />
          </>
        )
      )}
    </div>
  );
}

const FORM_STYLE = {
  exact: { text: 'Right', cls: 'border-accent text-accent' },
  near: { text: 'Close', cls: 'border-boundary text-boundary' },
  miss: { text: 'Miss', cls: 'border-line text-muted' },
  void: { text: 'Void', cls: 'border-line text-muted' },
} as const;

/** The last 5 finished picks and accuracy, from the fan's real saved picks. */
export function RecentForm({ picks }: { picks: readonly MyPredictionDto[] }) {
  const form = recentForm(picks);
  if (form.last5.length === 0) return null;
  return (
    <section className={card} aria-label="Your recent picks">
      <h3 className="text-[15px] font-semibold">Your last {form.last5.length === 1 ? 'result' : `${form.last5.length} results`}</h3>
      <ol className="mt-2 flex flex-wrap gap-1.5">
        {form.last5.map((r) => (
          <li key={r.id} className={`tabular rounded-md border px-2 py-1 text-[13px] transition-colors hover:bg-surface ${FORM_STYLE[r.result].cls}`} title={`${r.label}: picked ${r.bucket}${r.overRuns === null ? '' : `, it scored ${r.overRuns}`}`}>
            <span className="font-semibold">{FORM_STYLE[r.result].text}</span> <span className="text-muted">{r.bucket}{r.overRuns === null ? '' : ` → ${r.overRuns}`}</span>
            <span className="sr-only">, {r.label}{r.points !== null ? `, ${r.points} points` : ''}</span>
          </li>
        ))}
      </ol>
      <p className="tabular mt-2 text-[15px] text-muted">
        {form.accuracy === null ? 'No scored picks yet (void overs do not count).'
          : <>Accuracy: <span className="font-semibold text-primary">{form.accuracy}%</span>, the right range in {form.exact} of {form.scored} scored pick{form.scored === 1 ? '' : 's'}{picks.length >= 20 ? ' (your latest 20 picks)' : ''}.</>}
      </p>
    </section>
  );
}

/** The latest finished pick: scored (pick, actual runs, points, real position) or void. */
function ResultCard({ pick, rank, total }: { pick: MyPredictionDto; rank: { rank: number } | null; total: number | null }) {
  if (pick.status === 'void') {
    return (
      <section className={card}>
        <p className="flex items-center gap-2 font-semibold"><Ban className="h-4 w-4 text-muted" aria-hidden /> Void: {overName(pick)}</p>
        <p className="mt-1 text-[15px] text-muted">The over was cut short, so no points either way.</p>
      </section>
    );
  }
  const won = pick.points ?? 0;
  return (
    <section className={card}>
      <p className="flex items-center gap-2 font-semibold"><Trophy className="h-4 w-4 text-boundary" aria-hidden /> Scored: {overName(pick)}</p>
      <p className="tabular mt-1 text-base">
        You picked {pick.bucket}; it scored {pick.overRuns ?? '?'}. <span className={`font-semibold ${won > 0 ? 'text-accent' : 'text-muted'}`}>{won > 0 ? `+${won} points` : 'No points'}</span>
      </p>
      {/* the leaderboard lists only the top entries, so no "of N"; no movement: no history is kept */}
      {rank ? <p className="tabular text-[15px] text-muted">Leaderboard position: #{rank.rank}</p>
        : total !== null && <p className="text-[15px] text-muted">Not in the leaderboard's top {total} yet.</p>}
    </section>
  );
}
