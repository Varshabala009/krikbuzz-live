import type { MatchDto, SnapshotDto } from '@krikbuzz/shared';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { TeamBadge } from '../components/ScoreHeader.js';
import { EmptyState, ErrorState, Skeleton } from '../components/States.js';
import { api, ApiError } from '../lib/api.js';
import { cardStatus } from '../lib/matchCard.js';
import type { CardStatus } from '../lib/matchCard.js';
import { teamsOf } from '../lib/overView.js';
import { DEFAULT_MATCH, matchHref } from '../lib/route.js';
import type { Mode } from '../components/AuthSheet.js';
import type { Session } from '../lib/session.js';

/** scores refresh this often while the page is open */
const REFRESH_MS = 15_000;

type Card = { match: MatchDto; snapshot: SnapshotDto | null; failed: boolean };
type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; cards: Card[]; at: number };

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** each match's score comes from its own snapshot; one that fails shows "Score unavailable" */
export async function loadCards(get: <T>(path: string) => Promise<T> = api): Promise<Card[]> {
  const { matches } = await get<{ matches: MatchDto[] }>('/api/matches');
  return Promise.all(matches.map(async (match) => {
    try {
      return { match, snapshot: await get<SnapshotDto>(`/api/matches/${encodeURIComponent(match.id)}`), failed: false };
    } catch {
      return { match, snapshot: null, failed: true };
    }
  }));
}

/** a guest sees the live match (the main one, else the first); someone signed in sees them all */
export function guestCards(cards: Card[], signedIn: boolean): Card[] {
  if (signedIn) return cards;
  const live = cards.find((c) => c.match.id === DEFAULT_MATCH) ?? cards[0];
  return live ? [live] : [];
}

const TONE: Record<CardStatus['tone'], string> = {
  live: 'bg-accent/12 text-accent',
  break: 'bg-raised text-primary',
  done: 'bg-raised text-primary',
  waiting: 'bg-raised text-muted',
};

export function MatchCard({ card, action = 'Open match' }: { card: Card; action?: 'Open match' | 'Watch as guest' }) {
  const { match, snapshot, failed } = card;
  const teams = teamsOf(match.title);
  const score = snapshot?.score ?? null;
  const status = snapshot ? cardStatus(snapshot) : null;
  return (
    <li className="rounded-md bg-surface p-4" aria-labelledby={`match-${match.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={`match-${match.id}`} className="flex min-w-0 flex-wrap items-center gap-2">
          {teams ? <><TeamBadge name={teams[0]} tone="a" /><span className="text-muted">vs</span><TeamBadge name={teams[1]} tone="b" /></> : <span className="font-semibold">{match.title}</span>}
        </h2>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {status && <span className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium ${TONE[status.tone]}`}>{status.text}</span>}
        {match.simulated && <span className="whitespace-nowrap rounded-sm bg-raised px-1.5 text-xs text-muted">Simulated match</span>}
        {snapshot?.watching !== undefined && <span className="tabular text-xs text-muted">{snapshot.watching} watching</span>}
      </div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        {score ? (
          <p className="tabular" aria-label={`Score ${score.runs} for ${score.wickets} after ${score.overs} overs`}>
            <span className="text-2xl font-bold">{score.runs}/{score.wickets}</span>
            <span className="ml-2 text-base text-muted">({score.overs} of {match.maxOvers})</span>
          </p>
        ) : (
          <p className="text-base text-muted">{failed ? 'Score unavailable right now.' : 'No ball bowled yet.'}</p>
        )}
        <a href={matchHref(match.id)} className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent px-4 font-semibold text-on-accent">
          {action} <span className="sr-only">{match.title}</span><ArrowRight className="h-4 w-4" aria-hidden />
        </a>
      </div>
    </li>
  );
}

/** The signed-out welcome: the name, one line, and the two ways into an account. */
export function Welcome({ onAuth }: { onAuth: (mode: Mode) => void }) {
  return (
    <section aria-labelledby="welcome" className="rounded-md bg-surface p-5">
      <h1 id="welcome" className="text-2xl font-bold">Krikbuzz Live</h1>
      <p className="mt-1 text-base text-muted">Ball-by-ball live cricket with commentary, predictions, chat and answers that show their working.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => onAuth('login')} className="min-h-11 rounded-md bg-accent px-4 font-semibold text-on-accent">Sign in</button>
        <button type="button" onClick={() => onAuth('signup')} className="min-h-11 rounded-md bg-raised px-4 font-semibold text-primary hover:bg-line">Create account</button>
      </div>
    </section>
  );
}

/**
 * Home, the site address. Signed out: the welcome, then the live match with "Watch as guest".
 * Signed in: "Hi, <name>. Choose a match" and every match with "Open match".
 */
export function HomeScreen({ session = null, onAuth = () => undefined }: { session?: Session | null; onAuth?: (mode: Mode) => void }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const refresh = useCallback(async (quiet: boolean) => {
    if (!quiet) setLoad({ kind: 'loading' });
    try {
      setLoad({ kind: 'ready', cards: await loadCards(), at: Date.now() });
    } catch (error) {
      // a quiet refresh that fails keeps the last scores on screen
      if (!quiet) setLoad({ kind: 'error', message: error instanceof ApiError ? error.message : 'Something went wrong.' });
    }
  }, []);

  useEffect(() => {
    void refresh(false);
    const t = window.setInterval(() => void refresh(true), REFRESH_MS);
    return () => window.clearInterval(t);
  }, [refresh]);

  return (
    <main id="main" className="page-x py-4">
      <div className="mx-auto max-w-3xl">
      {!session && <Welcome onAuth={onAuth} />}
      <div className={`flex flex-wrap items-baseline justify-between gap-2 ${session ? '' : 'mt-6'}`}>
        {session
          ? <h1 className="text-xl font-bold">Hi, {session.user.name}. Choose a match</h1>
          : <h2 className="text-xl font-bold">Live now</h2>}
        {load.kind === 'ready' && (
          <p className="flex items-center gap-1 text-xs text-muted">
            <span className="tabular">Updated {clock(load.at)}</span>
            <button type="button" onClick={() => void refresh(false)} aria-label="Refresh the scores" className="flex min-h-11 min-w-11 items-center justify-center rounded-md hover:text-primary">
              <RefreshCw className="h-4 w-4" aria-hidden />
            </button>
          </p>
        )}
      </div>
      <section aria-label="Matches" className="mt-3">
        {load.kind === 'loading' && <div className="rounded-md bg-surface"><Skeleton rows={2} label="Loading matches" /></div>}
        {load.kind === 'error' && <div className="rounded-md bg-surface"><ErrorState title="Matches could not load" message={load.message} onRetry={() => void refresh(false)} /></div>}
        {load.kind === 'ready' && load.cards.length === 0 && (
          <div className="rounded-md bg-surface"><EmptyState title="No matches yet">The server has no match to show right now.</EmptyState></div>
        )}
        {load.kind === 'ready' && load.cards.length > 0 && (
          <ul className="space-y-3">{guestCards(load.cards, session !== null).map((c) => <MatchCard key={c.match.id} card={c} action={session ? 'Open match' : 'Watch as guest'} />)}</ul>
        )}
      </section>
      </div>
    </main>
  );
}
