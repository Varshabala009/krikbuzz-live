import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnswerCard } from '../src/components/AskPanel.js';
import { Feed } from '../src/components/Feed.js';
import { addLine, lineFor, MAX_LINES, parseCommentary } from '../src/lib/commentary.js';
import { parseMessage } from '../src/lib/feedClient.js';
import { ball } from './helpers.js';

describe('commentary lines', () => {
  it('a live commentary message is passed on as "other", never applied as a ball', () => {
    const parsed = parseMessage(JSON.stringify({ type: 'commentary', seq: 4, text: 'Dot ball.', source: 'template' }));
    expect(parsed?.kind).toBe('other');
    expect(parseCommentary(parsed!.message as never)).toEqual({ seq: 4, text: 'Dot ball.', source: 'template' });
    expect(parseCommentary({ type: 'commentary', seq: '4', text: 'x', source: 'ai' })).toBeNull();
    expect(parseCommentary({ type: 'chat', seq: 4 })).toBeNull();
  });

  it('the live line wins over the stored one; a ball with neither has none', () => {
    const lines = addLine(new Map(), 2, { text: 'live', source: 'ai' });
    expect(lineFor(ball(2, { commentary: { text: 'stored', source: 'template' } }), lines)?.text).toBe('live');
    expect(lineFor(ball(3, { commentary: { text: 'stored', source: 'template' } }), lines)?.text).toBe('stored');
    expect(lineFor(ball(4), lines)).toBeNull();
  });

  it('keeps at most MAX_LINES, dropping the oldest', () => {
    let lines = new Map() as ReturnType<typeof addLine>;
    for (let s = 1; s <= MAX_LINES + 5; s++) lines = addLine(lines, s, { text: 't', source: 'template' });
    expect(lines.size).toBe(MAX_LINES);
    expect(lines.has(1)).toBe(false);
    expect(lines.has(MAX_LINES + 5)).toBe(true);
  });

  it('the feed shows each line with its source, and a ball without one still renders', () => {
    const out = renderToStaticMarkup(<Feed balls={[ball(1), ball(2)]} newestSeq={2} lines={new Map([[1, { text: 'Quick single.', source: 'template' as const }]])} />);
    expect(out).toContain('Quick single.');
    expect(out).toContain('>Auto<');
    expect(out).not.toMatch(/TEMPLATE/);
    expect(out.match(/<li/g)).toHaveLength(2);
  });
});

describe('Ask answer card', () => {
  const reply = { answer: 'Top scorer: Ishaan Rao (31 from 20 balls).', kind: 'answer' as const, intent: 'top_scorer', scope: 'This loop (cycle 1), 60 stored balls.', computation: 'Runs off the bat.', evidence: [{ seq: 5, label: 'Inn 1, 0.5', text: 'Hegde to Rao: 4 runs' }], classifiedBy: 'code' as const };

  it('shows the answer, its scope, how it was computed and the balls it used', () => {
    const out = renderToStaticMarkup(<AnswerCard exchange={{ question: 'top scorer?', reply }} />);
    for (const s of ['top scorer?', 'Ishaan Rao (31 from 20 balls)', 'cycle 1', 'Runs off the bat.', 'Inn 1, 0.5', 'Hegde to Rao: 4 runs']) expect(out).toContain(s);
  });

  it('a refusal has no working section', () => {
    const out = renderToStaticMarkup(<AnswerCard exchange={{ question: 'Who will win?', reply: { ...reply, kind: 'refused', answer: "I can't predict", evidence: [], scope: null, computation: null } }} />);
    expect(out).toContain("I can&#x27;t predict");
    expect(out).not.toContain('How this was worked out');
  });
});
