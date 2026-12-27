import type { AskResponseDto } from '@krikbuzz/shared';
import { ArrowDownRight, Mic, MicOff, Pause, Play, Square } from 'lucide-react';
import { useEffect, useId, useReducer, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../lib/api.js';
import type { Session } from '../lib/session.js';
import { listenOnce, recognitionCtor, Speaker, UNSUPPORTED_MESSAGE, VOICE_MESSAGES } from '../lib/voice.js';
import type { HeardResult } from '../lib/voice.js';
import { claimSpeech, releaseSpeech } from '../lib/speechBus.js';

export const MAX_QUESTION = 300;
// three questions the app really answers from the stored balls (checked against the server)
export const EXAMPLES = ['Who is the top scorer?', 'How many runs in the last over?', 'Who took the most wickets?'];

interface Exchange {
  question: string;
  reply: AskResponseDto;
  /** for the read-aloud controls */
  id?: string;
}

/** Play, pause and stop for one answer; absent when the browser cannot speak. */
interface Voice {
  speaker?: Speaker;
}

/** "Ask the match": answers are computed from the stored balls on the server; this only shows them. */
interface Jump {
  /** scrolls the feed to a ball, if it is loaded there */
  onJump?: (seq: number) => void;
  isLoaded?: (seq: number) => boolean;
}

export function AskPanel({ matchId, session, onJump, isLoaded }: { matchId: string; session: Session | null } & Jump) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Exchange[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const speaker = useRef<Speaker | null>(null);
  speaker.current ??= Speaker.fromWindow(rerender);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const stopListening = useRef<(() => void) | null>(null);
  const counter = useRef(0);

  // leaving Ask (this panel unmounts) stops listening and any answer being read
  useEffect(() => () => { stopListening.current?.(); speaker.current?.stop(); releaseSpeech('mic'); }, []);

  async function ask(text: string, spoken = false) {
    const q = text.trim();
    if (!q || busy) return;
    speaker.current?.stop(); // a new question stops the old answer
    setBusy(true);
    setError(null);
    try {
      const reply = await api<AskResponseDto>(`/api/matches/${encodeURIComponent(matchId)}/ask`, { method: 'POST', body: { question: q }, token: session?.token ?? null });
      const entry = { question: q, reply, id: `a${++counter.current}` };
      setHistory((h) => [entry, ...h].slice(0, 10));
      setQuestion('');
      // read aloud only when the question was spoken
      if (spoken && speaker.current?.supported) speaker.current.play(entry.id, reply.answer);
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

  function toggleMic() {
    if (listening) { stopListening.current?.(); return; }
    const Ctor = recognitionCtor();
    if (!Ctor) { setVoiceNote(UNSUPPORTED_MESSAGE); return; }
    speaker.current?.stop();
    setVoiceNote(null);
    setError(null);
    setListening(true);
    claimSpeech('mic'); // voice commentary stops while the mic listens
    stopListening.current = listenOnce(Ctor, {
      onPartial: (text) => setQuestion(text.slice(0, MAX_QUESTION)),
      onDone: (result: HeardResult) => {
        stopListening.current = null;
        setListening(false);
        releaseSpeech('mic');
        if (result.kind === 'heard') {
          const heard = result.text.slice(0, MAX_QUESTION);
          setQuestion(heard);
          void ask(heard, true);
        } else {
          setVoiceNote(VOICE_MESSAGES[result.kind]);
          input.current?.focus();
        }
      },
    });
  }

  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <section aria-labelledby={`${id}-ask`} className="px-4 pt-4">
        <h3 id={`${id}-ask`} className="text-base font-semibold">Ask the match</h3>
        <p className="mt-0.5 text-sm text-muted">Answers come from the balls bowled so far in this loop of the match. It will not guess the future.</p>
        <div className="mt-2 flex flex-wrap gap-2" aria-label="Example questions">
          {EXAMPLES.map((q) => (
            <button key={q} type="button" onClick={() => void ask(q)} disabled={busy} className="min-h-11 rounded-full bg-raised px-3 text-sm text-muted transition-colors hover:bg-line hover:text-primary active:bg-page">{q}</button>
          ))}
        </div>
      </section>

      {/* the answers scroll on their own on a wide screen; on a phone they leave room for the heart */}
      <div className="px-4 pb-20 pt-3 lg:scroll-own lg:min-h-0 lg:flex-1 lg:pb-3" data-scroll="ask">
        {history.length === 0 ? (
          <p className="text-base text-muted">Your questions and their answers appear here.</p>
        ) : (
          <ol aria-label="Answers, newest first" aria-live="polite" className="space-y-3">
            {history.map((h, i) => <AnswerCard key={h.id ?? history.length - i} exchange={h} onJump={onJump} isLoaded={isLoaded} {...(speaker.current?.supported ? { speaker: speaker.current } : {})} />)}
          </ol>
        )}
      </div>

      {/* the question box: fixed height (the heart is placed above it on a phone), pinned at the bottom */}
      <div className="sticky bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom))] h-[var(--composer-h)] shrink-0 border-t border-line bg-surface px-4 pt-2 lg:static" data-composer>
        <form onSubmit={submit} className="flex gap-2">
          <label htmlFor={`${id}-q`} className="sr-only">Your question</label>
          <input
            ref={input} id={`${id}-q`} value={question} maxLength={MAX_QUESTION} onChange={(e) => setQuestion(e.target.value)}
            placeholder="Who is the top scorer?" autoComplete="off"
            className="min-h-11 min-w-0 flex-1 rounded-md border border-line-strong bg-raised px-3 text-base placeholder:text-muted"
          />
          <button
            type="button" onClick={toggleMic} disabled={busy}
            aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Ask by voice'}
            title={listening ? 'Stop listening' : 'Ask by voice'}
            className={`flex min-h-11 min-w-11 items-center justify-center rounded-md border ${listening ? 'border-wicket text-wicket' : 'border-line-strong text-muted hover:text-primary'} disabled:cursor-not-allowed`}
          >
            {listening ? <MicOff className="h-5 w-5" aria-hidden /> : <Mic className="h-5 w-5" aria-hidden />}
          </button>
          <button type="submit" disabled={busy || !question.trim()} className="min-h-11 rounded-md bg-accent px-4 font-semibold text-on-accent disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted">
            {busy ? 'Asking…' : 'Ask'}
          </button>
        </form>
        {/* one line under the box: an error first, then a voice note, then "Listening…" (full text on hover and for screen readers) */}
        {error ? <p role="alert" className="mt-1 truncate text-sm text-error" title={error}>{error}</p>
          : voiceNote ? <p role="status" className="mt-1 truncate text-sm text-warning" title={voiceNote}>{voiceNote}</p>
            : listening ? <p role="status" className="mt-1 truncate text-sm text-accent">Listening… say your question. Tap the microphone again to stop.</p>
              : null}
      </div>
    </div>
  );
}

export function AnswerCard({ exchange: { question, reply, id }, onJump, isLoaded, speaker }: { exchange: Exchange } & Jump & Voice) {
  const mine = speaker && id !== undefined && speaker.current === id ? speaker.state : 'idle';
  return (
    <li className={`rounded-md p-3 transition-colors ${reply.kind === 'answer' ? 'bg-raised' : 'bg-warning/10'}`}>
      <p className="text-base text-muted">{question}</p>
      <p className="mt-1 text-base font-medium">{reply.answer}</p>
      {speaker && id !== undefined && (
        <div className="mt-1 flex gap-1" aria-label="Read this answer aloud">
          {mine === 'speaking' ? (
            <button type="button" onClick={() => speaker.pause()} className="flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-primary hover:bg-surface"><Pause className="h-4 w-4" aria-hidden />Pause</button>
          ) : (
            <button type="button" onClick={() => speaker.play(id, reply.answer)} className="flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-muted hover:bg-surface hover:text-primary"><Play className="h-4 w-4" aria-hidden />{mine === 'paused' ? 'Resume' : 'Read aloud'}</button>
          )}
          {mine !== 'idle' && (
            <button type="button" onClick={() => speaker.stop()} className="flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-muted hover:bg-surface hover:text-primary"><Square className="h-4 w-4" aria-hidden />Stop</button>
          )}
        </div>
      )}
      {reply.kind === 'answer' && (
        <section className="mt-2 border-t border-line pt-2 text-sm" aria-label="How this was worked out">
          <h4 className="font-semibold text-info">How this was worked out</h4>
          {reply.scope && <p className="mt-1 text-muted">{reply.scope}</p>}
          {reply.computation && <p className="mt-1 text-muted">{reply.computation}</p>}
          {reply.evidence.length > 0 && (
            <ul className="mt-2 space-y-1" aria-label="Balls this answer used">
              {reply.evidence.map((e) => {
                const loaded = onJump !== undefined && (isLoaded?.(e.seq) ?? false);
                const body = <><span className="tabular w-10 shrink-0 text-muted">{e.label}</span><span className="min-w-0 flex-1">{e.text}</span></>;
                return (
                  <li key={e.seq}>
                    {loaded ? (
                      <button type="button" onClick={() => onJump(e.seq)} className="flex min-h-11 w-full items-center gap-2 rounded-md px-1 text-left transition-colors hover:bg-surface active:bg-page" aria-label={`Show ball ${e.label} in the feed: ${e.text}`}>
                        {body}<ArrowDownRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                      </button>
                    ) : (
                      <p className="tabular flex gap-2 px-1 py-1">{body}<span className="sr-only"> (not loaded in the feed)</span></p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {reply.classifiedBy === 'ai' && <p className="mt-2 text-xs text-muted">AI only chose which question this is; the numbers were computed from the stored balls.</p>}
        </section>
      )}
    </li>
  );
}
