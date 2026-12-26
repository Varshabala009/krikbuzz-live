import type { BallDto } from '@krikbuzz/shared';
import type { Hype } from './hype.js';
import { endsOver, eventOf } from './overView.js';

/**
 * Voice commentary: the browser's own speech reads hype lines, fours, sixes, wickets and a short
 * score at each over end, for balls that arrive live. Off until the fan turns it on. It never
 * falls behind: one line speaking, at most one waiting (the newest important one), and a waiting
 * line older than 5 s is dropped. Kept free of React so fake speech can test every rule.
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

/** Indian English first, then any English voice; null if there is none. */
export function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const lang = (v: SpeechSynthesisVoice) => (v.lang ?? '').replace('_', '-').toLowerCase();
  return voices.find((v) => lang(v) === 'en-in') ?? voices.find((v) => lang(v).startsWith('en')) ?? null;
}

/** 0: a short call for an ordinary ball (never queued); 1: over-end score; 2: four or six; 3: wicket or hype */
export type Priority = 0 | 1 | 2 | 3;
/** big: a four, six, wicket or hype line, which may cut in on a short call */
export interface Line { text: string; priority: Priority; seq: number; at: number; excited: boolean; interrupt: boolean; big?: boolean }

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];
const counted = (n: number, one: string, many: string) => (n === 1 ? `${one}.` : `${WORDS[n] ?? n} ${many}.`);

/** The very short call for an ordinary ball, from its exact runs and extras. */
export function shortCall(ball: BallDto): string {
  const n = ball.totalRuns;
  switch (ball.extraType) {
    case 'wide': return n === 1 ? 'Wide.' : `Wide, ${(WORDS[n] ?? String(n)).toLowerCase()} runs.`;
    case 'noball': return n === 1 ? 'No ball.' : `No ball, ${(WORDS[n] ?? String(n)).toLowerCase()} runs.`;
    case 'legbye': return counted(ball.extraRuns, 'Leg bye', 'leg byes');
    case 'bye': return counted(ball.extraRuns, 'Bye', 'byes');
    default: return n === 0 ? 'Dot ball.' : counted(n, 'One run', 'runs');
  }
}

/**
 * What to say for a ball, or null. A hype line, when there is one, is all that is said. Never
 * waits for an AI line: only the ball's own facts and the server's score.
 */
export function lineFor(ball: BallDto, hype: Hype | null, now: number): Line | null {
  const event = eventOf(ball);
  const overEnd = endsOver(ball);
  const score = `${ball.score.runs} for ${ball.score.wickets}`;
  const base = { seq: ball.seq, at: now, excited: event === 'six' || event === 'wicket', interrupt: event === 'wicket' };
  if (hype) return { ...base, text: hype.text, priority: 3, big: true };
  const said = event === 'wicket' ? `Wicket! ${ball.wicket?.playerOut ?? ball.striker} is out.`
    : event === 'six' ? `Six! ${ball.striker}.`
      : event === 'four' ? `Four! ${ball.striker}.`
        : null;
  const endText = overEnd ? (ball.score.status !== 'in_progress' ? `End of the innings: ${score}.` : `End of over ${ball.over + 1}: ${score}.`) : null;
  if (!said && !endText) return { ...base, text: shortCall(ball), priority: 0 };
  return { ...base, text: [said, endText].filter(Boolean).join(' '), priority: said ? (event === 'wicket' ? 3 : 2) : 1, big: said !== null };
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

  constructor(
    private readonly synth: CommentarySynth | null,
    private readonly makeUtterance: (text: string) => SpeechSynthesisUtterance,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.unavailable = synth ? null : 'This browser cannot speak.';
  }

  /** Read fresh on every click and before every line: browsers fill the list late, and a list read early goes stale. */
  get voice(): SpeechSynthesisVoice | null {
    try { return pickVoice(this.synth?.getVoices() ?? []); } catch { return null; }
  }

  get blocked(): boolean { return this.blockers.size > 0; }

  /** The fan's button. Turning it on says "Commentary on"; off stops at once. */
  setEnabled(on: boolean): void {
    if (this.unavailable) return;
    this.enabled = on;
    this.stopAll();
    if (on && !this.blocked) this.start({ text: 'Commentary on', priority: 1, seq: 0, at: this.now(), excited: false, interrupt: false });
  }

  /** Hidden tab, lost connection, or the mic / an Ask answer in use: stop; resume with new balls only. */
  setBlocked(reason: Blocker, on: boolean): void {
    if (on) { this.blockers.add(reason); this.stopAll(); } else this.blockers.delete(reason);
  }

  /** A ball that arrived live (never a replayed one). Returns at once: nothing here waits. */
  onLiveBall(ball: BallDto, hype: Hype | null): void {
    if (!this.enabled || this.blocked || this.unavailable) return;
    const line = lineFor(ball, hype, this.now());
    if (!line) return;
    // the browser can drop an utterance without ever firing end or error; then this line would
    // stay "speaking" forever and every moment after it would only wait, never be heard
    if (this.speaking && this.lost(this.speaking)) { this.speaking = null; this.utterance = null; this.waiting = null; }
    // a short call: only into silence, never queued
    if (line.priority === 0) { if (!this.speaking && !this.waiting) this.start(line); return; }
    if (!this.speaking) { this.start(line); return; }
    // a big moment cuts in on a short call
    if (line.big && this.speaking.priority === 0) { this.stopAll(); this.start(line); return; }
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
    u.rate = line.excited ? 1.15 : 1.05;
    u.pitch = line.excited ? 1.2 : 1;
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
