import type { BallDto } from '@krikbuzz/shared';
import { ListOrdered, MessageCircleQuestion, MessagesSquare, Target, Trophy } from 'lucide-react';
import { ChatPanel } from '../components/ChatPanel.js';
import { AskPanel } from '../components/AskPanel.js';
import { useState } from 'react';
import { Feed } from '../components/Feed.js';
import { LeaderboardPanel } from '../components/LeaderboardPanel.js';
import { PredictPanel } from '../components/PredictPanel.js';
import { ScoreHeader } from '../components/ScoreHeader.js';
import { ThisOver } from '../components/ThisOver.js';
import { ErrorState, Skeleton } from '../components/States.js';
import { Tabs } from '../components/Tabs.js';
import type { TabDef } from '../components/Tabs.js';
import { useMatchFeed } from '../hooks/useMatchFeed.js';
import type { Session } from '../lib/session.js';

const TITLE = 'Coastal Comets vs Highland Hawks';

type TabKey = 'feed' | 'predict' | 'chat' | 'ask' | 'leaderboard';
type SideKey = Exclude<TabKey, 'feed'>;

const TABS: readonly TabDef<TabKey>[] = [
  { key: 'feed', label: 'Balls', icon: ListOrdered, mobileOnly: true },
  { key: 'predict', label: 'Predict', icon: Target },
  { key: 'chat', label: 'Chat', icon: MessagesSquare },
  { key: 'ask', label: 'Ask', icon: MessageCircleQuestion },
  { key: 'leaderboard', label: 'Board', icon: Trophy },
];
const SIDE_TABS = TABS.filter((t): t is TabDef<SideKey> => t.key !== 'feed');

/**
 * Changes when the over in progress changes or an over or innings ends: the moments the open
 * over, your picks' status and the leaderboard can change. Panels reload on it, not every ball.
 */
function overKeyOf(ball: BallDto | undefined): string {
  if (!ball) return 'none';
  const ended = (ball.legal && ball.ballInOver === 5) || ball.score.status !== 'in_progress';
  return `${ball.cycle}:${ball.innings}:${ball.over}${ended ? ':end' : ''}`;
}

export function MatchScreen({ matchId, session, onSignIn }: { matchId: string; session: Session | null; onSignIn: () => void }) {
  const { view, announcement, newestSeq, lines, chat, chatKey, retry } = useMatchFeed(matchId);
  const { feed } = view;
  const [tab, setTab] = useState<TabKey>('feed');
  // on a wide screen the feed is always on the left, so the right column shows the other tabs
  const side: SideKey = tab === 'feed' ? 'predict' : tab;
  const overKey = overKeyOf(feed.balls.at(-1));

  return (
    <>
      <ScoreHeader title={TITLE} score={feed.score} balls={feed.balls} newestSeq={newestSeq} connection={view.connection} confirmedAt={view.confirmedAt} offline={view.offline} />
      {/* polite: wickets, boundaries, over ends and connection changes; never every ball */}
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
      <main id="main" className="mx-auto max-w-7xl pb-20 lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:items-start lg:gap-6 lg:px-4 lg:pb-8 xl:grid-cols-[minmax(0,1fr)_520px]">
        <section id="panel-feed" role="tabpanel" aria-label="Ball by ball" className={`rounded-xl lg:mt-4 lg:block lg:border lg:border-line lg:bg-surface ${tab === 'feed' ? '' : 'hidden'}`}>
          <h2 className="px-4 pb-1 pt-3 text-base font-semibold">Ball by ball</h2>
          {view.phase === 'loading' && <Skeleton label="Loading the match" />}
          {view.phase === 'error' && <ErrorState title="Could not load the match" message={view.error ?? 'Please try again.'} onRetry={retry} />}
          {view.phase === 'ready' && <><ThisOver balls={feed.balls} /><Feed balls={feed.balls} newestSeq={newestSeq} lines={lines} /></>}
        </section>

        <aside className={`rounded-xl lg:sticky lg:top-48 lg:mt-4 lg:block lg:border lg:border-line lg:bg-surface ${tab === 'feed' ? 'hidden' : ''}`}>
          <div className="hidden border-b border-line lg:block">
            <Tabs tabs={SIDE_TABS} active={side} onChange={setTab} idPrefix="side" />
          </div>
          <div id={`panel-${side}`} role="tabpanel" aria-label={SIDE_TABS.find((t) => t.key === side)?.label ?? side}>
            {side === 'predict' && <PredictPanel matchId={matchId} session={session} overKey={overKey} balls={feed.balls} onSignIn={onSignIn} />}
            {side === 'chat' && <ChatPanel matchId={matchId} session={session} live={chat} reloadKey={chatKey} onSignIn={onSignIn} />}
            {side === 'ask' && <AskPanel matchId={matchId} session={session} />}
            {side === 'leaderboard' && <LeaderboardPanel matchId={matchId} overKey={overKey} myUserId={session?.user.id ?? null} />}
          </div>
        </aside>
      </main>
      <nav aria-label="Match sections" className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur lg:hidden">
        <Tabs tabs={TABS} active={tab} onChange={setTab} idPrefix="bottom" />
      </nav>
    </>
  );
}
