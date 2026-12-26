import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AnswerCard, AskPanel } from '../src/components/AskPanel.js';
import { errorKind, listenOnce, recognitionCtor, Speaker } from '../src/lib/voice.js';
import type { HeardResult, RecognitionLike } from '../src/lib/voice.js';

/** A fake recognition: the test drives its events. */
function fakeRecognition(opts: { throwOnStart?: boolean } = {}) {
  const made: (RecognitionLike & { started: boolean; stopped: boolean })[] = [];
  class Fake implements RecognitionLike {
    lang = ''; interimResults = false; continuous = true; maxAlternatives = 5;
    onresult: RecognitionLike['onresult'] = null;
    onerror: RecognitionLike['onerror'] = null;
    onend: RecognitionLike['onend'] = null;
    started = false; stopped = false;
    constructor() { made.push(this); }
    start() { if (opts.throwOnStart) throw new Error('busy'); this.started = true; }
    stop() { this.stopped = true; this.onend?.(); }
    abort() { this.onend?.(); }
  }
  const results = (...parts: [string, boolean][]) => ({ resultIndex: 0, results: parts.map(([t, isFinal]) => Object.assign([{ transcript: t }], { isFinal })) });
  return { Ctor: Fake, made, results };
}

function listen(f: ReturnType<typeof fakeRecognition>) {
  const partials: string[] = [];
  const done: HeardResult[] = [];
  const stop = listenOnce(f.Ctor, { onPartial: (t) => partials.push(t), onDone: (r) => done.push(r) });
  return { partials, done, stop, rec: f.made[0]! };
}

describe('voice input', () => {
  it('shows the words as they are heard, then gives the final text once', () => {
    const f = fakeRecognition();
    const l = listen(f);
    expect(l.rec).toMatchObject({ started: true, interimResults: true, continuous: false, lang: 'en-IN' });
    l.rec.onresult?.(f.results(['who is the', false]));
    l.rec.onresult?.(f.results(['who is the top scorer', true]));
    l.rec.onend?.();
    l.rec.onend?.(); // a second end is ignored
    expect(l.partials).toEqual(['who is the', 'who is the top scorer']);
    expect(l.done).toEqual([{ kind: 'heard', text: 'who is the top scorer' }]);
  });

  it('nothing heard, permission denied, no microphone and other errors each end listening with a reason', () => {
    for (const [code, kind] of [['no-speech', 'nothing'], ['not-allowed', 'denied'], ['service-not-allowed', 'denied'], ['audio-capture', 'no_mic'], ['network', 'error']] as const) {
      const f = fakeRecognition();
      const l = listen(f);
      l.rec.onerror?.({ error: code });
      l.rec.onend?.();
      expect(l.done.map((d) => d.kind), code).toEqual([kind]);
    }
    const silent = listen(fakeRecognition());
    silent.rec.onend?.(); // ended with no words and no error
    expect(silent.done).toEqual([{ kind: 'nothing' }]);
    expect(errorKind('aborted')).toEqual({ kind: 'nothing' });
  });

  it('a recogniser that will not start reports an error instead of hanging', () => {
    const l = listen(fakeRecognition({ throwOnStart: true }));
    expect(l.done).toEqual([{ kind: 'error', detail: 'start' }]);
  });

  it('stopping early still ends once', () => {
    const f = fakeRecognition();
    const l = listen(f);
    l.stop();
    expect(l.rec.stopped).toBe(true);
    expect(l.done).toEqual([{ kind: 'nothing' }]);
  });

  it('finds the standard or webkit constructor, and reports an unsupported browser', () => {
    const C = fakeRecognition().Ctor;
    expect(recognitionCtor({ SpeechRecognition: C })).toBe(C);
    expect(recognitionCtor({ webkitSpeechRecognition: C })).toBe(C);
    expect(recognitionCtor({})).toBeNull();
    expect(recognitionCtor(undefined)).toBeNull();
  });

  it('typing always works: the box and Ask button render with the mic, with no browser speech at all', () => {
    const html = renderToStaticMarkup(<AskPanel matchId="demo" session={null} />);
    expect(html).toMatch(/<input[^>]+maxLength="300"/);
    expect(html).toContain('aria-label="Ask by voice"');
    expect(html).toMatch(/type="submit"[^>]*>Ask</);
  });
});

describe('reading answers aloud', () => {
  function speaker() {
    const synth = { speak: vi.fn(), pause: vi.fn(), resume: vi.fn(), cancel: vi.fn() };
    const utterances: { text: string; lang?: string; onend?: (() => void) | null }[] = [];
    const s = new Speaker(synth, (text) => { const u = { text } as unknown as SpeechSynthesisUtterance; utterances.push(u as never); return u; }, () => undefined);
    return { s, synth, utterances };
  }

  it('play, pause, resume and stop', () => {
    const { s, synth, utterances } = speaker();
    s.play('a1', 'Top scorer: Rao (40 from 30 balls).');
    expect(s).toMatchObject({ state: 'speaking', current: 'a1' });
    expect(utterances[0]).toMatchObject({ text: 'Top scorer: Rao (40 from 30 balls).', lang: 'en-IN' });
    s.pause();
    expect(s.state).toBe('paused');
    s.play('a1', 'ignored');
    expect(synth.resume).toHaveBeenCalledTimes(1);
    expect(s.state).toBe('speaking');
    s.stop();
    expect(s).toMatchObject({ state: 'idle', current: null });
    expect(synth.cancel).toHaveBeenCalled();
  });

  it('a new answer stops the old one; a late end from the old one changes nothing', () => {
    const { s, utterances } = speaker();
    s.play('a1', 'one');
    s.play('a2', 'two');
    expect(s.current).toBe('a2');
    utterances[0]!.onend?.();
    expect(s).toMatchObject({ state: 'speaking', current: 'a2' });
    utterances[1]!.onend?.();
    expect(s.state).toBe('idle');
  });

  it('with no speech in the browser, nothing breaks and no controls show', () => {
    const s = new Speaker(null, () => ({}) as SpeechSynthesisUtterance, () => undefined);
    expect(s.supported).toBe(false);
    s.play('a1', 'x'); s.pause(); s.stop();
    expect(s.state).toBe('idle');
    const reply = { answer: 'Score 50/1.', kind: 'answer' as const, intent: 'score', scope: null, computation: null, evidence: [], classifiedBy: 'code' as const };
    expect(renderToStaticMarkup(<AnswerCard exchange={{ question: 'score?', reply, id: 'a1' }} />)).not.toContain('Read aloud');
    const { s: on } = speaker();
    expect(renderToStaticMarkup(<AnswerCard exchange={{ question: 'score?', reply, id: 'a1' }} speaker={on} />)).toContain('Read aloud');
  });
});
