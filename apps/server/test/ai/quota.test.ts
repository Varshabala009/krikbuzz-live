import { describe, expect, it } from 'vitest';
import { Ai, BACKOFF_BASE_MS, ProviderHttpError } from '../../src/ai/adapter.js';
import type { LlmProvider } from '../../src/ai/adapter.js';
import { geminiProvider, groqProvider, REASONING_TOKEN_ALLOWANCE, retryAfterMs } from '../../src/ai/providers.js';

const req = { system: 's', user: 'u', maxTokens: 20 };
const T = { perProviderMs: 500, totalMs: 1000 };

/** A fake fetch that records the request and answers with `status` and `body`. */
function fakeFetch(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers });
  }) as unknown as typeof fetch;
  return { fn, calls, body: () => JSON.parse(String(calls[0]!.init.body)) };
}

describe('providers', () => {
  it('gpt-oss (a reasoning model): low effort, hidden reasoning, room for the answer after it', async () => {
    const f = fakeFetch(200, { choices: [{ message: { content: '{"verdict":"allow"}' } }] });
    expect(await groqProvider('k'.repeat(20), 'openai/gpt-oss-20b', f.fn).complete(req, AbortSignal.timeout(1000))).toBe('{"verdict":"allow"}');
    expect(f.body()).toMatchObject({ model: 'openai/gpt-oss-20b', reasoning_effort: 'low', include_reasoning: false, max_completion_tokens: 20 + REASONING_TOKEN_ALLOWANCE });
    expect(f.body()).not.toHaveProperty('max_tokens');
  });

  it('a non-reasoning model keeps the plain token limit and no reasoning fields', async () => {
    const f = fakeFetch(200, { choices: [{ message: { content: '{}' } }] });
    await groqProvider('k'.repeat(20), 'some-plain-model', f.fn).complete(req, AbortSignal.timeout(1000));
    expect(f.body()).toMatchObject({ max_tokens: 20 });
    expect(f.body()).not.toHaveProperty('reasoning_effort');
  });

  it('the model id is in the URL, the key only in a header', async () => {
    const f = fakeFetch(200, { candidates: [{ content: { parts: [{ text: '{}' }] } }] });
    await geminiProvider('secret-key-123', 'gemini-3.5-flash-lite', f.fn).complete(req, AbortSignal.timeout(1000));
    expect(f.calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(f.calls[0]!.url).not.toContain('secret');
    expect((f.calls[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-key-123');
  });

  it('a non-2xx answer is a ProviderHttpError, with Retry-After on a 429', async () => {
    await expect(geminiProvider('k'.repeat(20), 'gone', fakeFetch(404, {}).fn).complete(req, AbortSignal.timeout(1000))).rejects.toMatchObject({ status: 404 });
    await expect(groqProvider('k'.repeat(20), 'm', fakeFetch(429, {}, { 'retry-after': '7' }).fn).complete(req, AbortSignal.timeout(1000))).rejects.toMatchObject({ status: 429, retryAfterMs: 7000 });
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(retryAfterMs(null)).toBeNull();
  });
});

/** A provider whose answers come from a list: a string, or an error to throw. */
function scripted(name: string, answers: (string | Error)[]): LlmProvider & { calls: number } {
  const p = {
    name, calls: 0,
    async complete() {
      const a = answers[Math.min(p.calls, answers.length - 1)]!;
      p.calls++;
      if (a instanceof Error) throw a;
      return a;
    },
  };
  return p;
}

function clockAi(providers: LlmProvider[], perMinute?: number) {
  let now = 1_000_000;
  const ai = new Ai({ providers, usage: async () => 1, hourlyCap: { commentary: 1e6, ask: 1e6, moderation: 1e6 }, now: () => now, ...(perMinute ? { perMinute } : {}) });
  return { ai, tick: (ms: number) => { now += ms; } };
}

describe('quota: commentary can never crowd out moderation and Ask', () => {
  it('commentary may use only half the per-minute budget; moderation and Ask still get the rest', async () => {
    const p = scripted('p', ['{}']);
    const { ai, tick } = clockAi([p], 4);
    expect(await ai.complete('commentary', req, T)).not.toBeNull();
    expect(await ai.complete('commentary', req, T)).not.toBeNull();
    expect(await ai.complete('commentary', req, T)).toBeNull(); // its half (2 of 4) is used
    expect(await ai.complete('moderation', req, T)).not.toBeNull();
    expect(await ai.complete('ask', req, T)).not.toBeNull();
    expect(await ai.complete('moderation', req, T)).toBeNull(); // the whole minute is used
    expect(p.calls).toBe(4);
    tick(60_000);
    expect(await ai.complete('commentary', req, T)).not.toBeNull(); // a minute later it frees up
  });
});

describe('quota: back off after a 429', () => {
  it('skips a provider after a 429, uses the backup meanwhile, and tries it again after the wait', async () => {
    const primary = scripted('primary', [new ProviderHttpError(429), '{"a":1}']);
    const backup = scripted('backup', ['{"b":1}']);
    const { ai, tick } = clockAi([primary, backup]);
    expect((await ai.complete('ask', req, T))?.provider).toBe('backup');
    expect((await ai.complete('ask', req, T))?.provider).toBe('backup');
    expect(primary.calls).toBe(1); // not called while backing off
    tick(BACKOFF_BASE_MS);
    expect((await ai.complete('ask', req, T))?.provider).toBe('primary');
  });

  it('the wait doubles on repeated 429s, and Retry-After wins when the provider sends it', async () => {
    const p = scripted('p', [new ProviderHttpError(429), new ProviderHttpError(429), new ProviderHttpError(429, 5_000), '{}']);
    const { ai, tick } = clockAi([p]);
    await ai.complete('ask', req, T); // 429 #1: 30 s
    tick(BACKOFF_BASE_MS);
    await ai.complete('ask', req, T); // 429 #2: 60 s
    tick(BACKOFF_BASE_MS);
    expect(await ai.complete('ask', req, T)).toBeNull();
    expect(p.calls).toBe(2); // still waiting: 30 of 60 s
    tick(BACKOFF_BASE_MS);
    await ai.complete('ask', req, T); // 429 #3 with Retry-After 5 s
    tick(5_000);
    expect(await ai.complete('ask', req, T)).toEqual({ text: '{}', provider: 'p' });
  });

  it('with every provider backing off there is no capacity, and no quota is counted', async () => {
    let counted = 0;
    const ai = new Ai({ providers: [scripted('p', [new ProviderHttpError(429)])], usage: async () => ++counted, hourlyCap: { commentary: 9, ask: 9, moderation: 9 } });
    await ai.complete('moderation', req, T);
    expect(ai.hasCapacity('high')).toBe(false);
    expect(await ai.complete('moderation', req, T)).toBeNull();
    expect(counted).toBe(1);
  });

  it('a 404 or 500 is not a rate limit: no back-off', async () => {
    const p = scripted('p', [new ProviderHttpError(404), '{}']);
    const { ai } = clockAi([p]);
    await ai.complete('ask', req, T);
    expect(await ai.complete('ask', req, T)).not.toBeNull();
  });
});
