import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** apps/web/dist, found the same way from src/ (tests) and dist/ (built). */
export const WEB_DIST = fileURLToPath(new URL('../../web/dist/', import.meta.url));

/**
 * Serves the built web app from the same origin as the API, so the browser needs no CORS and
 * the WebSocket URL is just /ws on the page's own host. Skipped when the web app is not built
 * (server-only tests and runs), and then every unknown path stays a JSON 404.
 */
export async function webAppRoutes(app: FastifyInstance, opts: { root: string }): Promise<void> {
  await app.register(fastifyStatic, {
    root: opts.root,
    // hashed file names under /assets never change, so they can be cached for a year;
    // index.html must be checked every time or a deploy would not reach open phones
    cacheControl: false,
    setHeaders: (reply, path) => {
      reply.header('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
}

export function webRootIfBuilt(root: string = WEB_DIST): string | null {
  return existsSync(`${root}index.html`) ? root : null;
}

/** A page the web app routes itself: a GET for HTML outside /api and /ws. */
export function isAppPage(method: string, url: string, accept: string | undefined): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  if (url === '/api' || url.startsWith('/api/') || url.startsWith('/ws')) return false;
  return (accept ?? '').includes('text/html');
}
