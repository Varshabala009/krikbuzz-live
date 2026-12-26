import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChatPanel } from '../src/components/ChatPanel.js';
import { chatErrorText, MAX_CHAT_SHOWN, mergeChat, parseChat } from '../src/lib/chat.js';
import { parseMessage } from '../src/lib/feedClient.js';

const msg = (id: number, text = `m${id}`) => ({ id, userId: id % 3, name: `Fan ${id % 3}`, text, createdAt: '2026-12-26T10:00:00.000Z' });

describe('chat in the page', () => {
  it('a chat socket message is passed on as "other" and checked', () => {
    const parsed = parseMessage(JSON.stringify({ type: 'chat', ...msg(3) }));
    expect(parsed?.kind).toBe('other');
    expect(parseChat(parsed!.message as never)).toEqual(msg(3));
    expect(parseChat({ type: 'chat', id: '3' })).toBeNull();
  });

  it('history, live and own messages merge: each once, in order, capped', () => {
    expect(mergeChat([msg(1), msg(2)], [msg(2), msg(4)], [msg(3)]).map((m) => m.id)).toEqual([1, 2, 3, 4]);
    expect(mergeChat(Array.from({ length: MAX_CHAT_SHOWN + 10 }, (_, i) => msg(i + 1)))).toHaveLength(MAX_CHAT_SHOWN);
  });

  it('every refusal is explained and keeps the draft', () => {
    expect(chatErrorText(422, '', null)).toEqual({ text: expect.stringMatching(/breaks the chat rules/), keepDraft: true });
    expect(chatErrorText(429, '', 7).text).toMatch(/7 s/);
    expect(chatErrorText(503, '', null).text).toMatch(/only the preset phrases and emoji/);
    expect(chatErrorText(0, '', null).keepDraft).toBe(true);
  });

  it('a guest can read, and is asked to sign in to write', () => {
    const out = renderToStaticMarkup(<ChatPanel matchId="demo" session={null} live={[]} reloadKey="0" onSignIn={() => undefined} />);
    expect(out).toContain('Sign in to chat');
    expect(out).not.toContain('Quick messages');
  });

  it('a signed-in fan gets the box, the quick messages and a status line', () => {
    const session = { token: 't', user: { id: 1, email: 'a@example.com', name: 'A', role: 'fan' as const } };
    const out = renderToStaticMarkup(<ChatPanel matchId="demo" session={session} live={[]} reloadKey="0" onSignIn={() => undefined} />);
    expect(out).toContain('maxLength="280"');
    expect(out).toContain('What a shot!');
    expect(out).toContain('role="status"');
  });
});
