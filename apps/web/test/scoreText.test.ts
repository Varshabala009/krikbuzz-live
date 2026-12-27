import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withoutScore } from '../src/lib/ballText.js';

// every commentary line the server has written in advance (the real corpus, 1,400+ with a score)
const corpus = JSON.parse(readFileSync(new URL('../../server/data/commentary-lines.json', import.meta.url), 'utf8')) as { seeds: Record<string, { lines: Record<string, { line: string }> }> };
const lines = Object.values(corpus.seeds).flatMap((s) => Object.values(s.lines).map((l) => l.line));

describe('the score taken out of every stored commentary line', () => {
  it('leaves a whole sentence: no score, no dangling "taking", "the score is", "on the board"', () => {
    let checked = 0;
    for (const line of lines) {
      const m = line.match(/(?<![\d/])(\d+)\/(\d+)(?![\d/])/);
      if (!m) continue;
      checked++;
      const shown = withoutScore(line, { runs: Number(m[1]), wickets: Number(m[2]) });
      expect(shown, line).not.toContain(m[0]);
      expect(shown, line).toMatch(/[\w!)'"][.!?]$/);
      expect(shown, line).not.toMatch(/\b(finishes|unchanged|remains)\b[.!?]$/);
      expect(shown, line).not.toMatch(/\b(making|taking|moving|bringing|leaving|keeping|as|to|at|on|and|the|is|score|total|board|reaches|advances|holds|remains)[.!?]$/i);
      expect(shown, line).not.toMatch(/[,;] *[.!?]$|^\W/);
      expect(shown.length, line).toBeGreaterThan(10);
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('keeps every other word and number', () => {
    expect(withoutScore('Tanay Gupta to Reyansh Iyer, 1 run, pushed to deep for a single. Score is 90/1.', { runs: 90, wickets: 1 }))
      .toBe('Tanay Gupta to Reyansh Iyer, 1 run, pushed to deep for a single.');
    expect(withoutScore('Shaurya Reddy to Ishaan Rao, no run, keeping the score at 52/1.', { runs: 52, wickets: 1 })).toBe('Shaurya Reddy to Ishaan Rao, no run.');
    expect(withoutScore('Kian Fernandes to Yash Banerjee, no run, 127/3 on the board.', { runs: 127, wickets: 3 })).toBe('Kian Fernandes to Yash Banerjee, no run.');
    expect(withoutScore('A line with no score at all.', { runs: 5, wickets: 0 })).toBe('A line with no score at all.');
  });
});
