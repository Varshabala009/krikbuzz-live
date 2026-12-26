// The one way the server calls an LLM (code-standards.md "AI"): every call has a timeout, at
// most one attempt per provider, providers tried in order, and an hourly usage counter per
// kind that switches to the deterministic fallback when it reaches its cap.

export type AiKind = 'commentary' | 'moderation' | 'ask';

export interface CompletionRequest {
  /** instructions; user text never goes here */
  system: string;
  /** the data: one delivery, one chat message or one question, as JSON */
  user: string;
  maxTokens: number;
}

export interface LlmProvider {
  readonly name: string;
  /** resolves with the model's raw text; must stop when `signal` aborts */
  complete(request: CompletionRequest, signal: AbortSignal): Promise<string>;
}

/** Counts one call of `kind` this hour and returns the new count (atomic in the database). */
export type UsageCounter = (kind: AiKind) => Promise<number>;

export interface AiOptions {
  providers: readonly LlmProvider[];
  usage: UsageCounter;
  /** calls per hour per kind; beyond it the caller's fallback is used */
  hourlyCap: Record<AiKind, number>;
  log?: (message: string) => void;
}

export interface AiResult {
  text: string;
  provider: string;
}

export class Ai {
  constructor(private readonly opts: AiOptions) {}

  get enabled(): boolean {
    return this.opts.providers.length > 0;
  }

  /**
   * Tries each provider once, each within `timeoutMs`, inside a total budget. null means no
   * answer (no provider, cap reached, timeouts or errors): the caller must use its fallback.
   * A reply that arrives after its timeout is ignored.
   */
  async complete(kind: AiKind, request: CompletionRequest, timing: { perProviderMs: number; totalMs: number }): Promise<AiResult | null> {
    if (!this.enabled) return null;
    let count: number;
    try {
      count = await this.opts.usage(kind);
    } catch {
      return null; // cannot count, so do not spend
    }
    if (count > this.opts.hourlyCap[kind]) return null;

    const deadline = Date.now() + timing.totalMs;
    for (const provider of this.opts.providers) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      const text = await withTimeout((signal) => provider.complete(request, signal), Math.min(timing.perProviderMs, left));
      if (text.ok) return { text: text.value, provider: provider.name };
      this.opts.log?.(`ai ${kind}: ${provider.name} ${text.reason}`);
    }
    return null;
  }
}

/** Runs `fn` with an AbortSignal that fires after `ms`; never throws. */
export async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ ok: false; reason: string }>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, reason: `timed out after ${ms} ms` });
    }, ms);
  });
  try {
    return await Promise.race([
      fn(controller.signal).then((value) => ({ ok: true as const, value })),
      timeout,
    ]);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'failed' };
  } finally {
    clearTimeout(timer);
  }
}

/** Parses a model reply as JSON, tolerating a ```json fence. Untrusted: callers schema-check it. */
export function parseJsonReply(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}
