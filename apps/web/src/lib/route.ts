/**
 * The few pages, by address. The site address opens Home; a match opens at /match/<id> (the live
 * one at /match/demo); /status shows how the service is doing. The old /home address still works:
 * it is sent to "/". The server sends the web app for any page address, so each one works when
 * opened or refreshed directly, and the browser's Back moves between them.
 */
export const DEFAULT_MATCH = 'demo';

export type Route =
  | { page: 'match'; matchId: string }
  | { page: 'home' }
  | { page: 'status' }
  | { page: 'missing' };

/** an address that has moved: the app replaces it in the address bar, so Back never returns to it */
export const MOVED: Record<string, string> = { '/home': '/' };

export const canonicalPath = (pathname: string): string => MOVED[pathname.replace(/\/+$/, '')] ?? pathname;

export function routeOf(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/home') return { page: 'home' };
  if (path === '/status') return { page: 'status' };
  const match = /^\/match\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (match) return { page: 'match', matchId: match[1]! };
  return { page: 'missing' };
}

/** the address that opens a match */
export const matchHref = (matchId: string) => `/match/${encodeURIComponent(matchId)}`;
export const HOME_HREF = '/';
