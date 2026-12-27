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
import { useWide } from '../hooks/useWide.js';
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

type PanelKey = 'predict' | 'chat' | 'ask' | 'board';
type TabKey = 'feed' | PanelKey;

/** the phone's bottom bar: the feed and the four panels */
const PHONE_TABS: readonly TabDef<TabKey>[] = [
  { key: 'feed', label: 'Feed', icon: ListOrdered },
  { key: 'predict', label: 'Predict', icon: Target },
  { key: 'chat', label: 'Chat', icon: MessagesSquare },
  { key: 'ask', label: 'Ask', icon: MessageCircleQuestion },
  { key: 'board', label: 'Board', icon: Trophy },
];
/** wide screens: the feed is always shown, so the side panel's tabs are the four panels */
const SIDE_TABS = PHONE_TABS.filter((t): t is TabDef<PanelKey> => t.key !== 'feed');

/**
 * Changes when the over in progress changes or an over or innings ends: the moments the open
 * over, your picks' status and the leaderboard can change. Panels reload on it, not every ball.
 */
function overKeyOf(ball: BallDto | undefined): string {
  if (!ball) return 'none';
  const ended = (ball.legal && ball.ballInOver === 5) || ball.score.status !== 'in_progress';
  return `${ball.cycle}:${ball.innings}:${ball.over}${ended ? ':end' : ''}`;
}

/**
 * The live match. Phone: the compact score sticks to the top, the feed or one panel below it,
 * and the tabs at the bottom. Wide screens: the score across the top, the feed as the wide main
 * column and one side panel with tabs; the page itself never scrolls, and the feed and the panel
 * each scroll on their own (reaching the end of one never moves the other).
 */
export function MatchScreen({ matchId, session, onSignIn }: { matchId: string; session: Session | null; onSignIn: () => void }) {
  const { view, announcement, animateSeq, lines, live: liveRaw, chat, chatKey, retry, reactions } = useMatchFeed(matchId);
  const { feed } = view;
  const watching = useWatching(matchId);
  const voice = useVoiceCommentary(feed.balls, animateSeq, view.connection);
  const wide = useWide();
  const [tab, setTab] = useState<TabKey>('feed');
  const [side, setSide] = useState<PanelKey>('predict');
  const overKey = overKeyOf(feed.balls.at(-1));
  const live = liveFor(feed.balls.at(-1), liveRaw);
  // one panel at a time, mounted once: the side panel's own tab when wide, the bottom tab on a phone
  const panel: PanelKey | null = wide ? side : tab === 'feed' ? null : tab;
  const feedShown = wide || tab === 'feed';
  // phone and tablet, Chat and Ask: their message box is pinned above the tabs, and the heart above it
  const composerTab = !wide && (tab === 'chat' || tab === 'ask');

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
  // from an empty leaderboard: the prediction card
  const showPredict = () => { if (wide) setSide('predict'); else setTab('predict'); };

  const panelBody = (key: PanelKey) => (
    <>
      {key === 'predict' && <PredictPanel matchId={matchId} session={session} overKey={overKey} balls={feed.balls} live={live} onSignIn={onSignIn} />}
      {key === 'chat' && <ChatPanel matchId={matchId} session={session} live={chat} reloadKey={chatKey} onSignIn={onSignIn} />}
      {key === 'ask' && <AskPanel matchId={matchId} session={session} onJump={jumpToBall} isLoaded={(seq) => loadedSeqs.has(seq)} />}
      {key === 'board' && <LeaderboardPanel matchId={matchId} overKey={overKey} myUserId={session?.user.id ?? null} onPredict={showPredict} />}
    </>
  );

  return (
    <>
      {/* phone: the scoreboard sticks to the top, so nothing covers the score */}
      <header className="sticky top-0 z-20 lg:static">
        <ScoreHeader title={TITLE} score={feed.score} balls={feed.balls} live={live} newestSeq={animateSeq} connection={view.connection} confirmedAt={view.confirmedAt} offline={view.offline} watching={watching} voiceControl={<VoiceToggle enabled={voice.enabled} unavailable={voice.unavailable} onToggle={voice.toggle} />} />
        <CatchUpCard caughtUp={view.caughtUp} />
      </header>
      {/* polite: wickets, boundaries, over ends and connection changes; never every ball */}
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
      {/* bottom space: the tabs, and on other tabs the heart too, so the last row scrolls clear of it.
          Wide: the feed, a 72 px lane for the heart, and the side panel */}
      <main id="main" className={`page-x pt-3 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_var(--lane-w)_var(--side-w)] lg:gap-0 lg:py-4 lg:pb-4 ${composerTab ? 'pb-[calc(var(--tabbar-h)+env(safe-area-inset-bottom))]' : 'pb-[calc(var(--tabbar-h)+8.5rem+env(safe-area-inset-bottom))]'}`}>
        <section id="panel-feed" role="tabpanel" aria-label="Ball by ball" className={`min-w-0 rounded-md bg-surface lg:flex lg:min-h-0 lg:flex-col ${feedShown ? '' : 'hidden'}`}>
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h2 className="text-base font-semibold">Ball by ball</h2>
            <span className="inline-flex items-center gap-1 text-xs text-muted" title="Each line is written by AI from that ball's data and checked; fallback lines are marked Auto">
              <Sparkles className="h-4 w-4" aria-hidden /> AI commentary
            </span>
          </div>
          <div className="lg:scroll-own lg:min-h-0 lg:flex-1" data-scroll="feed">
            {view.phase === 'loading' && <Skeleton label="Loading the match" />}
            {view.phase === 'error' && <ErrorState title="Could not load the match" message={view.error ?? 'Please try again.'} onRetry={retry} />}
            {view.phase === 'ready' && <Feed balls={feed.balls} newestSeq={animateSeq} lines={lines} />}
          </div>
        </section>

        {panel && (
          <section aria-label="Predict, chat, Ask and the board" className="min-w-0 rounded-md bg-surface lg:col-start-3 lg:flex lg:min-h-0 lg:flex-col">
            {wide && <div className="border-b border-line px-2"><Tabs tabs={SIDE_TABS} active={side} onChange={setSide} idPrefix="side" label="Match panels" /></div>}
            <div role="tabpanel" id={`panel-${panel}`} aria-labelledby={`${wide ? 'side' : 'bottom'}-tab-${panel}`} className={`lg:min-h-0 lg:flex-1 ${panel === 'chat' || panel === 'ask' ? 'lg:flex lg:flex-col' : 'lg:scroll-own'}`} data-scroll="panel">
              {panelBody(panel)}
            </div>
          </section>
        )}
      </main>
      {/* phone: the tabs at the bottom, always reachable with a thumb */}
      <nav aria-label="Match sections" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="page-x"><Tabs tabs={PHONE_TABS} active={tab} onChange={setTab} idPrefix="bottom" label="Match sections" bar /></div>
      </nav>
      {/* rendered once, at the screen level and fixed to the screen, outside the feed and the panels */}
      <LiveReactions matchId={matchId} token={session?.token ?? null} incoming={reactions} highlightKey={highlightKeyFor(feed.balls.at(-1), animateSeq)} above={composerTab ? 'composer' : null} />
    </>
  );
}
