import { BUCKETS } from '@krikbuzz/shared';
import type { BallDto, Bucket, MyPredictionDto, MyPredictionsDto, OpenOversDto, PredictionCreatedDto } from '@krikbuzz/shared';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useResource } from '../hooks/useResource.js';
import { api, ApiError } from '../lib/api.js';
import type { Session } from '../lib/session.js';
import { overProgress, trackerText } from '../lib/tracker.js';
import { EmptyState, ErrorState, Skeleton } from './States.js';

interface Props {
  matchId: string;
  session: Session | null;
  /** changes once per over (and at each innings change), so the panel reloads only then */
  overKey: string;
  balls: readonly BallDto[];
  onSignIn: () => void;
}

/** Over numbers are zero-based in the API; people count overs from 1. */
const overName = (o: { innings: number; over: number }) => `over ${o.over + 1} of innings ${o.innings}`;

const STATUS_WORDS: Record<MyPredictionDto['status'], string> = {
  pending: 'Waiting for the over to start',
  live: 'Over in progress',
  scored: 'Scored',
  void: 'Void: the over was cut short, no points',
};

export function PredictPanel({ matchId, session, overKey, balls, onSignIn }: Props) {
  const base = `/api/matches/${encodeURIComponent(matchId)}`;
  const open = useResource(() => api<OpenOversDto>(`${base}/predictions/open`), overKey);
  const token = session?.token ?? null;
  const mine = useResource(token ? () => api<MyPredictionsDto>(`${base}/predictions`, { token }) : null, `${overKey}|${token ?? ''}`);
  const [choice, setChoice] = useState<Bucket | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'done'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  const picks = mine.data?.predictions ?? [];
  const pickedOver = (t: { cycle: number; innings: number; over: number }) => picks.some((p) => p.cycle === t.cycle && p.innings === t.innings && p.over === t.over);
  const target = open.data?.open.find((t) => !pickedOver(t)) ?? null;
  const livePick = picks.find((p) => p.status === 'live');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target || !choice || !token) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<PredictionCreatedDto>(`${base}/predictions`, { method: 'POST', token, body: { innings: target.innings, over: target.over, bucket: choice } });
      setMessage({ kind: 'done', text: `Locked in ${res.prediction.bucket} for ${overName(res.prediction)}. It is scored when the over ends.` });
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
    <div className="space-y-4 p-4">
      {livePick && (
        <section aria-labelledby={`${id}-tracker`} className="rounded-xl border border-accent/40 bg-raised p-3">
          <h3 id={`${id}-tracker`} className="text-base font-semibold">Your call for {overName(livePick)}: {livePick.bucket}</h3>
          <p className="tabular mt-1 text-base" aria-live="polite">{trackerText(livePick.bucket, overProgress(balls, livePick))}</p>
        </section>
      )}

      <section aria-labelledby={`${id}-predict`}>
        <h3 id={`${id}-predict`} className="text-base font-semibold">Predict the next over</h3>
        <p className="mt-1 text-base text-muted">Pick how many runs the over will score, extras included. 10 points for the right range, 3 for a neighbouring one. Picks lock when the over starts.</p>
        {!session ? (
          <button type="button" onClick={onSignIn} className="mt-3 min-h-11 w-full rounded-md bg-accent font-semibold text-on-accent">Sign in to predict</button>
        ) : open.loading && !open.data ? (
          <Skeleton rows={1} label="Loading the open over" />
        ) : open.error && !open.data ? (
          <ErrorState title="Could not load the open over" message={open.error} onRetry={open.reload} />
        ) : !target ? (
          <p className="mt-3 rounded-xl bg-raised p-3 text-base">
            {open.data && open.data.open.length > 0 ? 'You have picked every open over. The next one opens when this over starts.' : 'No over is open right now. The next one opens as soon as the current over starts.'}
          </p>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="mt-3">
            <fieldset>
              <legend className="text-base font-medium">Runs in {overName(target)}</legend>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {BUCKETS.map((b) => (
                  <label key={b} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-md border text-lg font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus ${choice === b ? 'border-accent bg-accent text-on-accent' : 'border-line bg-raised'}`}>
                    <input type="radio" name={`${id}-bucket`} value={b} checked={choice === b} onChange={() => setChoice(b)} className="sr-only" />
                    {b}
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit" disabled={!choice || busy} className="mt-3 min-h-11 w-full rounded-md bg-accent font-semibold text-on-accent disabled:opacity-50">
              {busy ? 'Saving…' : choice ? `Lock in ${choice}` : 'Choose a range'}
            </button>
          </form>
        )}
        {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mt-2 text-base ${message.kind === 'error' ? 'text-error' : 'text-success'}`}>{message.text}</p>}
      </section>

      {session && (
        <section aria-labelledby={`${id}-mine`}>
          <h3 id={`${id}-mine`} className="flex items-baseline justify-between text-base font-semibold">
            Your picks <span className="tabular text-base font-normal text-muted">{mine.data ? `${mine.data.totalPoints} points` : ''}</span>
          </h3>
          {mine.loading && !mine.data ? (
            <Skeleton rows={2} label="Loading your picks" />
          ) : mine.error && !mine.data ? (
            <ErrorState title="Could not load your picks" message={mine.error} onRetry={mine.reload} />
          ) : picks.length === 0 ? (
            <EmptyState title="No picks yet">Your picks and points appear here.</EmptyState>
          ) : (
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
              {picks.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-base">
                  <span>
                    <span className="font-medium capitalize">{overName(p)}</span>: {p.bucket}
                    <span className="block text-[13px] text-muted">{STATUS_WORDS[p.status]}{p.overRuns !== null && p.status === 'scored' ? ` · the over scored ${p.overRuns}` : ''}</span>
                  </span>
                  {p.points !== null && <span className="tabular font-semibold text-accent">+{p.points}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
