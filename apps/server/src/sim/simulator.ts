import type { BallSink, BallSource, CycleInfo, PlayedEntry } from './ballSource.js';
import { SimulatorError } from './errors.js';
import { checkSeed } from './prng.js';
import { generateScript } from './script.js';
import type { Script } from './script.js';

export interface SimulatorOptions {
  sink: BallSink;
  /** gap between plays, measured from the start of one play to the start of the next */
  intervalMs: number;
  /** pause, resume and reset work only when this is true (SIM_DEV_CONTROLS) */
  devControls: boolean;
  /** source of new cycle seeds; injected so tests are repeatable and known seeds can be reused */
  randomSeed: () => number;
  /** called when a timer-driven play fails; the same entry is retried on the next timer */
  onError?: (error: unknown) => void;
  /**
   * Seeds this server may play (those with commentary written in advance). When given, a cycle
   * whose seed is not playable (one chosen before the lines existed) is ended at its next play,
   * as a reset would, and the next cycle gets a playable seed. When absent, any seed plays.
   */
  isPlayable?: (seed: number) => boolean;
}

/**
 * Plays the scripted demo match into a sink, one entry per timer tick, looping forever.
 * All plays run one at a time through a promise queue, so a timer play, a manual tick
 * and a reset can never play the same entry twice.
 */
export class Simulator implements BallSource {
  private readonly opts: SimulatorOptions;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private running = false;
  private paused = false;
  private script: Script | null = null;

  constructor(opts: SimulatorOptions) {
    this.opts = opts;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.schedule();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.clearTimer();
    await this.queue;
  }

  /** Plays the next entry now and restarts the timer from this moment. While paused it stays paused. */
  tick(): Promise<PlayedEntry> {
    this.restartTimer();
    return this.enqueue(() => this.playNext());
  }

  pause(): void {
    this.requireDevControls('pause');
    this.paused = true;
    this.clearTimer();
  }

  resume(): void {
    this.requireDevControls('resume');
    if (!this.paused) return;
    this.paused = false;
    this.restartTimer();
  }

  /**
   * Starts the next cycle now. The first entry of the new cycle is played inside the same
   * queue job: until a ball of the new cycle is stored, the sink still reports the old
   * cycle, and the next play would carry on with it. seq is never rewound.
   */
  reset(): Promise<PlayedEntry> {
    this.requireDevControls('reset');
    this.restartTimer();
    return this.enqueue(async () => this.playFirst(this.nextCycle(await this.opts.sink.currentCycle())));
  }

  private async playNext(): Promise<PlayedEntry> {
    const { sink } = this.opts;
    const info = await sink.currentCycle();
    if (info === null) return this.playFirst(this.nextCycle(null));
    // a cycle left over from before the playable seeds existed: start a new one, seq goes on
    if (!this.playable(info.seed)) return this.playFirst(this.nextCycle(info));

    const script = this.scriptFor(info.seed);
    const count = await sink.countInCycle(info.cycle);
    if (count === script.entries.length) return this.playFirst(this.nextCycle(info));

    const entry = script.entries[count];
    if (entry === undefined) {
      throw new SimulatorError('SINK_AHEAD_OF_SCRIPT', `cycle ${info.cycle} has ${count} balls but its script has ${script.entries.length}`);
    }
    return this.append(info, entry);
  }

  private nextCycle(current: CycleInfo | null): CycleInfo {
    if (current === null) return { cycle: 1, seed: this.newSeed(), nextSeed: this.newSeed() };
    // the next seed was chosen a cycle ahead; replace it if it is not playable
    const seed = this.playable(current.nextSeed) ? current.nextSeed : this.newSeed();
    return { cycle: current.cycle + 1, seed, nextSeed: this.newSeed() };
  }

  private async playFirst(info: CycleInfo): Promise<PlayedEntry> {
    const entry = this.scriptFor(info.seed).entries[0];
    if (entry === undefined) throw new Error('unreachable: a script always has deliveries');
    return this.append(info, entry);
  }

  private async append(info: CycleInfo, entry: PlayedEntry['entry']): Promise<PlayedEntry> {
    const played: PlayedEntry = { ...info, entry };
    await this.opts.sink.append(played);
    return played;
  }

  /** Only the current cycle's script is kept; generateScript is pure, so rebuilding is always safe. */
  private scriptFor(seed: number): Script {
    if (this.script?.seed !== seed) this.script = generateScript(seed);
    return this.script;
  }

  private playable(seed: number): boolean {
    return this.opts.isPlayable ? this.opts.isPlayable(seed) : true;
  }

  private newSeed(): number {
    const seed = this.opts.randomSeed();
    checkSeed(seed);
    return seed;
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    // the queue continues after a failed job; the caller still sees the failure
    this.queue = run.catch(() => undefined);
    return run;
  }

  // --- timer ---

  private schedule(): void {
    this.timer = setTimeout(() => this.onTimer(), this.opts.intervalMs);
  }

  private onTimer(): void {
    this.timer = null;
    if (!this.running || this.paused) return;
    // Schedule the next play before this one runs, so the gap is measured from the start of
    // this play and database time does not stretch it.
    this.schedule();
    this.enqueue(() => this.playNext()).catch((error: unknown) => {
      (this.opts.onError ?? console.error)(error);
    });
  }

  private restartTimer(): void {
    this.clearTimer();
    if (this.running && !this.paused) this.schedule();
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private requireDevControls(action: string): void {
    if (!this.opts.devControls) {
      throw new SimulatorError('DEV_CONTROLS_DISABLED', `${action} is disabled in this deployment`);
    }
  }
}
