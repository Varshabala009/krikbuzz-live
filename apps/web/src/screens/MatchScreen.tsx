import type { BallDto } from '@krikbuzz/shared';
import { ListOrdered, MessageCircleQuestion, MessagesSquare, Sparkles, Target, Trophy } from 'lucide-react';
import { CatchUpCard } from '../components/CatchUpCard.js';
import { ChatPanel } from '../components/ChatPanel.js';
import { AskPanel } from '../components/AskPanel.js';
import { useState } from 'react';
import { Feed } from '../components/Feed.js';
import { LeaderboardPanel } from '../components/LeaderboardPanel.js';
import { PredictPanel } from '../components/PredictPanel.js';
import { ScoreHeader } from '../components/ScoreHeader.js';
import { ErrorState, Skeleton } from '../components/States.js';
import { Tabs } from '../components/Tabs.js';
import type { TabDef } from '../components/Tabs.js';
import { useMatchFeed } from '../hooks/useMatchFeed.js';
import { useWatching } from '../hooks/useWatching.js';
import { LiveReactions } from '../components/LiveReactions.js';
import { VoiceToggle } from '../components/VoiceToggle.js';
import { useVoiceCommentary } from '../hooks/useVoiceCommentary.js';
import { eventOf } from '../lib/overView.js';

/** the seq of a four, six or wicket that just arrived live (never a replayed one), else null */
export function highlightKeyFor(last: { seq: number } & Parameters<typeof eventOf>[0] | undefined, animateSeq: number): number | null {
  return last && last.seq === animateSeq && eventOf(last) ? last.seq : null;
}
import { liveFor } from '../lib/live.js';
import type { Session } from '../lib/session.js';

const TITLE = 'Coastal Comets vs Highland Hawks';

type TabKey = 'feed' | 'predict' | 'chat' | 'ask' | 'leaderboard';
type SideKey = Exclude<TabKey, 'feed' | 'predict'>;

const TABS: readonly TabDef<TabKey>[] = [
  { key: 'feed', label: 'Balls', icon: ListOrdered, mobileOnly: true },
  { key: 'predict', label: 'Predict', icon: Target },
  { key: 'chat', label: 'Chat', icon: MessagesSquare },
  { key: 'ask', label: 'Ask', icon: MessageCircleQuestion },
  { key: 'leaderboard', label: 'Leaders', icon: Trophy },
];
// wide screens: the prediction card is always shown, so the side tabs are the other three
const SIDE_TABS = TABS.filter((t): t is TabDef<SideKey> => t.key !== 'feed' && t.key !== 'predict');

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
  const { view, announcement, animateSeq, lines, live: liveRaw, chat, chatKey, retry, reactions } = useMatchFeed(matchId);
  const { feed } = view;
  const watching = useWatching(matchId);
  const voice = useVoiceCommentary(feed.balls, animateSeq, view.connection);
  const [tab, setTab] = useState<TabKey>('feed');
  const [side, setSide] = useState<SideKey>('chat');
  const overKey = overKeyOf(feed.balls.at(-1));
  const live = liveFor(feed.balls.at(-1), liveRaw);
  // on a phone the chosen tab decides; on a wide screen the side column keeps its own tab
  const phoneSide: SideKey | null = tab === 'chat' || tab === 'ask' || tab === 'leaderboard' ? tab : null;

  const sidePanel = (key: SideKey) => (
    <>
      {key === 'chat' && <ChatPanel matchId={matchId} session={session} live={chat} reloadKey={chatKey} onSignIn={onSignIn} />}
      {key === 'ask' && <AskPanel matchId={matchId} session={session} onJump={jumpToBall} isLoaded={(seq) => loadedSeqs.has(seq)} />}
      {key === 'leaderboard' && <LeaderboardPanel matchId={matchId} overKey={overKey} myUserId={session?.user.id ?? null} onPredict={showPredict} />}
    </>
  );
  // Ask's source balls: jump to one in the feed (switching to it on a phone), if it is loaded
  const loadedSeqs = new Set(feed.balls.map((b) => b.seq));
  const jumpToBall = (seq: number) => {
    setTab('feed');
    window.requestAnimationFrame(() => {
      const row = document.getElementById(`ball-${seq}`);
      if (!row) return;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      row.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      row.focus({ preventScroll: true });
      row.classList.add('jump-target');
      window.setTimeout(() => row.classList.remove('jump-target'), 1500);
    });
  };
  // from an empty leaderboard: the prediction card (a tab on a phone, always shown when wide)
  const showPredict = () => {
    setTab('predict');
    window.requestAnimationFrame(() => document.getElementById('panel-predict')?.scrollIntoView({ block: 'start' }));
  };
  const predict = <PredictPanel matchId={matchId} session={session} overKey={overKey} balls={feed.balls} live={live} onSignIn={onSignIn} />;

  return (
    <>
      {/* phone: the scoreboard and the tabs stick together at the top, so nothing covers the score */}
      <header className="sticky top-0 z-10 shadow-lg shadow-page">
        <ScoreHeader title={TITLE} score={feed.score} balls={feed.balls} live={live} newestSeq={animateSeq} connection={view.connection} confirmedAt={view.confirmedAt} offline={view.offline} watching={watching} voiceControl={<VoiceToggle enabled={voice.enabled} unavailable={voice.unavailable} onToggle={voice.toggle} />} />
        <nav aria-label="Match sections" className="border-b border-line bg-surface lg:hidden">
          <Tabs tabs={TABS} active={tab} onChange={setTab} idPrefix="top" />
        </nav>
        <CatchUpCard caughtUp={view.caughtUp} />
      </header>
      {/* polite: wickets, boundaries, over ends and connection changes; never every ball */}
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
      <main id="main" className="mx-auto max-w-7xl pb-40 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(380px,440px)] lg:items-start lg:gap-6 lg:px-4 xl:grid-cols-[minmax(0,1fr)_500px]">
        <section id="panel-feed" role="tabpanel" aria-label="Ball by ball" className={`min-w-0 lg:mt-4 lg:block lg:rounded-xl lg:border lg:border-line lg:bg-surface ${tab === 'feed' ? '' : 'hidden'}`}>
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <h2 className="text-base font-semibold">Ball by ball</h2>
            <span className="inline-flex items-center gap-1 text-[13px] text-muted" title="Each line is written by AI from that ball's data and checked; fallback lines are marked Auto">
              <Sparkles className="h-4 w-4" aria-hidden /> AI commentary
            </span>
          </div>
          {view.phase === 'loading' && <Skeleton label="Loading the match" />}
          {view.phase === 'error' && <ErrorState title="Could not load the match" message={view.error ?? 'Please try again.'} onRetry={retry} />}
          {view.phase === 'ready' && <Feed balls={feed.balls} newestSeq={animateSeq} lines={lines} />}
        </section>

        <div className={`min-w-0 space-y-4 lg:sticky lg:top-44 lg:mt-4 lg:block ${tab === 'feed' ? 'hidden' : ''}`}>
          <section id="panel-predict" role="tabpanel" aria-label="Predict" className={`lg:block lg:rounded-xl lg:border lg:border-line lg:bg-surface ${tab === 'predict' ? '' : 'hidden'}`}>
            {predict}
          </section>
          {/* phone: the chosen tab */}
          {phoneSide && <section id={`panel-${phoneSide}`} role="tabpanel" aria-label={phoneSide} className="lg:hidden">{sidePanel(phoneSide)}</section>}
          {/* wide: chat, Ask and leaders under the prediction card */}
          <section className="hidden rounded-xl border border-line bg-surface lg:block" aria-label="Chat, Ask and leaders">
            <div className="border-b border-line"><Tabs tabs={SIDE_TABS} active={side} onChange={setSide} idPrefix="side" /></div>
            <div role="tabpanel" id={`panel-${side}`} aria-label={side}>{sidePanel(side)}</div>
          </section>
        </div>
      </main>
      {/* on every tab: the heart at the bottom right; reactions rise from it */}
      <LiveReactions matchId={matchId} token={session?.token ?? null} incoming={reactions} highlightKey={highlightKeyFor(feed.balls.at(-1), animateSeq)} />
    </>
  );
}
