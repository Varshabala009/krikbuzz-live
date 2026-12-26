import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The repository root (scripts/dist/lib -> ../../..). */
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const ENV_FILE = `${ROOT}.env`;
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

/** `--name value` and bare `--flag` arguments. */
export function parseArgs(argv: string[] = process.argv.slice(2)): Map<string, string> {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (!arg.startsWith('--')) throw new Error(`unexpected argument ${arg}`);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args.set(arg.slice(2), 'true');
    else {
      args.set(arg.slice(2), next);
      i += 1;
    }
  }
  return args;
}

export function intArg(args: Map<string, string>, name: string, fallback: number): number {
  const raw = args.get(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`--${name} must be a positive whole number`);
  return n;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function latestSeq(baseUrl: string, matchId: string): Promise<number> {
  const res = await fetch(`${baseUrl}/api/matches/${matchId}`);
  if (!res.ok) throw new Error(`GET /api/matches/${matchId} returned ${res.status}`);
  return ((await res.json()) as { latestSeq: number }).latestSeq;
}

/** A ball as GET /balls returns it. */
export interface StoredBall {
  seq: number;
  committedAt: number;
  [key: string]: unknown;
}

/** A ball as the WebSocket sends it: the same object plus "type". */
export interface Ball extends StoredBall {
  type: 'ball';
}

export async function ballsSince(baseUrl: string, matchId: string, since: number): Promise<StoredBall[]> {
  const res = await fetch(`${baseUrl}/api/matches/${matchId}/balls?since=${since}`);
  if (!res.ok) throw new Error(`GET /balls returned ${res.status}`);
  return ((await res.json()) as { balls: StoredBall[] }).balls;
}

/**
 * The --url value as an http(s) base URL with no trailing slash. http://, https://, ws:// and
 * wss:// are all accepted (ws becomes http, wss becomes https), so the live link can be given
 * either way. A path such as /ws or /api/health on the end is dropped.
 */
export function baseUrlArg(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`--url ${raw} is not a URL; give http://, https://, ws:// or wss://`);
  }
  const protocol = { 'http:': 'http:', 'https:': 'https:', 'ws:': 'http:', 'wss:': 'https:' }[url.protocol];
  if (!protocol) throw new Error(`--url must start with http://, https://, ws:// or wss://, not ${url.protocol}//`);
  return `${protocol}//${url.host}`;
}

/** The WebSocket URL for an http(s) base URL: http becomes ws, https becomes wss. */
export const wsUrl = (baseUrl: string, query: string) => `${baseUrl.replace(/^http/, 'ws')}/ws?${query}`;

/** Polls until `done()` is true; throws after timeoutMs. */
export async function waitUntil(done: () => boolean | Promise<boolean>, what: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await done())) {
    if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}`);
    await sleep(50);
  }
}
