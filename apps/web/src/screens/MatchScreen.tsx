import { Feed } from '../components/Feed.js';
import { ScoreHeader } from '../components/ScoreHeader.js';
import { ErrorState, Skeleton } from '../components/States.js';
import { useMatchFeed } from '../hooks/useMatchFeed.js';

const TITLE = 'Coastal Comets vs Highland Hawks';

export function MatchScreen({ matchId }: { matchId: string }) {
  const { view, announcement, newestSeq, retry } = useMatchFeed(matchId);
  const { feed } = view;

  return (
    <>
      <ScoreHeader title={TITLE} score={feed.score} connection={view.connection} confirmedAt={view.confirmedAt} offline={view.offline} />
      {/* polite: wickets, boundaries, over ends and connection changes; never every ball */}
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
      <main id="main" className="mx-auto max-w-5xl">
        <section aria-labelledby="feed-title" className="rounded-xl lg:mt-4 lg:border lg:border-line lg:bg-surface">
          <h2 id="feed-title" className="px-4 pb-1 pt-3 text-base font-semibold">Ball by ball</h2>
          {view.phase === 'loading' && <Skeleton label="Loading the match" />}
          {view.phase === 'error' && <ErrorState title="Could not load the match" message={view.error ?? 'Please try again.'} onRetry={retry} />}
          {view.phase === 'ready' && <Feed balls={feed.balls} newestSeq={newestSeq} />}
        </section>
      </main>
    </>
  );
}
