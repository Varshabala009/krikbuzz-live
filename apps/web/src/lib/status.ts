import { ApiError } from './api.js';

/**
 * The status page's checks, as plain functions of what was really observed. A check is "OK"
 * only when it was verified just now; anything that could not be checked is "Unknown".
 */
export type CheckState = 'checking' | 'ok' | 'problem' | 'unknown' | 'info';
export interface Check { state: CheckState; text: string; detail: string }

export const STATE_WORD: Record<CheckState, string> = { checking: 'Checking', ok: 'OK', problem: 'Problem', unknown: 'Unknown', info: 'Info' };

export type HealthResult = { ok: true; body: unknown; ms: number } | { ok: false; error: unknown };

/** GET /api/health: only {"status":"ok"} counts as OK */
export function healthCheck(result: HealthResult | null): Check {
  if (result === null) return { state: 'checking', text: 'Checking', detail: 'Asking the server…' };
  if (result.ok) {
    const status = (result.body as { status?: unknown } | null)?.status;
    return status === 'ok'
      ? { state: 'ok', text: 'Answering', detail: `The health check answered "ok" in ${Math.round(result.ms)} ms.` }
      : { state: 'unknown', text: 'Unknown', detail: 'The server answered, but not with "ok".' };
  }
  const e = result.error;
  if (e instanceof ApiError && e.status === 0) return { state: 'problem', text: 'Unreachable', detail: 'No answer from the server. It may be down, or this device is offline.' };
  if (e instanceof ApiError) return { state: 'problem', text: `Error ${e.status}`, detail: e.message };
  return { state: 'unknown', text: 'Unknown', detail: 'The health check could not be completed.' };
}

/** what the probe socket has seen so far */
export interface FeedObserved {
  /** no match to connect to, or the match list failed */
  noMatch: string | null;
  phase: 'connecting' | 'open' | 'closed';
  /** when the probe started */
  startedAt: number;
  /** the last message from the live feed (hello, heartbeat or ball), or null */
  lastMessageAt: number | null;
}

/** the server says hello on connect and sends a heartbeat every 15 s */
export const FEED_ANSWER_MS = 8_000;
export const FEED_QUIET_MS = 40_000;

export function feedCheck(o: FeedObserved, now: number): Check {
  if (o.noMatch) return { state: 'unknown', text: 'Unknown', detail: o.noMatch };
  if (o.lastMessageAt !== null) {
    const quiet = now - o.lastMessageAt;
    if (o.phase === 'closed') return { state: 'problem', text: 'Disconnected', detail: `The live feed closed the connection. Last message ${ageText(quiet)}.` };
    if (quiet > FEED_QUIET_MS) return { state: 'problem', text: 'Quiet', detail: `Connected, but no message for ${ageText(quiet, false)}.` };
    return { state: 'ok', text: 'Connected', detail: `The live feed is answering. Last message ${ageText(quiet)}.` };
  }
  if (o.phase === 'closed') return { state: 'problem', text: 'Cannot connect', detail: 'The live feed connection was refused or dropped.' };
  if (now - o.startedAt > FEED_ANSWER_MS) return { state: 'problem', text: 'No answer', detail: `No message from the live feed after ${Math.round(FEED_ANSWER_MS / 1000)} s.` };
  return { state: 'checking', text: 'Checking', detail: 'Connecting to the live feed…' };
}

/** the newest stored ball: its time (server clock) and age (this device's clock) */
export type LastBall = { kind: 'ball'; committedAt: number; label: string } | { kind: 'none' } | { kind: 'unknown'; why: string } | null;

export function lastBallCheck(b: LastBall, now: number, clock: (ms: number) => string): Check {
  if (b === null) return { state: 'checking', text: 'Checking', detail: 'Reading the newest ball…' };
  if (b.kind === 'unknown') return { state: 'unknown', text: 'Unknown', detail: b.why };
  if (b.kind === 'none') return { state: 'info', text: 'No ball yet', detail: 'No ball is stored for this match yet.' };
  return { state: 'info', text: ageText(now - b.committedAt), detail: `Ball ${b.label}, recorded at ${clock(b.committedAt)} (server time).` };
}

/** "just now", "12 s ago", "4 min ago", "2 h ago"; a little clock skew reads as "just now" */
export function ageText(ms: number, ago = true): string {
  const s = Math.floor(ms / 1000);
  const tail = ago ? ' ago' : '';
  if (s < 2) return ago ? 'just now' : '1 s';
  if (s < 60) return `${s} s${tail}`;
  if (s < 3600) return `${Math.floor(s / 60)} min${tail}`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h${tail}`;
  return `${Math.floor(s / 86_400)} d${tail}`;
}
