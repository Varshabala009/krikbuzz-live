import { readFileSync } from 'node:fs';
import type { MatchDto, SnapshotDto } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.js';
import { ApiError } from '../src/lib/api.js';
import { cardStatus } from '../src/lib/matchCard.js';
import { DEFAULT_MATCH, matchHref, routeOf } from '../src/lib/route.js';
import { ageText, FEED_ANSWER_MS, FEED_QUIET_MS, feedCheck, healthCheck, lastBallCheck, STATE_WORD } from '../src/lib/status.js';
import type { FeedObserved } from '../src/lib/status.js';
import { HomeScreen, loadCards, MatchCard } from '../src/screens/HomeScreen.js';
import { CheckRow, StatusScreen } from '../src/screens/StatusScreen.js';
import { score } from './helpers.js';

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const match = (over: Partial<MatchDto> = {}): MatchDto => ({ id: 'demo', title: 'Coastal Comets vs Highland Hawks', simulated: true, maxOvers: 20, latestSeq: 40, cycle: 1, ...over });
const snapshot = (over: Partial<SnapshotDto> = {}): SnapshotDto => ({ ...match(), oldestSeq: 1, score: score(62, 40, { wickets: 2 }), ...over });

describe('addresses', () => {
  it('the site address still opens the live match directly', () => {
    expect(routeOf('/')).toEqual({ page: 'match', matchId: DEFAULT_MATCH });
    expect(routeOf('')).toEqual({ page: 'match', matchId: DEFAULT_MATCH });
    expect(matchHref(DEFAULT_MATCH)).toBe('/');
  });
  it('/home, /status and /match/<id>; anything else is "not found", never a guess', () => {
    expect(routeOf('/home')).toEqual({ page: 'home' });
    expect(routeOf('/home/')).toEqual({ page: 'home' });
    expect(routeOf('/status')).toEqual({ page: 'status' });
    expect(routeOf('/match/final-2')).toEqual({ page: 'match', matchId: 'final-2' });
    expect(matchHref('final-2')).toBe('/match/final-2');
    for (const p of ['/admin', '/match/', '/match/a/b', '/match/<x>']) expect(routeOf(p), p).toEqual({ page: 'missing' });
  });
  it('the server sends the app for these page addresses (its fallback covers any page outside /api and /ws)', () => {
    const fallback = readFileSync(new URL('../../server/src/webApp.ts', import.meta.url), 'utf8');
    expect(fallback).toContain("if (url === '/api' || url.startsWith('/api/') || url.startsWith('/ws')) return false;");
  });
});

describe('the top bar', () => {
  // the top bar reads the saved session; there is no browser storage when rendering in a test
  globalThis.localStorage ??= { getItem: () => null, setItem: () => undefined, removeItem: () => undefined } as unknown as Storage;
  const bar = (page: 'home' | 'status') => renderToStaticMarkup(<App route={{ page }} />);
  it('small Home and Status links, plain links that work on a phone, 44 px tall, with the current page marked', () => {
    const out = bar('home');
    expect(out).toMatch(/<a href="\/home" aria-current="page" class="flex min-h-11 items-center rounded-md px-2 text-sm/);
    expect(out).toMatch(/<a href="\/status" class="flex min-h-11 items-center rounded-md px-2 text-sm/);
    expect(out).toContain('<a href="/" class="flex min-h-11 items-center whitespace-nowrap font-semibold">Krikbuzz Live</a>');
    expect(bar('status')).toMatch(/<a href="\/status" aria-current="page"/);
    // the phone keeps room for them: the sign-in word is read out but only shown from sm up
    expect(out).toContain('<span class="sr-only sm:not-sr-only">Sign in</span>');
  });
  it('the match keeps its one-screen desktop layout; Home and Status are pages that scroll', () => {
    expect(bar('home')).toMatch(/^<div class="min-h-dvh">/);
    expect(src('App.tsx')).toContain("isMatch ? 'min-h-dvh lg:relative lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden' : 'min-h-dvh'");
  });
});

describe('home', () => {
  it('loads the matches, then each one\'s live score from its own snapshot', async () => {
    const asked: string[] = [];
    const get = async <T,>(path: string): Promise<T> => {
      asked.push(path);
      if (path === '/api/matches') return { matches: [match(), match({ id: 'b', title: 'A vs B' })] } as T;
      if (path === '/api/matches/b') throw new ApiError(500, 'INTERNAL', 'boom');
      return snapshot() as T;
    };
    const cards = await loadCards(get);
    expect(asked).toEqual(['/api/matches', '/api/matches/demo', '/api/matches/b']);
    expect(cards.map((c) => [c.match.id, c.snapshot?.score?.runs ?? null, c.failed])).toEqual([['demo', 62, false], ['b', null, true]]);
  });

  it('a failed match list is an error (the page shows its error state)', async () => {
    await expect(loadCards(async () => { throw new ApiError(0, 'NETWORK', 'No connection.'); })).rejects.toThrow('No connection.');
  });

  it('a card: teams, the live score from the server, status, "Simulated match" and an Open button', () => {
    const out = renderToStaticMarkup(<MatchCard card={{ match: match(), snapshot: snapshot({ watching: 3 }), failed: false }} />);
    expect(out).toContain('>CC<'); expect(out).toContain('>HH<');
    expect(out).toContain('Coastal Comets'); expect(out).toContain('Highland Hawks');
    expect(out).toContain('>62/2<');
    expect(out).toContain('(6.4 of 20)');
    expect(out).toContain('Live · Innings 1');
    expect(out).toContain('Simulated match');
    expect(out).toContain('3 watching');
    expect(out).toMatch(/<a href="\/" class="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent px-4 font-semibold text-on-accent">Open <span class="sr-only">Coastal Comets vs Highland Hawks<\/span>/);
  });

  it('a card with no score says so, and never invents one', () => {
    const failed = renderToStaticMarkup(<MatchCard card={{ match: match(), snapshot: null, failed: true }} />);
    expect(failed).toContain('Score unavailable right now.');
    expect(failed).not.toMatch(/\d+\/\d+/);
    const fresh = renderToStaticMarkup(<MatchCard card={{ match: match({ simulated: false }), snapshot: snapshot({ score: null }), failed: false }} />);
    expect(fresh).toContain('No ball bowled yet.');
    expect(fresh).toContain('Not started');
    expect(fresh).not.toContain('Simulated match');
  });

  it('status words from the server\'s own score', () => {
    expect(cardStatus({ score: null })).toEqual({ tone: 'waiting', text: 'Not started' });
    expect(cardStatus({ score: { ...score(140, 120), status: 'innings_complete' } })).toEqual({ tone: 'break', text: 'Innings break' });
    expect(cardStatus({ score: { ...score(150, 110), status: 'match_complete', result: { kind: 'won_by_wickets', margin: 4 } } }).text).toBe('Side batting second won by 4 wickets.');
    expect(cardStatus({ score: { ...score(150, 110), status: 'match_complete', result: null } }).text).toBe('Match over');
  });

  it('loading first (then empty and error states from the shared components)', () => {
    expect(renderToStaticMarkup(<HomeScreen />)).toContain('aria-label="Loading matches"');
    const file = src('screens/HomeScreen.tsx');
    expect(file).toContain('<EmptyState title="No matches yet">');
    expect(file).toContain('<ErrorState title="Matches could not load" message={load.message} onRetry=');
  });
});

describe('status: real checks only, and "Unknown" when something cannot be checked', () => {
  it('server health is OK only for an "ok" answer from /api/health', () => {
    expect(healthCheck(null).state).toBe('checking');
    expect(healthCheck({ ok: true, body: { status: 'ok' }, ms: 12.4 })).toEqual({ state: 'ok', text: 'Answering', detail: 'The health check answered "ok" in 12 ms.' });
    for (const body of [{ status: 'degraded' }, null, 'ok', {}]) expect(healthCheck({ ok: true, body, ms: 5 }).state).toBe('unknown');
    expect(healthCheck({ ok: false, error: new ApiError(0, 'NETWORK', 'x') })).toMatchObject({ state: 'problem', text: 'Unreachable' });
    expect(healthCheck({ ok: false, error: new ApiError(503, 'HTTP', 'The server answered 503.') })).toMatchObject({ state: 'problem', text: 'Error 503' });
    expect(healthCheck({ ok: false, error: new Error('weird') }).state).toBe('unknown');
  });

  it('the live feed is OK only after a real message on a real connection', () => {
    const base: FeedObserved = { noMatch: null, phase: 'connecting', startedAt: 0, lastMessageAt: null };
    expect(feedCheck(base, 1000).state).toBe('checking');
    expect(feedCheck({ ...base, phase: 'open' }, 1000).state).toBe('checking'); // open but silent is not OK
    expect(feedCheck(base, FEED_ANSWER_MS + 1)).toMatchObject({ state: 'problem', text: 'No answer' });
    expect(feedCheck({ ...base, phase: 'closed' }, 500)).toMatchObject({ state: 'problem', text: 'Cannot connect' });
    expect(feedCheck({ ...base, phase: 'open', lastMessageAt: 1000 }, 4000)).toMatchObject({ state: 'ok', text: 'Connected', detail: 'The live feed is answering. Last message 3 s ago.' });
    expect(feedCheck({ ...base, phase: 'open', lastMessageAt: 0 }, FEED_QUIET_MS + 5000)).toMatchObject({ state: 'problem', text: 'Quiet' });
    expect(feedCheck({ ...base, phase: 'closed', lastMessageAt: 0 }, 2000)).toMatchObject({ state: 'problem', text: 'Disconnected' });
    expect(feedCheck({ ...base, noMatch: 'The match list could not be read, so this was not checked.' }, 0)).toMatchObject({ state: 'unknown', text: 'Unknown' });
  });

  it('last ball: its real time and age, "No ball yet", or "Unknown"; never "OK"', () => {
    const clock = (ms: number) => `T${ms}`;
    expect(lastBallCheck(null, 0, clock).state).toBe('checking');
    expect(lastBallCheck({ kind: 'none' }, 0, clock)).toMatchObject({ state: 'info', text: 'No ball yet' });
    expect(lastBallCheck({ kind: 'unknown', why: 'The newest ball could not be read.' }, 0, clock)).toEqual({ state: 'unknown', text: 'Unknown', detail: 'The newest ball could not be read.' });
    expect(lastBallCheck({ kind: 'ball', committedAt: 10_000, label: '6.4' }, 250_000, clock)).toEqual({ state: 'info', text: '4 min ago', detail: 'Ball 6.4, recorded at T10000 (server time).' });
    expect(ageText(500)).toBe('just now');
    expect(ageText(-3000)).toBe('just now'); // a clock a little ahead
    expect(ageText(45_000)).toBe('45 s ago');
    expect(ageText(2 * 3600_000)).toBe('2 h ago');
    expect(ageText(3 * 86_400_000)).toBe('3 d ago');
  });

  it('each row says its state in words and an icon, not colour alone; OK is not green', () => {
    const out = renderToStaticMarkup(<CheckRow name="Server health" check={{ state: 'unknown', text: 'Unknown', detail: 'x' }} />);
    expect(out).toContain('Server health');
    expect(out).toContain('lucide-circle-question-mark');
    expect(out).toMatch(/>Unknown<\/span><span class="[^"]*"><svg[\s\S]*?<\/svg>Unknown<\/span>/);
    expect(STATE_WORD.ok).toBe('OK');
    expect(src('screens/StatusScreen.tsx')).toContain("ok: { Icon: CheckCircle2, cls: 'bg-raised text-primary' }");
  });

  it('public: the page needs no sign-in and uses only existing endpoints', () => {
    const file = src('screens/StatusScreen.tsx');
    expect(file).not.toMatch(/token|session|authorization/i);
    const endpoints = [...file.matchAll(/api(?:<[^>]+>)?\(`?'?(\/api\/[^`'?$]*)/g)].map((m) => m[1]);
    expect(new Set(endpoints)).toEqual(new Set(['/api/health', '/api/matches', '/api/matches/']));
    expect(file).toContain('/ws?matchId=');
    const out = renderToStaticMarkup(<StatusScreen />);
    for (const name of ['Server health', 'Live feed connection', 'Last ball']) expect(out).toContain(name);
    expect(out).not.toContain('>OK<'); // nothing has been checked yet on first paint
  });
});
