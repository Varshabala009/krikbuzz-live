/**
 * Voice for Ask, using only the browser's own speech APIs (no package, nothing sent by us).
 * Speech recognition may be done by the browser vendor's service; the page only receives text.
 * Kept free of React so the state handling can be tested with fakes.
 */

import { claimSpeech, releaseSpeech } from './speechBus.js';

/** The small part of the Web Speech recognition API that is used (not in TypeScript's DOM types). */
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionCtor = new () => RecognitionLike;

/** The recognition constructor, or null in a browser without it (Firefox, for example). */
export function recognitionCtor(win: unknown = typeof window === 'undefined' ? undefined : window): RecognitionCtor | null {
  const w = win as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor } | undefined;
  return w?.SpeechRecognition ?? w?.webkitSpeechRecognition ?? null;
}

/** How listening ended. */
export type HeardResult =
  | { kind: 'heard'; text: string }
  | { kind: 'nothing' }
  | { kind: 'denied' }
  | { kind: 'no_mic' }
  | { kind: 'error'; detail: string };

export const VOICE_MESSAGES: Record<Exclude<HeardResult['kind'], 'heard'>, string> = {
  nothing: "I didn't hear anything. Try again, or type your question.",
  denied: 'The microphone is blocked for this site. Allow it in the browser’s site settings, or type your question.',
  no_mic: 'No microphone was found. Type your question instead.',
  error: 'Voice input stopped working. Type your question instead.',
};
export const UNSUPPORTED_MESSAGE = 'This browser has no voice input. Type your question instead.';

/** Maps a recognition error code to what the fan is told. */
export function errorKind(code: string): Exclude<HeardResult, { kind: 'heard' }> {
  if (code === 'not-allowed' || code === 'service-not-allowed') return { kind: 'denied' };
  if (code === 'no-speech' || code === 'aborted') return { kind: 'nothing' };
  if (code === 'audio-capture') return { kind: 'no_mic' };
  return { kind: 'error', detail: code };
}

/**
 * Listens once. `onPartial` gets the words heard so far (shown in the box); `onDone` is called
 * exactly once with the outcome. Returns a function that stops listening early.
 */
export function listenOnce(
  Ctor: RecognitionCtor,
  handlers: { onPartial: (text: string) => void; onDone: (result: HeardResult) => void },
  lang = 'en-IN',
): () => void {
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = '';
  let failure: HeardResult | null = null;
  let done = false;
  const finish = (result: HeardResult) => {
    if (done) return;
    done = true;
    handlers.onDone(result);
  };
  rec.onresult = (event) => {
    let partial = '';
    finalText = '';
    for (let i = 0; i < event.results.length; i++) {
      const result = event.results[i]!;
      const text = result[0]?.transcript ?? '';
      if (result.isFinal) finalText += text;
      else partial += text;
    }
    handlers.onPartial((finalText + partial).trim());
  };
  rec.onerror = (event) => { failure = errorKind(event.error); };
  rec.onend = () => {
    const text = finalText.trim();
    finish(text ? { kind: 'heard', text } : failure ?? { kind: 'nothing' });
  };
  try {
    rec.start();
  } catch {
    finish({ kind: 'error', detail: 'start' });
  }
  return () => rec.stop();
}

/** The part of speechSynthesis that is used. */
export interface SynthLike {
  speak(utterance: SpeechSynthesisUtterance): void;
  pause(): void;
  resume(): void;
  cancel(): void;
}
export type SpeakState = 'idle' | 'speaking' | 'paused';

/** Reads one answer aloud at a time, with play, pause and stop. */
export class Speaker {
  state: SpeakState = 'idle';
  /** which answer is being read, so only its controls show as active */
  current: string | null = null;
  private utterance: SpeechSynthesisUtterance | null = null;
  constructor(
    private readonly synth: SynthLike | null,
    private readonly makeUtterance: (text: string) => SpeechSynthesisUtterance,
    private readonly onChange: () => void,
  ) {}

  static fromWindow(onChange: () => void): Speaker {
    const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    return new Speaker(synth, (text) => new SpeechSynthesisUtterance(text), onChange);
  }

  get supported(): boolean { return this.synth !== null; }

  play(id: string, text: string): void {
    if (!this.synth) return;
    if (this.current === id && this.state === 'paused') {
      this.synth.resume();
      this.set('speaking', id);
      return;
    }
    this.stop();
    const u = this.makeUtterance(text);
    u.lang = 'en-IN';
    u.onend = () => { if (this.utterance === u) { this.utterance = null; this.set('idle', null); } };
    u.onerror = u.onend;
    this.utterance = u;
    this.set('speaking', id);
    this.synth.speak(u);
  }

  pause(): void {
    if (!this.synth || this.state !== 'speaking') return;
    this.synth.pause();
    this.set('paused', this.current);
  }

  stop(): void {
    if (!this.synth) return;
    this.utterance = null;
    this.synth.cancel();
    if (this.state !== 'idle') this.set('idle', null);
  }

  private set(state: SpeakState, id: string | null) {
    this.state = state;
    this.current = id;
    // voice commentary keeps quiet while an Ask answer is being read (or paused mid-answer)
    if (state === 'idle') releaseSpeech('ask'); else claimSpeech('ask');
    this.onChange();
  }
}
