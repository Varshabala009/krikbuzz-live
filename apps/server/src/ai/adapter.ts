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
  /** Gemini 3.x thinking level; only live commentary sets it ("minimal", the lowest supported) */
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
}

export interface LlmProvider {
  readonly name: string;
  /** the model id, for logs and the call records */
  readonly model?: string;
  /** resolves with the model's raw text; must stop when `signal` aborts */
  complete(request: CompletionRequest, signal: AbortSignal): Promise<string>;
}

/** Counts one call of `kind` this hour and returns the new count (atomic in the database). */
export type UsageCounter = (kind: AiKind) => Promise<number>;

/** A provider's non-2xx answer; 429 carries the Retry-After the provider sent, if any. */
export class ProviderHttpError extends Error {
  constructor(readonly status: number, readonly retryAfterMs: number | null = null) {
    super(`HTTP ${status}`);
  }
}

/**
 * high: moderation and Ask, which a fan is waiting on. low: commentary, which has a template
 * and may only use part of the per-minute budget, so it can never crowd out the others.
 */
export type Priority = 'high' | 'low';
export const DEFAULT_PRIORITY: Record<AiKind, Priority> = { commentary: 'low', moderation: 'high', ask: 'high' };
/** the share of the per-minute budget low-priority calls may use */
export const LOW_PRIORITY_SHARE = 0.5;

/** After a 429 without Retry-After: 30 s, doubling each time, at most 10 minutes. */
export const BACKOFF_BASE_MS = 30_000;
export const BACKOFF_MAX_MS = 600_000;

export interface AiOptions {
  providers: readonly LlmProvider[];
  usage: UsageCounter;
  /** calls per hour per kind; beyond it the caller's fallback is used */
  hourlyCap: Record<AiKind, number>;
  /** model calls per minute across all kinds, kept under the free tier's rate limit; default no limit */
  perMinute?: number;
  log?: (message: string) => void;
  /** one entry per provider attempt: feature, provider, model, ms, result and fallback; no text */
  onCall?: (entry: { feature: AiKind; provider: string; model: string; ms: number; result: string; fallback: string | null }) => void;
  now?: () => number;
}

export interface AiResult {
  text: string;
  provider: string;
}

export class Ai {
  /** start times of calls in the last minute, oldest first */
  private readonly recent: number[] = [];
  /** providers that answered 429: skipped until `until` */
  private readonly cooling = new Map<string, { until: number; strikes: number }>();
  private readonly now: () => number;

  constructor(private readonly opts: AiOptions) {
    this.now = opts.now ?? Date.now;
  }

  get enabled(): boolean {
    return this.opts.providers.length > 0;
  }

  /** true if a call of this priority could be made now (budget left, a provider not backing off) */
  hasCapacity(priority: Priority): boolean {
    const now = this.now();
    while (this.recent.length > 0 && (this.recent[0] as number) <= now - 60_000) this.recent.shift();
    const limit = this.opts.perMinute ?? Infinity;
    const allowed = priority === 'high' ? limit : Math.floor(limit * LOW_PRIORITY_SHARE);
    return this.recent.length < allowed && this.opts.providers.some((p) => !this.isCooling(p.name, now));
  }

  /**
   * Tries each provider once, each within `timeoutMs`, inside a total budget. null means no
   * answer (no provider, cap or budget reached, all backing off, timeouts or errors): the caller
   * must use its fallback. A reply that arrives after its timeout is ignored.
   */
  async complete(kind: AiKind, request: CompletionRequest, timing: { perProviderMs: number; totalMs: number }, priority: Priority = DEFAULT_PRIORITY[kind]): Promise<AiResult | null> {
    if (!this.enabled || !this.hasCapacity(priority)) return null;
    let count: number;
    try {
      count = await this.opts.usage(kind);
    } catch {
      return null; // cannot count, so do not spend
    }
    if (count > this.opts.hourlyCap[kind]) return null;

    const deadline = this.now() + timing.totalMs;
    for (const provider of this.opts.providers) {
      if (this.isCooling(provider.name, this.now())) continue;
      const left = deadline - this.now();
      if (left <= 0) break;
      this.recent.push(this.now());
      const callStart = this.now();
      const text = await withTimeout((signal) => provider.complete(request, signal), Math.min(timing.perProviderMs, left));
      const ms = this.now() - callStart;
      const isLast = provider === this.opts.providers.at(-1);
      const result = text.ok ? 'ok'
        : text.error instanceof ProviderHttpError ? (text.error.status === 429 ? 'http_429' : text.error.status >= 500 ? 'http_5xx' : 'http_error')
        : text.reason.startsWith('timed out') ? 'timeout' : 'error';
      this.opts.onCall?.({ feature: kind, provider: provider.name, model: provider.model ?? provider.name, ms, result, fallback: text.ok ? null : isLast ? 'caller' : 'next_provider' });
      if (text.ok) {
        this.cooling.delete(provider.name);
        return { text: text.value, provider: provider.name };
      }
      if (text.error instanceof ProviderHttpError && text.error.status === 429) this.backOff(provider.name, text.error.retryAfterMs);
      this.opts.log?.(`ai ${kind}: ${provider.name} ${text.reason}`);
    }
    return null;
  }

  private isCooling(name: string, now: number): boolean {
    const c = this.cooling.get(name);
    return c !== undefined && now < c.until;
  }

  private backOff(name: string, retryAfterMs: number | null): void {
    const strikes = (this.cooling.get(name)?.strikes ?? 0) + 1;
    const wait = retryAfterMs ?? Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (strikes - 1));
    this.cooling.set(name, { until: this.now() + wait, strikes });
    this.opts.log?.(`ai: ${name} rate-limited (429), skipped for ${Math.round(wait / 1000)} s`);
  }
}

/** Runs `fn` with an AbortSignal that fires after `ms`; never throws. */
export async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number): Promise<{ ok: true; value: T } | { ok: false; reason: string; error?: unknown }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ ok: false; reason: string; error?: unknown }>((resolve) => {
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
    return { ok: false, reason: error instanceof Error ? error.message : 'failed', error };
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
