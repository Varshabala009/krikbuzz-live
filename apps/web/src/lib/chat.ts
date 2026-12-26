import type { ChatMessageDto } from '@krikbuzz/shared';

export const MAX_CHAT_SHOWN = 100;

/** A `chat` socket message, checked; null if it is anything else. */
export function parseChat(message: { type: string } & Record<string, unknown>): ChatMessageDto | null {
  if (message.type !== 'chat') return null;
  const { id, userId, name, text, createdAt } = message;
  if (typeof id !== 'number' || typeof userId !== 'number' || typeof name !== 'string' || typeof text !== 'string' || typeof createdAt !== 'string') return null;
  return { id, userId, name, text, createdAt };
}

/** History and live messages together: each once, in id order, the newest MAX_CHAT_SHOWN. */
export function mergeChat(...lists: readonly (readonly ChatMessageDto[])[]): ChatMessageDto[] {
  const byId = new Map<number, ChatMessageDto>();
  for (const list of lists) for (const m of list) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-MAX_CHAT_SHOWN);
}

/** What to tell the sender when the server says no. `keepDraft`: the text stays in the box. */
export function chatErrorText(status: number, message: string, retryAfter: number | null): { text: string; keepDraft: boolean } {
  switch (status) {
    case 422:
      return { text: 'Not sent: this message breaks the chat rules.', keepDraft: true };
    case 429:
      return { text: `Slow down: 5 messages per 10 seconds. Try again in ${retryAfter ?? 10} s.`, keepDraft: true };
    case 503:
      return { text: 'Moderation is unavailable right now, so only the preset phrases and emoji below can be sent. Your message was not sent.', keepDraft: true };
    case 0:
      return { text: 'No connection. Your message was not sent.', keepDraft: true };
    default:
      return { text: message || 'Could not send your message.', keepDraft: true };
  }
}
