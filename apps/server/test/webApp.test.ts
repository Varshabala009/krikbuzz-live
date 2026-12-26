import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { isAppPage, webRootIfBuilt } from '../src/webApp.js';

describe('serving the web app', () => {
  let root: string;
  beforeAll(() => {
    root = `${mkdtempSync(join(tmpdir(), 'kb-web-'))}/`;
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(join(root, 'assets', 'index-abc.js'), 'console.log(1)');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('serves index.html at / and for any page the app routes itself', async () => {
    const app = await buildApp({ webRoot: root });
    for (const url of ['/', '/status', '/some/page']) {
      const res = await app.inject({ method: 'GET', url, headers: { accept: 'text/html,application/xhtml+xml' } });
      expect(res.statusCode, url).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.body).toContain('<title>app</title>');
    }
  });

  it('caches hashed assets for a year and index.html never without a check', async () => {
    const app = await buildApp({ webRoot: root });
    const asset = await app.inject({ method: 'GET', url: '/assets/index-abc.js' });
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const page = await app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } });
    expect(page.headers['cache-control']).toBe('no-cache');
  });

  it('sends no header that would block the microphone or speech on the page (voice Ask)', async () => {
    const app = await buildApp({ webRoot: root });
    const page = await app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } });
    expect(page.statusCode).toBe(200);
    const blocking = ['permissions-policy', 'feature-policy'].filter((h) => /microphone|speaker/i.test(String(page.headers[h] ?? '')));
    expect(blocking).toEqual([]);
    // a Content-Security-Policy would not block the mic, but a connect-src one could block the API; none is sent
    expect(page.headers['content-security-policy']).toBeUndefined();
    await app.close();
  });

  it('keeps the JSON 404 for API paths and for non-HTML requests', async () => {
    const app = await buildApp({ webRoot: root });
    for (const [url, accept] of [['/api/nope', 'text/html'], ['/missing.js', '*/*'], ['/ws', 'text/html']] as const) {
      const res = await app.inject({ method: 'GET', url, headers: { accept } });
      expect(res.statusCode, url).toBe(404);
      expect(res.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
    }
    const health = await app.inject({ method: 'GET', url: '/api/health', headers: { accept: 'text/html' } });
    expect(health.json()).toEqual({ status: 'ok' });
  });

  it('without a built web app, / is the JSON 404 as before', async () => {
    const app = await buildApp({ webRoot: null });
    const res = await app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } });
    expect(res.statusCode).toBe(404);
    expect(webRootIfBuilt(join(root, 'nothing-here/'))).toBeNull();
    expect(webRootIfBuilt(root)).toBe(root);
  });

  it('isAppPage: only GET or HEAD for HTML outside /api and /ws', () => {
    expect(isAppPage('GET', '/x', 'text/html')).toBe(true);
    expect(isAppPage('POST', '/x', 'text/html')).toBe(false);
    expect(isAppPage('GET', '/api', 'text/html')).toBe(false);
    expect(isAppPage('GET', '/apiary', 'text/html')).toBe(true);
  });
});
