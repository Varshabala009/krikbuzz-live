import type { BallsPage, MatchDto, SnapshotDto } from '@krikbuzz/shared';
import { AlertTriangle, CheckCircle2, CircleHelp, Info, Loader, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { labelOf } from '../lib/ballText.js';
import { parseMessage } from '../lib/feedClient.js';
import { feedCheck, healthCheck, lastBallCheck, STATE_WORD } from '../lib/status.js';
import type { Check, CheckState, FeedObserved, HealthResult, LastBall } from '../lib/status.js';

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** the state in a word and an icon, never by colour alone */
const LOOK: Record<CheckState, { Icon: typeof Info; cls: string }> = {
  ok: { Icon: CheckCircle2, cls: 'bg-raised text-primary' }, // green is kept for live, selected and main buttons
  problem: { Icon: AlertTriangle, cls: 'bg-raised text-error' },
  unknown: { Icon: CircleHelp, cls: 'bg-raised text-warning' },
  checking: { Icon: Loader, cls: 'bg-raised text-muted' },
  info: { Icon: Info, cls: 'bg-raised text-info' },
};

export function CheckRow({ name, check }: { name: string; check: Check }) {
  const { Icon, cls } = LOOK[check.state];
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3">
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold">{name}</h2>
        <p className="text-sm text-muted">{check.detail}</p>
      </div>
      <p className="flex items-center gap-2 text-right">
        <span className="tabular text-base font-semibold">{check.text}</span>
        <span className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium ${cls}`}>
          <Icon className={`h-4 w-4 ${check.state === 'checking' ? 'motion-safe:animate-spin' : ''}`} aria-hidden />{STATE_WORD[check.state]}
        </span>
      </p>
    </li>
  );
}

/**
 * Public status: no sign-in. Every line is a real check made from this page just now: the
 * health endpoint, a WebSocket to the live feed, and the newest stored ball.
 */
export function StatusScreen() {
  const [health, setHealth] = useState<HealthResult | null>(null);
  const [feed, setFeed] = useState<FeedObserved>({ noMatch: null, phase: 'connecting', startedAt: Date.now(), lastMessageAt: null });
  const [ball, setBall] = useState<LastBall>(null);
  const [now, setNow] = useState(() => Date.now());
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const socket = useRef<WebSocket | null>(null);

  const run = useCallback(async () => {
    socket.current?.close();
    setHealth(null); setBall(null);
    setFeed({ noMatch: null, phase: 'connecting', startedAt: Date.now(), lastMessageAt: null });
    setCheckedAt(Date.now());

    const started = performance.now();
    void api('/api/health').then(
      (body) => setHealth({ ok: true, body, ms: performance.now() - started }),
      (error: unknown) => setHealth({ ok: false, error }),
    );

    let match: MatchDto | undefined;
    try {
      match = (await api<{ matches: MatchDto[] }>('/api/matches')).matches[0];
    } catch {
      const why = 'The match list could not be read, so this was not checked.';
      setFeed((f) => ({ ...f, noMatch: why })); setBall({ kind: 'unknown', why });
      return;
    }
    if (!match) {
      const why = 'The server has no match, so there is nothing to check.';
      setFeed((f) => ({ ...f, noMatch: why })); setBall({ kind: 'unknown', why });
      return;
    }

    // the live feed: a real connection, as the match page makes; hello comes at once, then heartbeats
    try {
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${scheme}://${location.host}/ws?matchId=${encodeURIComponent(match.id)}&since=${match.latestSeq}&extras=1`);
      socket.current = ws;
      ws.onopen = () => setFeed((f) => (socket.current === ws ? { ...f, phase: 'open' } : f));
      ws.onmessage = (event) => {
        if (socket.current !== ws) return;
        const parsed = parseMessage(event.data);
        if (!parsed) return;
        setFeed((f) => ({ ...f, phase: 'open', lastMessageAt: Date.now() }));
        if (parsed.kind === 'feed' && parsed.message.type === 'ball') {
          const b = parsed.message;
          setBall({ kind: 'ball', committedAt: b.committedAt, label: labelOf(b) });
        }
      };
      ws.onclose = () => setFeed((f) => (socket.current === ws ? { ...f, phase: 'closed' } : f));
    } catch {
      setFeed((f) => ({ ...f, phase: 'closed' }));
    }

    // the newest stored ball, read from the API
    try {
      const snap = await api<SnapshotDto>(`/api/matches/${encodeURIComponent(match.id)}`);
      if (snap.latestSeq === 0) { setBall({ kind: 'none' }); return; }
      const page = await api<BallsPage>(`/api/matches/${encodeURIComponent(match.id)}/balls?since=${snap.latestSeq - 1}`);
      const last = page.balls.at(-1);
      setBall((prev) => (prev?.kind === 'ball' && last && prev.committedAt > last.committedAt ? prev
        : last ? { kind: 'ball', committedAt: last.committedAt, label: labelOf(last) }
          : { kind: 'unknown', why: 'The newest ball could not be read.' }));
    } catch {
      setBall({ kind: 'unknown', why: 'The newest ball could not be read.' });
    }
  }, []);

  useEffect(() => {
    void run();
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearInterval(tick); socket.current?.close(); socket.current = null; };
  }, [run]);

  return (
    <main id="main" className="page-x py-4">
      <div className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-bold">Status</h1>
          <p className="flex items-center gap-1 text-xs text-muted">
            {checkedAt !== null && <span className="tabular">Checked at {clock(checkedAt)}</span>}
            <button type="button" onClick={() => void run()} aria-label="Check again" className="flex min-h-11 min-w-11 items-center justify-center rounded-md hover:text-primary">
              <RefreshCw className="h-4 w-4" aria-hidden />
            </button>
          </p>
        </div>
        <p className="mt-1 text-sm text-muted">Checked from this page, just now. Anything that could not be checked says Unknown.</p>
        {/* not a live region: the ages tick every second */}
        <ul className="mt-3 divide-y divide-line rounded-md bg-surface">
          <CheckRow name="Server health" check={healthCheck(health)} />
          <CheckRow name="Live feed connection" check={feedCheck(feed, now)} />
          <CheckRow name="Last ball" check={lastBallCheck(ball, now, clock)} />
        </ul>
      </div>
    </main>
  );
}
