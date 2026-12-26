import type { LeaderboardDto } from '@krikbuzz/shared';
import { useResource } from '../hooks/useResource.js';
import { api } from '../lib/api.js';
import { EmptyState, ErrorState, Skeleton } from './States.js';

/** Totals from the server (user_points); reloaded when an over ends. Ties share a rank. */
export function LeaderboardPanel({ matchId, overKey, myUserId, onPredict }: { matchId: string; overKey: string; myUserId: number | null; onPredict?: () => void }) {
  const board = useResource(() => api<LeaderboardDto>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`), overKey);
  if (board.loading && !board.data) return <Skeleton rows={4} label="Loading the leaderboard" />;
  if (board.error && !board.data) return <ErrorState title="Could not load the leaderboard" message={board.error} onRetry={board.reload} />;
  const rows = board.data?.leaderboard ?? [];
  if (rows.length === 0) {
    return (
      <EmptyState title="No points yet" action={onPredict ? { label: 'Make a pick', onClick: onPredict } : undefined}>
        Fans get on the board by predicting an over: 10 points for the right range, 3 for the one next to it. Points appear when that over ends.
      </EmptyState>
    );
  }
  return <LeaderboardTable rows={rows} myUserId={myUserId} />;
}

/** The board as the server sent it: only real fans, never padded with invented ones. */
export function LeaderboardTable({ rows, myUserId }: { rows: LeaderboardDto['leaderboard']; myUserId: number | null }) {
  return (
    <div className="p-4">
      <table className="w-full text-base">
        <caption className="sr-only">Leaderboard, highest points first. Updated after each over.</caption>
        <thead>
          <tr className="text-left text-[13px] text-muted">
            <th scope="col" className="w-12 pb-2 font-medium">Rank</th>
            <th scope="col" className="pb-2 font-medium">Fan</th>
            <th scope="col" className="pb-2 text-right font-medium">Points</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const me = r.userId === myUserId;
            return (
              <tr key={r.userId} className={`border-t border-line transition-colors ${me ? 'bg-accent/10 hover:bg-accent/15' : 'hover:bg-raised'}`}>
                <td className="tabular py-2">{r.rank}</td>
                <td className="py-2">{r.name}{me && <span className="ml-1 text-[13px] text-accent">(you)</span>}</td>
                <td className="tabular py-2 text-right font-semibold">{r.points}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* only real fans are listed; with one, an invitation instead of invented rivals */}
      {rows.length === 1 && (
        <p className="mt-3 rounded-lg border border-line bg-raised p-3 text-[15px] text-muted">
          {rows[0]!.userId === myUserId ? 'Only you so far.' : 'Only one fan so far.'} <span className="font-semibold text-primary">Share the link to challenge friends.</span>
        </p>
      )}
    </div>
  );
}
