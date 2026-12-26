import type { AskResponseDto } from '@krikbuzz/shared';
import { useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../lib/api.js';
import type { Session } from '../lib/session.js';

export const MAX_QUESTION = 300;
const EXAMPLES = ['What is the score?', 'Who is the top scorer?', 'Runs in the last over?', 'What is the run rate?', 'Who will win?'];

interface Exchange {
  question: string;
  reply: AskResponseDto;
}

/** "Ask the match": answers are computed from the stored balls on the server; this only shows them. */
export function AskPanel({ matchId, session }: { matchId: string; session: Session | null }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Exchange[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setError(null);
    try {
      const reply = await api<AskResponseDto>(`/api/matches/${encodeURIComponent(matchId)}/ask`, { method: 'POST', body: { question: q }, token: session?.token ?? null });
      setHistory((h) => [{ question: q, reply }, ...h].slice(0, 10));
      setQuestion('');
    } catch (e) {
      setError(e instanceof ApiError && e.status === 429
        ? `Too many questions. Try again in ${e.retryAfter ?? 60} seconds.`
        : e instanceof Error ? e.message : 'Could not ask the match.');
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void ask(question);
  };

  return (
    <div className="space-y-4 p-4">
      <section aria-labelledby={`${id}-ask`}>
        <h3 id={`${id}-ask`} className="text-base font-semibold">Ask the match</h3>
        <p className="mt-1 text-base text-muted">Answers come from the balls bowled so far in this loop of the match. It will not guess the future.</p>
        <form onSubmit={submit} className="mt-3 flex gap-2">
          <label htmlFor={`${id}-q`} className="sr-only">Your question</label>
          <input
            ref={input} id={`${id}-q`} value={question} maxLength={MAX_QUESTION} onChange={(e) => setQuestion(e.target.value)}
            placeholder="Who is the top scorer?" autoComplete="off"
            className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-raised px-3 text-base placeholder:text-muted"
          />
          <button type="submit" disabled={busy || !question.trim()} className="min-h-11 rounded-md bg-accent px-4 font-semibold text-on-accent disabled:opacity-50">
            {busy ? 'Asking…' : 'Ask'}
          </button>
        </form>
        <div className="mt-2 flex flex-wrap gap-2" aria-label="Example questions">
          {EXAMPLES.map((q) => (
            <button key={q} type="button" onClick={() => void ask(q)} disabled={busy} className="min-h-11 rounded-full border border-line px-3 text-base text-muted hover:text-primary">{q}</button>
          ))}
        </div>
        {error && <p role="alert" className="mt-2 text-base text-error">{error}</p>}
      </section>

      {history.length === 0 ? (
        <p className="text-base text-muted">Your questions and their answers appear here.</p>
      ) : (
        <ol aria-label="Answers, newest first" aria-live="polite" className="space-y-3">
          {history.map((h, i) => <AnswerCard key={history.length - i} exchange={h} />)}
        </ol>
      )}
    </div>
  );
}

export function AnswerCard({ exchange: { question, reply } }: { exchange: Exchange }) {
  return (
    <li className={`rounded-xl border bg-raised p-3 ${reply.kind === 'answer' ? 'border-line' : 'border-warning/50'}`}>
      <p className="text-base text-muted">{question}</p>
      <p className="mt-1 text-base font-medium">{reply.answer}</p>
      {reply.kind === 'answer' && (
        <details className="mt-2 text-base">
          <summary className="cursor-pointer text-accent">How this was worked out</summary>
          {reply.scope && <p className="mt-1 text-muted">{reply.scope}</p>}
          {reply.computation && <p className="mt-1 text-muted">{reply.computation}</p>}
          {reply.evidence.length > 0 && (
            <ul className="mt-2 space-y-1" aria-label="Balls this answer used">
              {reply.evidence.map((e) => (
                <li key={e.seq} className="tabular flex gap-2"><span className="shrink-0 text-muted">{e.label}</span><span>{e.text}</span></li>
              ))}
            </ul>
          )}
          {reply.classifiedBy === 'ai' && <p className="mt-2 text-xs text-muted">AI only chose which question this is; the numbers were computed from the stored balls.</p>}
        </details>
      )}
    </li>
  );
}
