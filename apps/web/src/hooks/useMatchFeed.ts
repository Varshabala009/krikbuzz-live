import type { BallsPage, ChatMessageDto, LiveDto, SnapshotDto } from '@krikbuzz/shared';
import { parseLive } from '../lib/live.js';
import { animateSeqFor } from '../lib/overView.js';
import { useEffect, useMemo, useState, useSyncExternalStore, useRef } from 'react';
import { announcementFor } from '../lib/announce.js';
import { MAX_CHAT_SHOWN, parseChat } from '../lib/chat.js';
import { addLine, parseCommentary } from '../lib/commentary.js';
import { parseReactions } from '../lib/reactions.js';
import type { CommentaryLines } from '../lib/commentary.js';
import { api } from '../lib/api.js';
import { FeedClient } from '../lib/feedClient.js';
import type { Connection, FeedDeps, SocketLike } from '../lib/feedClient.js';

const CONNECTION_WORDS: Partial<Record<Connection, string>> = {
  reconnecting: 'Connection lost. Reconnecting.',
  stale: 'Score may be out of date.',
  live: 'Live again.',
};

function socketUrl(matchId: string, since: number): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  // extras=1: our app also gets hello, gap and heartbeat messages (the plain URL is balls only)
  return `${scheme}://${location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}&extras=1`;
}

/** A real WebSocket behind the small SocketLike interface the FeedClient (and its tests) use. */
function browserSocket(url: string): SocketLike {
  const ws = new WebSocket(url);
  const socket: SocketLike = { onopen: null, onmessage: null, onclose: null, onerror: null, close: () => ws.close() };
  ws.onopen = () => socket.onopen?.();
  ws.onmessage = (event) => socket.onmessage?.({ data: event.data });
  ws.onclose = () => socket.onclose?.();
  ws.onerror = () => socket.onerror?.();
  return socket;
}

/**
 * The page's one connection to a match: the FeedClient holds the protocol; this hook only
 * wires it to the browser (WebSocket, fetch, timers, online/offline) and to React.
 */
export function useMatchFeed(matchId: string) {
  const [announcement, setAnnouncement] = useState('');
  const [newestSeq, setNewestSeq] = useState(0);
  // the ball that may animate: one that arrived on its own while live, never a replayed batch
  const [animateSeq, setAnimateSeq] = useState(0);
  const isLive = useRef(false);
  // commentary arrives after its ball, as its own message; replayed balls already carry theirs
  const [lines, setLines] = useState<CommentaryLines>(() => new Map());
  const [chat, setChat] = useState<readonly ChatMessageDto[]>([]);
  // over and partnership totals from the server (snapshot, then each extras commentary message)
  const [live, setLive] = useState<LiveDto | null>(null);
  // counts live connections: chat history reloads after each reconnect (live chat is not replayed)
  const [liveCount, setLiveCount] = useState(0);
  // the latest reaction totals (extras only; never stored, never replayed)
  const [reactions, setReactions] = useState<{ id: number; counts: Record<string, unknown> } | null>(null);

  const client = useMemo(() => {
    const deps: FeedDeps = {
      fetchSnapshot: async () => {
        const snapshot = await api<SnapshotDto>(`/api/matches/${encodeURIComponent(matchId)}`);
        setLive(snapshot.live ?? null);
        return snapshot;
      },
      fetchBalls: (since) => api<BallsPage>(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`),
      openSocket: (since) => browserSocket(socketUrl(matchId, since)),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (id) => window.clearTimeout(id as number),
      now: () => Date.now(),
      random: () => Math.random(),
      onApplied: (balls) => {
        const text = announcementFor(balls);
        if (text) setAnnouncement(text);
        setNewestSeq(balls.at(-1)?.seq ?? 0);
        setAnimateSeq(animateSeqFor(balls, isLive.current));
      },
      onOther: (message) => {
        const line = parseCommentary(message);
        if (line) setLines((prev) => addLine(prev, line.seq, { text: line.text, source: line.source, ...(line.writtenLive ? { writtenLive: true as const } : {}) }));
        const totals = parseLive(message);
        if (totals) setLive((prev) => (prev && prev.seq > totals.seq ? prev : totals));
        // reactions are not chat: kept apart, never stored or replayed
        const reactionCounts = parseReactions(message);
        if (reactionCounts) setReactions((prev) => ({ id: (prev?.id ?? 0) + 1, counts: reactionCounts }));
        const chatMessage = parseChat(message);
        if (chatMessage) setChat((prev) => [...prev, chatMessage].slice(-MAX_CHAT_SHOWN));
      },
    };
    return new FeedClient(deps);
  }, [matchId]);

  const view = useSyncExternalStore(
    (listener) => client.subscribe(listener),
    () => client.current,
  );

  useEffect(() => {
    void client.start();
    const online = () => client.setOffline(false);
    const offline = () => client.setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    if (!navigator.onLine) client.setOffline(true);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      client.stop();
    };
  }, [client]);

  // announce connection changes once each, not on every render
  const [lastConnection, setLastConnection] = useState<Connection>(view.connection);
  useEffect(() => {
    isLive.current = view.connection === 'live';
    if (view.connection === lastConnection) return;
    const words = CONNECTION_WORDS[view.connection];
    // "Live again" only after a real loss, not on the first connect
    if (words && !(view.connection === 'live' && (lastConnection === 'connecting' || lastConnection === 'catching_up'))) setAnnouncement(words);
    if (view.connection === 'live') setLiveCount((n) => n + 1);
    setLastConnection(view.connection);
  }, [view.connection, lastConnection]);

  return { view, announcement, newestSeq, animateSeq, lines, live, chat, reactions, chatKey: String(liveCount), retry: () => void client.start() };
}
