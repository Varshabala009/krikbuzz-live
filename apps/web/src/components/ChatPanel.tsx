import { CHAT_MAX_LENGTH, PRESET_PHRASES } from '@krikbuzz/shared';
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
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <div className="px-4 pt-4">
        <h3 id={`${id}-chat`} className="text-base font-semibold">Fan chat</h3>
        <p className="mt-0.5 text-sm text-muted">Messages are checked before anyone sees them. 5 messages per 10 seconds.</p>
      </div>

      {/* the messages scroll on their own on a wide screen; the box below stays at the panel's bottom */}
      <div className="mt-2 min-h-40 pb-28 lg:scroll-own lg:min-h-0 lg:flex-1 lg:pb-0" data-scroll="chat">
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
              <li key={m.id} className="px-4 py-2 transition-colors hover:bg-raised">
                <p className="text-xs text-muted">
                  <span className="font-semibold text-primary">{m.userId === session?.user.id ? 'You' : m.name}</span>
                  {' · '}<time dateTime={m.createdAt}>{time(m.createdAt)}</time>
                </p>
                <p className="break-words text-base">{m.text}</p>
              </li>
            ))}
          </ol>
        )}
      </div>

      {!session ? (
        <div className="sticky bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom))] bg-surface p-4 lg:static">
          <button type="button" onClick={onSignIn} className="min-h-11 w-full rounded-md bg-accent font-semibold text-on-accent">Sign in to chat</button>
        </div>
      ) : (
        <>
          {/* quick messages: one row that scrolls sideways, so the box keeps its place */}
          <div className="flex gap-2 overflow-x-auto overscroll-x-contain border-t border-line px-4 pt-2" aria-label="Quick messages">
            {PRESET_PHRASES.slice(0, 6).map((p) => (
              <button key={p} type="button" disabled={busy} onClick={() => void send(p, false)} className="min-h-11 shrink-0 whitespace-nowrap rounded-full bg-raised px-3 text-sm text-muted transition-colors hover:bg-line hover:text-primary active:bg-page">{p}</button>
            ))}
          </div>
          {/* the chat box: fixed height (the heart is placed above it on a phone), pinned at the bottom */}
          <div className="sticky bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom))] h-[var(--composer-h)] shrink-0 bg-surface px-4 pt-2 lg:static" data-composer>
            <form onSubmit={submit} className="flex gap-2">
              <label htmlFor={`${id}-input`} className="sr-only">Message</label>
              <input
                ref={input} id={`${id}-input`} value={draft} maxLength={CHAT_MAX_LENGTH} onChange={(e) => setDraft(e.target.value)}
                placeholder="Say something about the match" autoComplete="off" aria-describedby={`${id}-status`}
                className="min-h-11 min-w-0 flex-1 rounded-md border border-line-strong bg-raised px-3 text-base placeholder:text-muted"
              />
              <button type="submit" disabled={busy || !draft.trim()} className="min-h-11 rounded-md bg-accent px-4 font-semibold text-on-accent disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted">
                {busy ? 'Sending…' : 'Send'}
              </button>
            </form>
            <p id={`${id}-status`} role="status" className={`mt-1 truncate text-sm ${status?.kind === 'error' ? 'text-error' : 'text-muted'}`} title={status?.text}>{status?.text ?? ''}</p>
          </div>
        </>
      )}
    </div>
  );
}
