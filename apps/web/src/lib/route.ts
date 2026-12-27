/**
 * The few pages, by address. The site address itself opens the live match, as it always has;
 * /home lists the matches and /status shows how the service is doing. The server sends the
 * web app for any page address, so these work when opened or refreshed directly.
 */
export const DEFAULT_MATCH = 'demo';

export type Route =
  | { page: 'match'; matchId: string }
  | { page: 'home' }
  | { page: 'status' }
  | { page: 'missing' };

export function routeOf(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { page: 'match', matchId: DEFAULT_MATCH };
  if (path === '/home') return { page: 'home' };
  if (path === '/status') return { page: 'status' };
  const match = /^\/match\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (match) return { page: 'match', matchId: match[1]! };
  return { page: 'missing' };
}

/** the address that opens a match: the site address for the main one */
export const matchHref = (matchId: string) => (matchId === DEFAULT_MATCH ? '/' : `/match/${encodeURIComponent(matchId)}`);
