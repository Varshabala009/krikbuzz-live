import { CHAT_MAX_LENGTH, PRESET_EMOJI, PRESET_PHRASES } from '@krikbuzz/shared';
import type { ChatHistoryDto, ChatMessageDto } from '@krikbuzz/shared';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useResource } from '../hooks/useResource.js';
import { api, ApiError } from '../lib/api.js';
import { chatErrorText, mergeChat } from '../lib/chat.js';
import type { Session } from '../lib/session.js';
import { EmptyState, ErrorState, Skeleton } from './States.js';

interface Props {
  matchId: string;
  session: Session | null;
  /** messages that arrived on the socket */
  live: readonly ChatMessageDto[];
  /** changes when the socket reconnects: live chat is not replayed, so history is reloaded */
  reloadKey: string;
  onSignIn: () => void;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function ChatPanel({ matchId, session, live, reloadKey, onSignIn }: Props) {
  const url = `/api/matches/${encodeURIComponent(matchId)}/chat`;
  const history = useResource(() => api<ChatHistoryDto>(url), reloadKey);
  const [sentByMe, setSentByMe] = useState<ChatMessageDto[]>([]);
  const messages = useMemo(() => mergeChat(history.data?.messages ?? [], live, sentByMe), [history.data, live, sentByMe]);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<{ kind: 'error' | 'done'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  // keep the newest message in view
  useEffect(() => {
    list.current?.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
  }, [messages.length]);

  async function send(text: string, fromDraft: boolean) {
    const t = text.trim();
    if (!t || busy || !session) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await api<{ message: ChatMessageDto }>(url, { method: 'POST', token: session.token, body: { text: t } });
      setSentByMe((m) => [...m, res.message].slice(-20));
      if (fromDraft) setDraft('');
      setStatus({ kind: 'done', text: 'Sent.' });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onSignIn();
      const err = e instanceof ApiError ? chatErrorText(e.status, e.message, e.retryAfter) : { text: 'Could not send your message.', keepDraft: true };
      setStatus({ kind: 'error', text: err.text });
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft, true);
  };

  return (
    <div className="flex flex-col p-4">
      <h3 id={`${id}-chat`} className="text-base font-semibold">Fan chat</h3>
      <p className="mt-1 text-base text-muted">Messages are checked before anyone sees them. 5 messages per 10 seconds.</p>

      <div className="mt-3 max-h-[50vh] min-h-40 overflow-y-auto rounded-xl border border-line bg-raised lg:max-h-[420px]">
        {history.loading && !history.data ? (
          <Skeleton rows={3} label="Loading chat" />
        ) : history.error && !history.data ? (
          <ErrorState title="Could not load chat" message={history.error} onRetry={history.reload} />
        ) : messages.length === 0 ? (
          <EmptyState title="Be the first to talk about this over">
            No messages yet. Every message is checked for abuse before anyone sees it{session ? '' : '; sign in below to post'}.
          </EmptyState>
        ) : (
          // a log, but not read aloud as it arrives: a busy chat would drown the score announcements
          <ol ref={list} role="log" aria-live="off" aria-labelledby={`${id}-chat`} className="divide-y divide-line">
            {messages.map((m) => (
              <li key={m.id} className="px-3 py-2 transition-colors hover:bg-surface">
                <p className="text-[13px] text-muted">
                  <span className={`font-semibold ${m.userId === session?.user.id ? 'text-accent' : 'text-primary'}`}>{m.userId === session?.user.id ? 'You' : m.name}</span>
                  {' · '}<time dateTime={m.createdAt}>{time(m.createdAt)}</time>
                </p>
                <p className="break-words text-base">{m.text}</p>
              </li>
            ))}
          </ol>
        )}
      </div>

      {!session ? (
        <button type="button" onClick={onSignIn} className="mt-3 min-h-11 w-full rounded-md bg-accent font-semibold text-on-accent">Sign in to chat</button>
      ) : (
        <>
          <form onSubmit={submit} className="mt-3 flex gap-2">
            <label htmlFor={`${id}-input`} className="sr-only">Message</label>
            <input
              ref={input} id={`${id}-input`} value={draft} maxLength={CHAT_MAX_LENGTH} onChange={(e) => setDraft(e.target.value)}
              placeholder="Say something about the match" autoComplete="off" aria-describedby={`${id}-status`}
              className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-raised px-3 text-base placeholder:text-muted"
            />
            <button type="submit" disabled={busy || !draft.trim()} className="min-h-11 rounded-md bg-accent px-4 font-semibold text-on-accent disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted">
              {busy ? 'Sending…' : 'Send'}
            </button>
          </form>
          <p id={`${id}-status`} role="status" className={`mt-2 min-h-5 text-base ${status?.kind === 'error' ? 'text-error' : 'text-muted'}`}>{status?.text ?? ''}</p>
          <div className="mt-1 flex flex-wrap gap-2" aria-label="Quick messages">
            {PRESET_PHRASES.slice(0, 6).map((p) => (
              <button key={p} type="button" disabled={busy} onClick={() => void send(p, false)} className="min-h-11 rounded-full border border-line px-3 text-base text-muted transition-colors hover:border-accent/70 hover:bg-surface hover:text-primary active:bg-page">{p}</button>
            ))}
            {PRESET_EMOJI.map((e) => (
              <button key={e} type="button" disabled={busy} onClick={() => void send(e, false)} aria-label={`Send ${e}`} className="min-h-11 min-w-11 rounded-full border border-line text-lg transition-colors hover:border-accent/70 hover:bg-surface active:bg-page">{e}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
