import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { VoiceToggle } from '../src/components/VoiceToggle.js';
import { claimSpeech, releaseSpeech, speechInUse } from '../src/lib/speechBus.js';
import { LOST_AFTER_MS, lineFor, shortCall, MAX_WAIT_MS, pickVoice, VoiceCommentary } from '../src/lib/voiceCommentary.js';
import { ball, score } from './helpers.js';

const v = (lang: string, name = lang) => ({ lang, name }) as SpeechSynthesisVoice;
type U = { text: string; rate?: number; pitch?: number; lang?: string; voice?: unknown; onend?: (() => void) | null };

function fake(voices = [v('en-US'), v('en-IN', 'Heera')]) {
  const spoken: U[] = [];
  const synth = { speak: vi.fn((u: U) => void spoken.push(u)), cancel: vi.fn(), getVoices: () => voices };
  let now = 1000;
  const vc = new VoiceCommentary(synth as never, (text) => ({ text }) as unknown as SpeechSynthesisUtterance, () => now);
  return { vc, synth, spoken, tick: (ms: number) => { now += ms; }, end: () => spoken.at(-1)?.onend?.() };
}
const four = (seq: number) => ball(seq, { batterRuns: 4, striker: 'Rao' });
const six = (seq: number) => ball(seq, { batterRuns: 6, striker: 'Rao' });
const out = (seq: number) => ball(seq, { wicket: { type: 'bowled', playerOut: 'Rao', newBatter: 'Dev' } } as never);

describe('the button and the voice', () => {
  it('is off until turned on, then says "Commentary on"', () => {
    const f = fake();
    expect(f.vc.enabled).toBe(false);
    f.vc.onLiveBall(four(1), null);
    expect(f.spoken).toEqual([]);
    f.vc.setEnabled(true);
    expect(f.spoken.map((u) => u.text)).toEqual(['Commentary on']);
  });

  it('prefers en-IN (any spelling or case), then any English voice', () => {
    expect(pickVoice([v('fr-FR'), v('en-GB'), v('en_IN')])?.lang).toBe('en_IN');
    expect(pickVoice([v('en-US'), v('EN-in')])?.lang).toBe('EN-in');
    expect(pickVoice([v('fr-FR'), v('en-GB')])?.lang).toBe('en-GB');
    expect(pickVoice([v('fr-FR')])).toBeNull();
    const f = fake();
    f.vc.setEnabled(true);
    expect(f.spoken[0]).toMatchObject({ lang: 'en-IN' });
  });

  it('is disabled only when the browser has no speech at all, never because of the voice list', () => {
    expect(new VoiceCommentary(null, () => ({}) as SpeechSynthesisUtterance).unavailable).toBe('This browser cannot speak.');
    expect(fake([]).vc.unavailable).toBeNull();
    expect(fake([v('fr-FR')]).vc.unavailable).toBeNull();
    const html = renderToStaticMarkup(<VoiceToggle enabled={false} unavailable="This browser cannot speak." onToggle={() => undefined} />);
    expect(html).toContain('disabled=""');
    expect(html).toContain('Commentary voice unavailable: This browser cannot speak.');
    expect(renderToStaticMarkup(<VoiceToggle enabled onToggle={() => undefined} unavailable={null} />)).toContain('aria-pressed="true"');
  });

  it('an empty list at first, then voices with no event: the button works and the next line uses them', () => {
    const voices: SpeechSynthesisVoice[] = [];
    const f = fake(voices);
    f.vc.setEnabled(true); // none found yet: still speaks, as en-IN
    expect(f.vc.enabled).toBe(true);
    expect(f.spoken[0]).toMatchObject({ text: 'Commentary on', lang: 'en-IN' });
    expect(f.spoken[0]?.voice).toBeUndefined();
    f.end();
    voices.push(v('en-US'), v('en_IN', 'Heera')); // filled later, no voiceschanged event
    f.vc.onLiveBall(four(1), null);
    expect(f.spoken[1]).toMatchObject({ text: 'Four! Rao.', lang: 'en-IN', voice: { name: 'Heera' } });
  });

  it('no English at first, then English later: the button works and switches to it', () => {
    const voices = [v('fr-FR'), v('hi-IN')];
    const f = fake(voices);
    expect(f.vc.unavailable).toBeNull();
    f.vc.setEnabled(true);
    expect(f.spoken[0]).toMatchObject({ lang: 'en-IN' });
    expect(f.spoken[0]?.voice).toBeUndefined();
    f.end();
    voices.push(v('en-GB', 'Hazel'));
    f.vc.onLiveBall(six(2), null);
    expect(f.spoken[1]).toMatchObject({ lang: 'en-GB', voice: { name: 'Hazel' } });
  });

  it('the hook listens with addEventListener and reads the list again right after', async () => {
    const { readFileSync } = await import('node:fs');
    const hook = readFileSync(new URL('../src/hooks/useVoiceCommentary.ts', import.meta.url), 'utf8');
    expect(hook).toContain("synth.addEventListener('voiceschanged', again);\n    again();");
    expect(hook).not.toContain('onvoiceschanged =');
  });
});

describe('what is spoken', () => {
  it('hype lines, fours, sixes, wickets and the over-end score; a hype line alone; no AI line needed', () => {
    const now = 0;
    expect(lineFor(ball(3), null, now)).toMatchObject({ text: 'One run.', priority: 0 }); // a single: a short call, lowest priority
    expect(lineFor(four(3), null, now)?.text).toBe('Four! Rao.');
    expect(lineFor(six(3), null, now)?.text).toBe('Six! Rao.');
    expect(lineFor(out(3), null, now)?.text).toBe('Wicket! Rao is out.');
    const end = ball(6, { score: { ...score(40, 6), wickets: 2 } }); // the 6th legal ball ends over 1
    expect(lineFor(end, null, now)?.text).toBe('End of over 1: 40 for 2.');
    expect(lineFor(six(3), { kind: 'three_boundaries', text: 'Three boundaries in a row! Unstoppable!' }, now)?.text).toBe('Three boundaries in a row! Unstoppable!');
    expect(lineFor({ ...four(3), commentary: null }, null, now)?.text).toBe('Four! Rao.'); // without waiting for any commentary
  });

  it('slightly faster and higher for sixes and wickets', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    f.vc.onLiveBall(four(1), null); f.end();
    f.vc.onLiveBall(six(2), null); f.end();
    f.vc.onLiveBall(out(3), null);
    const [, fourU, sixU, outU] = f.spoken;
    expect(fourU).toMatchObject({ rate: 1.05, pitch: 1 });
    expect(sixU).toMatchObject({ rate: 1.15, pitch: 1.2 });
    expect(outU).toMatchObject({ rate: 1.15, pitch: 1.2 });
  });
});

describe('never falling behind', () => {
  it('keeps at most one waiting line, always the newest important one', () => {
    const f = fake();
    f.vc.setEnabled(true); // "Commentary on" is speaking
    f.vc.onLiveBall(four(1), null);
    f.vc.onLiveBall(four(2), null);
    expect(f.vc.waiting?.seq).toBe(2); // the newer replaces the older
    f.vc.onLiveBall(ball(6, { score: score(6, 6) }), null); // an over-end score is less important than a waiting four
    expect(f.vc.waiting?.seq).toBe(2);
    f.end();
    expect(f.spoken.map((u) => u.text)).toEqual(['Commentary on', 'Four! Rao.']);
    expect(f.vc.waiting).toBeNull();
  });

  it('drops a waiting line older than 5 seconds', () => {
    const f = fake();
    f.vc.setEnabled(true);
    f.vc.onLiveBall(four(1), null);
    f.tick(MAX_WAIT_MS + 1);
    f.end();
    expect(f.spoken.map((u) => u.text)).toEqual(['Commentary on']);
  });

  it('a wicket may interrupt', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    f.vc.onLiveBall(four(1), null);
    f.vc.onLiveBall(out(2), null);
    expect(f.synth.cancel).toHaveBeenCalled();
    expect(f.spoken.at(-1)?.text).toBe('Wicket! Rao is out.');
    f.vc.onLiveBall(out(3), null); // a wicket does not cut off another wicket: it waits
    expect(f.vc.waiting?.seq).toBe(3);
  });

  it('a lost utterance (end never fires) does not silence every moment after it', () => {
    // the bug: "Commentary on" was heard, its end event never came, and nothing after it spoke
    const f = fake();
    f.vc.setEnabled(true); // no f.end(): the event is lost
    f.vc.onLiveBall(four(1), null);
    expect(f.spoken.map((u) => u.text)).toEqual(['Commentary on']); // the browser still says it is speaking: wait
    f.tick(LOST_AFTER_MS + 1);
    f.vc.onLiveBall(six(2), null);
    expect(f.spoken.map((u) => u.text)).toEqual(['Commentary on', 'Six! Rao.']);
    // and at once when the browser says nothing is speaking or queued
    const g = fake();
    (g.synth as { speaking?: boolean }).speaking = true;
    g.vc.setEnabled(true);
    (g.synth as { speaking?: boolean }).speaking = false;
    g.vc.onLiveBall(four(1), null);
    expect(g.spoken.map((u) => u.text)).toEqual(['Commentary on', 'Four! Rao.']);
  });

  it('returns at once, even if the browser\'s speech throws', () => {
    const synth = { speak: () => { throw new Error('busy'); }, cancel: () => undefined, getVoices: () => [v('en-IN')] };
    const vc = new VoiceCommentary(synth as never, (t) => ({ text: t }) as unknown as SpeechSynthesisUtterance);
    vc.setEnabled(true);
    const t = performance.now();
    expect(() => vc.onLiveBall(six(1), null)).not.toThrow();
    expect(performance.now() - t).toBeLessThan(20);
  });
});

describe('stops, then resumes with new balls only', () => {
  it.each(['hidden', 'offline', 'speech'] as const)('%s: stops at once, drops the waiting line, and speaks only balls after it clears', (reason) => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    f.vc.onLiveBall(four(1), null);
    f.vc.onLiveBall(six(2), null);
    f.vc.setBlocked(reason, true);
    expect(f.synth.cancel).toHaveBeenCalled();
    expect(f.vc.waiting).toBeNull();
    f.vc.onLiveBall(out(3), null); // while stopped: not spoken, not kept
    f.vc.setBlocked(reason, false);
    f.end();
    expect(f.spoken.map((u) => u.text)).toEqual(['Commentary on', 'Four! Rao.']);
    f.vc.onLiveBall(four(4), null);
    expect(f.spoken.at(-1)?.text).toBe('Four! Rao.');
    expect(f.spoken).toHaveLength(3);
  });

  it('mute stops at once', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    f.vc.onLiveBall(four(1), null);
    f.vc.setEnabled(false);
    expect(f.synth.cancel).toHaveBeenCalled();
    f.vc.onLiveBall(six(2), null);
    expect(f.spoken).toHaveLength(2);
  });

  it('the mic and an Ask answer claim speech; commentary is told', () => {
    expect(speechInUse()).toBe(false);
    claimSpeech('mic');
    expect(speechInUse()).toBe(true);
    releaseSpeech('mic');
    expect(speechInUse()).toBe(false);
  });

  it('replayed balls are never spoken: only the ball that just arrived live (animateSeq)', async () => {
    const { readFileSync } = await import('node:fs');
    const hook = readFileSync(new URL('../src/hooks/useVoiceCommentary.ts', import.meta.url), 'utf8');
    expect(hook).toContain('if (!ball || ball.seq !== animateSeq) return;');
    const feed = readFileSync(new URL('../src/hooks/useMatchFeed.ts', import.meta.url), 'utf8');
    expect(feed).toContain('// the ball that may animate: one that arrived on its own while live, never a replayed batch');
  });
});

describe('a short call on every other live ball', () => {
  const x = (seq: number, e: Partial<import('@krikbuzz/shared').BallDto>) => ball(seq, { ballInOver: 0, ...e });
  it('uses the exact runs and extras', () => {
    expect(shortCall(x(1, { batterRuns: 0, totalRuns: 0 }))).toBe('Dot ball.');
    expect(shortCall(x(1, {}))).toBe('One run.');
    expect(shortCall(x(1, { batterRuns: 2, totalRuns: 2 }))).toBe('Two runs.');
    expect(shortCall(x(1, { batterRuns: 3, totalRuns: 3 }))).toBe('Three runs.');
    expect(shortCall(x(1, { legal: false, batterRuns: 0, extraType: 'wide', extraRuns: 1, totalRuns: 1 }))).toBe('Wide.');
    expect(shortCall(x(1, { legal: false, batterRuns: 0, extraType: 'wide', extraRuns: 5, totalRuns: 5 }))).toBe('Wide, five runs.');
    expect(shortCall(x(1, { legal: false, batterRuns: 0, extraType: 'noball', extraRuns: 1, totalRuns: 1 }))).toBe('No ball.');
    expect(shortCall(x(1, { legal: false, batterRuns: 1, extraType: 'noball', extraRuns: 1, totalRuns: 2 }))).toBe('No ball, two runs.');
    expect(shortCall(x(1, { batterRuns: 0, extraType: 'legbye', extraRuns: 1, totalRuns: 1 }))).toBe('Leg bye.');
    expect(shortCall(x(1, { batterRuns: 0, extraType: 'legbye', extraRuns: 2, totalRuns: 2 }))).toBe('Two leg byes.');
    expect(shortCall(x(1, { batterRuns: 0, extraType: 'bye', extraRuns: 4, totalRuns: 4 }))).toBe('Four byes.');
  });

  it('12 balls in a row: each spoken or skipped for a stated reason; no big moment is lost', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end(); // "Commentary on" done
    const hype = { kind: 'two_wickets' as const, text: 'Two wickets in 4 balls! What a turnaround!' };
    const steps: [string, () => void, string | null][] = [
      ['1 dot, into silence: spoken', () => f.vc.onLiveBall(x(1, { batterRuns: 0, totalRuns: 0 }), null), 'Dot ball.'],
      ['2 single, during a short call: skipped, never queued', () => f.vc.onLiveBall(x(2, {}), null), null],
      ['   (the dot ball ends)', () => f.end(), null],
      ['3 wide, into silence: spoken', () => f.vc.onLiveBall(x(3, { legal: false, batterRuns: 0, extraType: 'wide', extraRuns: 1, totalRuns: 1 }), null), 'Wide.'],
      ['4 four, during a short call: cuts in', () => f.vc.onLiveBall(x(4, { batterRuns: 4, totalRuns: 4, striker: 'Rao' }), null), 'Four! Rao.'],
      ['5 two, while the four speaks: skipped', () => f.vc.onLiveBall(x(5, { batterRuns: 2, totalRuns: 2 }), null), null],
      ['6 six, while the four speaks: waits', () => { f.vc.onLiveBall(x(6, { batterRuns: 6, totalRuns: 6, striker: 'Rao' }), null); expect(f.vc.waiting?.seq).toBe(6); }, null],
      ['7 leg bye, with a line waiting: skipped', () => f.vc.onLiveBall(x(7, { batterRuns: 0, extraType: 'legbye', extraRuns: 1, totalRuns: 1 }), null), null],
      ['   (the four ends: the waiting six is spoken)', () => f.end(), 'Six! Rao.'],
      ['   (the six ends)', () => f.end(), null],
      ['8 no ball, into silence: spoken', () => f.vc.onLiveBall(x(8, { legal: false, batterRuns: 0, extraType: 'noball', extraRuns: 1, totalRuns: 1 }), null), 'No ball.'],
      ['9 wicket, during a short call: cuts in', () => f.vc.onLiveBall(x(9, { batterRuns: 0, totalRuns: 0, wicket: { type: 'bowled', playerOut: 'Rao', newBatter: 'Dev' } } as never), null), 'Wicket! Rao is out.'],
      ['10 dot, while the wicket speaks: skipped', () => f.vc.onLiveBall(x(10, { batterRuns: 0, totalRuns: 0 }), null), null],
      ['11 over-end single, while the wicket speaks: waits', () => { f.vc.onLiveBall(ball(12, { seq: 11, ballInOver: 5, over: 0 }), null); expect(f.vc.waiting).toMatchObject({ seq: 11, priority: 1, text: expect.stringMatching(/^End of over 1: /) }); }, null],
      ['12 hype line, while the wicket speaks: replaces the waiting score (more important)', () => { f.vc.onLiveBall(x(12, { batterRuns: 0, totalRuns: 0 }), hype); expect(f.vc.waiting?.seq).toBe(12); }, null],
      ['   (the wicket ends: the hype line is spoken)', () => f.end(), hype.text],
    ];
    for (const [why, act, said] of steps) {
      const before = f.spoken.length;
      act();
      expect(f.spoken.slice(before).map((u) => u.text), why).toEqual(said ? [said] : []);
    }
    const all = f.spoken.map((u) => u.text);
    for (const big of ['Four! Rao.', 'Six! Rao.', 'Wicket! Rao is out.', hype.text]) expect(all, 'big moments are never lost').toContain(big);
    expect(f.synth.cancel).toHaveBeenCalledTimes(2); // only the two cut-ins
  });
});
