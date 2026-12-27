import type { BallDto } from '@krikbuzz/shared';
import { endKindOf, factsOf, kindOf, LinePicker } from './voiceLines.js';
import type { LineKind } from './voiceLines.js';

/**
 * Voice commentary: the browser's own speech gives a TV-style spoken line for balls that arrive
 * live, written for the ear by voiceLines (never the feed text). Off until the fan turns it on.
 * It never falls behind: one line speaking, at most one waiting (the newest important one), a
 * waiting line is dropped when the next ball arrives (or after 5 s), and an old ball is ignored.
 * Ordinary balls are spoken only into silence, so a big line always finishes; a wicket may cut
 * in. Kept free of React so fake speech can test every rule.
 */

/** The part of speechSynthesis that is used. */
export interface CommentarySynth {
  speak(u: SpeechSynthesisUtterance): void;
  cancel(): void;
  getVoices(): SpeechSynthesisVoice[];
  /** the browser's own view: is anything speaking or queued */
  readonly speaking?: boolean;
  readonly pending?: boolean;
}

export const MAX_WAIT_MS = 5000;
/** a line still "speaking" after this long has been lost (its end event never came) */
export const LOST_AFTER_MS = 15_000;

/** An English (India) "Natural" voice first, then any en-IN voice, then any English voice; null if none. */
export function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const lang = (v: SpeechSynthesisVoice) => (v.lang ?? '').replace('_', '-').toLowerCase();
  const india = voices.filter((v) => lang(v) === 'en-in');
  return india.find((v) => /natural/i.test(v.name ?? '')) ?? india[0] ?? voices.find((v) => lang(v).startsWith('en')) ?? null;
}

/** 0: an ordinary ball (never queued); 1: over or innings end; 2: four or six; 3: wicket */
export type Priority = 0 | 1 | 2 | 3;
/** big: a four, six or wicket, which may cut in on a less important line */
export interface Line { text: string; kind: LineKind | 'on'; priority: Priority; seq: number; cycle: number; at: number; interrupt: boolean; big?: boolean }

/** Delivery by kind: faster and higher for sixes and wickets, calmer for ordinary balls. */
export const DELIVERY: Record<LineKind | 'on', { rate: number; pitch: number }> = {
  six: { rate: 1.15, pitch: 1.25 },
  wicket: { rate: 1.12, pitch: 1.2 },
  four: { rate: 1.08, pitch: 1.12 },
  matchEnd: { rate: 1.06, pitch: 1.12 },
  inningsEnd: { rate: 1.02, pitch: 1.05 },
  overEnd: { rate: 1, pitch: 1 },
  on: { rate: 1, pitch: 1 },
  dot: { rate: 0.95, pitch: 0.95 },
  single: { rate: 0.95, pitch: 0.95 },
  runs: { rate: 0.97, pitch: 0.97 },
  wide: { rate: 0.95, pitch: 0.95 },
  noball: { rate: 1, pitch: 1 },
  byes: { rate: 0.95, pitch: 0.95 },
};

const PRIORITY: Record<LineKind, Priority> = {
  wicket: 3, six: 2, four: 2, matchEnd: 1, inningsEnd: 1, overEnd: 1,
  dot: 0, single: 0, runs: 0, wide: 0, noball: 0, byes: 0,
};

/**
 * The lines for the last held ball, in the order to say them: the ball's own line, then the over
 * or innings end. An ordinary ball that ends an over gets only the end line.
 */
export function linesFor(held: readonly BallDto[], picker: LinePicker, now: number): Line[] {
  const facts = factsOf(held);
  if (!facts) return [];
  const { ball } = facts;
  const make = (kind: LineKind): Line | null => {
    const text = picker.pick(kind, facts);
    const priority = PRIORITY[kind];
    return text === null ? null : { text, kind, priority, seq: ball.seq, cycle: ball.cycle, at: now, interrupt: kind === 'wicket', big: priority >= 2 };
  };
  const kind = kindOf(ball);
  const end = endKindOf(ball);
  const out: (Line | null)[] = [];
  if (PRIORITY[kind] > 0 || !end) out.push(make(kind));
  if (end) out.push(make(end));
  return out.filter((l): l is Line => l !== null);
}

export type Blocker = 'hidden' | 'offline' | 'speech';

export class VoiceCommentary {
  enabled = false;
  /** why the button is disabled, or null: only when the browser has no speech at all, never because of the voice list */
  readonly unavailable: string | null;
  speaking: Line | null = null;
  waiting: Line | null = null;
  private readonly blockers = new Set<Blocker>();
  private utterance: SpeechSynthesisUtterance | null = null;
  /** the newest ball handled, so an older one is never spoken */
  private last: { cycle: number; seq: number } | null = null;
  readonly picker: LinePicker;

  constructor(
    private readonly synth: CommentarySynth | null,
    private readonly makeUtterance: (text: string) => SpeechSynthesisUtterance,
    private readonly now: () => number = () => Date.now(),
    rand: () => number = Math.random,
  ) {
    this.picker = new LinePicker(rand);
    this.unavailable = synth ? null : 'This browser cannot speak.';
  }

  /** Read fresh on every click and before every line: browsers fill the list late, and a list read early goes stale. */
  get voice(): SpeechSynthesisVoice | null {
    try { return pickVoice(this.synth?.getVoices() ?? []); } catch { return null; }
  }

  get blocked(): boolean { return this.blockers.size > 0; }

  /** The fan's button. Turning it on says "Commentary on" (only a wicket cuts it short); off stops at once. */
  setEnabled(on: boolean): void {
    if (this.unavailable) return;
    this.enabled = on;
    this.stopAll();
    if (on && !this.blocked) this.start({ text: 'Commentary on', kind: 'on', priority: 2, seq: 0, cycle: 0, at: this.now(), interrupt: false });
  }

  /** Hidden tab, lost connection, or the mic / an Ask answer in use: stop; resume with new balls only. */
  setBlocked(reason: Blocker, on: boolean): void {
    if (on) { this.blockers.add(reason); this.stopAll(); } else this.blockers.delete(reason);
  }

  /**
   * A ball that arrived live (never a replayed one): the held balls, newest last, so the line
   * can use exact figures. Returns at once: nothing here waits.
   */
  onLiveBall(held: readonly BallDto[]): void {
    if (!this.enabled || this.blocked || this.unavailable) return;
    const ball = held.at(-1);
    if (!ball) return;
    // never an old ball: one at or before the newest already handled, in the same loop
    if (this.last && ball.cycle === this.last.cycle && ball.seq <= this.last.seq) return;
    this.last = { cycle: ball.cycle, seq: ball.seq };
    // the browser can drop an utterance without ever firing end or error; then this line would
    // stay "speaking" forever and every moment after it would only wait, never be heard
    if (this.speaking && this.lost(this.speaking)) { this.speaking = null; this.utterance = null; this.waiting = null; }
    // a line still waiting from an earlier ball is old now: never said after the next ball
    if (this.waiting && (this.waiting.cycle !== ball.cycle || this.waiting.seq !== ball.seq)) this.waiting = null;
    for (const line of linesFor(held, this.picker, this.now())) this.offer(line);
  }

  private offer(line: Line): void {
    // an ordinary ball: only into silence, never queued
    if (line.priority === 0) { if (!this.speaking && !this.waiting) this.start(line); return; }
    if (!this.speaking) { this.start(line); return; }
    // a four, six or wicket cuts in on anything less important (an ordinary call, an over's score)
    if (line.big && this.speaking.priority < line.priority) { this.stopAll(); this.start(line); return; }
    // a wicket cuts in on anything but another wicket
    if (line.interrupt && !this.speaking.interrupt) { this.stopAll(); this.start(line); return; }
    // one waiting line: always the newest important one
    if (!this.waiting || line.priority >= this.waiting.priority || this.now() - this.waiting.at > MAX_WAIT_MS) this.waiting = line;
  }

  private lost(line: Line): boolean {
    const idle = this.synth?.speaking === false && this.synth.pending !== true;
    return idle || this.now() - line.at > LOST_AFTER_MS;
  }

  private start(line: Line): void {
    if (!this.synth) return;
    const u = this.makeUtterance(line.text);
    const voice = this.voice; // fresh: none found yet still speaks, as en-IN
    u.lang = voice?.lang.replace('_', '-') ?? 'en-IN';
    if (voice) u.voice = voice;
    u.rate = DELIVERY[line.kind].rate;
    u.pitch = DELIVERY[line.kind].pitch;
    u.onend = () => { if (this.utterance === u) this.next(); };
    u.onerror = u.onend;
    this.utterance = u;
    this.speaking = { ...line, at: this.now() };
    try { this.synth.speak(u); } catch { this.utterance = null; this.speaking = null; }
  }

  private next(): void {
    this.utterance = null;
    this.speaking = null;
    const w = this.waiting;
    this.waiting = null;
    if (w && this.enabled && !this.blocked && this.now() - w.at <= MAX_WAIT_MS) this.start(w);
  }

  private stopAll(): void {
    const mine = this.speaking !== null;
    this.waiting = null;
    this.speaking = null;
    this.utterance = null;
    // only cancel speech that is ours, so an Ask answer about to be read is never cut off
    if (mine) { try { this.synth?.cancel(); } catch { /* nothing to stop */ } }
  }
}
