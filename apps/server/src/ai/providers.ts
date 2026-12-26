import { ProviderHttpError } from './adapter.js';
import type { CompletionRequest, LlmProvider } from './adapter.js';

type Fetch = typeof fetch;

/** Retry-After in ms: seconds, or an HTTP date; null when absent or unreadable. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

const httpError = (res: Response) => new ProviderHttpError(res.status, retryAfterMs(res.headers.get('retry-after')));

/**
 * Reasoning models (gpt-oss, qwen3) spend output tokens on hidden reasoning before the answer;
 * with a small limit the answer comes back empty (Groq then fails JSON mode with 400).
 */
export const isReasoningModel = (model: string) => /gpt-oss|qwen3/i.test(model);
export const REASONING_TOKEN_ALLOWANCE = 512;

/**
 * Google Gemini, generateContent REST API. The key goes in a header, never in the URL, so it
 * cannot end up in a log line. Model name from GEMINI_MODEL.
 */
export function geminiProvider(apiKey: string, model: string, fetchFn: Fetch = fetch): LlmProvider {
  return {
    name: 'gemini',
    model,
    async complete(request: CompletionRequest, signal: AbortSignal): Promise<string> {
      const res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [{ role: 'user', parts: [{ text: request.user }] }],
          generationConfig: {
            temperature: 0.4, maxOutputTokens: request.maxTokens, responseMimeType: 'application/json',
            // Gemini 3.x thinks before answering; "minimal" is the lowest level it supports
            ...(request.thinkingLevel ? { thinkingConfig: { thinkingLevel: request.thinkingLevel } } : {}),
          },
        }),
      });
      if (!res.ok) throw httpError(res);
      const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      if (!text) throw new Error('empty reply');
      return text;
    },
  };
}

/** Groq, OpenAI-compatible chat completions API. Model name from GROQ_MODEL. */
export function groqProvider(apiKey: string, model: string, fetchFn: Fetch = fetch): LlmProvider {
  const reasoning = isReasoningModel(model);
  return {
    name: 'groq',
    model,
    async complete(request: CompletionRequest, signal: AbortSignal): Promise<string> {
      const res = await fetchFn('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          ...(reasoning
            // low effort keeps it fast; the allowance leaves room for the answer after the reasoning
            ? { max_completion_tokens: request.maxTokens + REASONING_TOKEN_ALLOWANCE, reasoning_effort: 'low', include_reasoning: false }
            : { max_tokens: request.maxTokens }),
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.user },
          ],
        }),
      });
      if (!res.ok) throw httpError(res);
      const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = body.choices?.[0]?.message?.content ?? '';
      if (!text) throw new Error('empty reply');
      return text;
    },
  };
}

/** Providers in order of preference, from whichever keys are set. None set: AI is off. */
export function providersFromEnv(env: { GEMINI_API_KEY?: string | undefined; GEMINI_MODEL: string; GROQ_API_KEY?: string | undefined; GROQ_MODEL: string }): LlmProvider[] {
  const providers: LlmProvider[] = [];
  if (env.GEMINI_API_KEY) providers.push(geminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL));
  if (env.GROQ_API_KEY) providers.push(groqProvider(env.GROQ_API_KEY, env.GROQ_MODEL));
  return providers;
}
