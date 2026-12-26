import type { AiKind, LlmProvider } from '../../src/ai/adapter.js';
import { Ai } from '../../src/ai/adapter.js';

/** A provider that answers with `reply(userJson)`; counts its calls. */
export function fakeProvider(reply: (user: string) => string, name = 'fake'): LlmProvider & { calls: number } {
  const p = {
    name,
    calls: 0,
    async complete(request: { user: string }) {
      p.calls++;
      return reply(request.user);
    },
  };
  return p;
}

/** A provider that never answers until aborted (an LLM stall). */
export function stalledProvider(): LlmProvider & { calls: number } {
  const p = {
    name: 'stalled',
    calls: 0,
    complete(_request: unknown, signal: AbortSignal) {
      p.calls++;
      return new Promise<string>((_, reject) => {
        const t = setTimeout(() => reject(new Error('30 s later')), 30_000);
        signal.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); });
      });
    },
  };
  return p;
}

export function failingProvider(): LlmProvider & { calls: number } {
  const p = { name: 'failing', calls: 0, async complete(): Promise<string> { p.calls++; throw new Error('HTTP 503'); } };
  return p;
}

/** An Ai with an in-memory usage counter. */
export function testAi(providers: LlmProvider[], cap: Partial<Record<AiKind, number>> = {}) {
  const counts: Record<AiKind, number> = { commentary: 0, moderation: 0, ask: 0 };
  const ai = new Ai({
    providers,
    usage: async (kind) => ++counts[kind],
    hourlyCap: { commentary: 1000, moderation: 1000, ask: 1000, ...cap },
  });
  return { ai, counts };
}
