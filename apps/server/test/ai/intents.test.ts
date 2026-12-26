import { describe, expect, it } from 'vitest';
import { PLAYERS } from '../../src/ai/ask/ask.js';
import { classifyByCode, parseClassification, playersIn, REFUSE_FUTURE } from '../../src/ai/ask/intents.js';

const c = (q: string) => classifyByCode(q, PLAYERS);

describe('Ask: code-first intent matching', () => {
  it.each([
    ['What is the score?', { kind: 'score' }],
    ['who is the top scorer', { kind: 'top_scorer' }],
    ['Most runs so far?', { kind: 'top_scorer' }],
    ['How many runs has Rao scored?', { kind: 'batter', player: 'Ishaan Rao' }],
    ["Hegde's figures?", { kind: 'bowler', player: 'Omkar Hegde' }],
    ['How many wickets has Omkar Hegde taken', { kind: 'bowler', player: 'Omkar Hegde' }],
    ['Runs in the 5th over?', { kind: 'over', innings: null, over: 5 }],
    ['runs in over 12 of the second innings', { kind: 'over', innings: 2, over: 12 }],
    ['How many runs in overs 1-6?', { kind: 'range', innings: null, from: 1, to: 6 }],
    ['what happened in the last over', { kind: 'last_over' }],
    ['what is the run rate', { kind: 'run_rate' }],
    ['required rate?', { kind: 'run_rate' }],
    ['how many wickets have fallen', { kind: 'wickets' }],
    ['best bowler?', { kind: 'best_bowler' }],
  ])('%s', (q, intent) => {
    expect(c(q)).toEqual({ type: 'intent', intent });
  });

  it.each(['Who will win?', 'who is going to win this', 'Will Rao score a fifty?', 'predict the next over', 'what are the odds'])('refuses a prediction: %s', (q) => {
    expect(c(q)).toEqual({ type: 'refuse', message: REFUSE_FUTURE });
  });

  it.each(["Kohli's IPL average", 'what is the weather at the stadium'])('refuses what the data does not hold: %s', (q) => {
    expect(c(q).type).toBe('refuse');
  });

  it('asks one clarifying question when a name is ambiguous or missing', () => {
    expect(c('how is Rao and Hegde doing').type).toBe('clarify');
    expect(c('how many runs has the batter got').type).toBe('clarify');
    expect(c('runs in over 25').type).toBe('clarify');
  });

  it('leaves the rest to the model (or to the plain refusal when AI is off)', () => {
    expect(c('tell me something interesting')).toEqual({ type: 'unknown' });
  });

  it('finds players by surname or first name, and only real ones', () => {
    expect(playersIn("Kapoor's spell", PLAYERS)).toEqual(['Zubin Kapoor']);
    expect(playersIn('Virat', PLAYERS)).toEqual([]);
  });
});

describe('Ask: the model only picks an intent, and its choice is checked', () => {
  it('accepts a known intent and player', () => {
    expect(parseClassification('{"intent":"batter","player":"Ishaan Rao","over":null}', PLAYERS)).toEqual({ type: 'intent', intent: { kind: 'batter', player: 'Ishaan Rao' } });
  });

  it('never trusts an invented player, an unknown intent, or free text', () => {
    expect(parseClassification('{"intent":"batter","player":"Virat Kohli"}', PLAYERS).type).toBe('clarify');
    expect(parseClassification('{"intent":"win_probability"}', PLAYERS)).toEqual({ type: 'unknown' });
    expect(parseClassification('{"intent":"unsupported"}', PLAYERS).type).toBe('refuse');
    expect(parseClassification('The answer is 42', PLAYERS)).toEqual({ type: 'unknown' });
  });
});
