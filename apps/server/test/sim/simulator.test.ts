import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateScript, Simulator, SimulatorError } from '../../src/sim/index.js';
import type { SimulatorOptions } from '../../src/sim/index.js';
import { MemorySink } from './memorySink.js';

const INTERVAL = 2500;

/** Seeds handed out in order: 11, 22, 33, ... so every test is repeatable. */
function seedSequence(): () => number {
  let n = 0;
  return () => (n += 1) * 11;
}

function makeSim(sink: MemorySink, overrides: Partial<SimulatorOptions> = {}): Simulator {
  return new Simulator({ sink, intervalMs: INTERVAL, devControls: false, randomSeed: seedSequence(), ...overrides });
}

/** seq must rise by exactly 1 and, within each cycle, index must be 0, 1, 2, ... */
function expectNoRepeatNoSkip(sink: MemorySink): void {
  const next = new Map<number, number>();
  sink.balls.forEach((b, i) => {
    expect(b.seq).toBe(i + 1);
    expect(b.entry.index).toBe(next.get(b.cycle) ?? 0);
    next.set(b.cycle, b.entry.index + 1);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0); // so append times read as 2500, 5000, ...
});
afterEach(() => vi.useRealTimers());

describe('Simulator timing', () => {
  it('plays one entry every interval, starting with cycle 1 index 0', async () => {
    const sink = new MemorySink();
    const sim = makeSim(sink);
    await sim.start();
    await vi.advanceTimersByTimeAsync(3 * INTERVAL);
    await sim.stop();

    expect(sink.balls.map((b) => b.appendedAt)).toEqual([2500, 5000, 7500]);
    expect(sink.balls[0]).toMatchObject({ cycle: 1, seed: 11, nextSeed: 22 });
    expect(sink.balls.map((b) => b.entry)).toEqual(generateScript(11).entries.slice(0, 3));
  });

  it('measures the gap from the start of the previous play: a 300 ms sink does not stretch it', async () => {
    const sink = new MemorySink();
    sink.delayMs = 300;
    const sim = makeSim(sink);
    await sim.start();
    await vi.advanceTimersByTimeAsync(4 * INTERVAL + 300);
    await sim.stop();

    expect(sink.balls.map((b) => b.appendedAt)).toEqual([2500, 5000, 7500, 10000]);
  });

  it('tick() plays now and restarts the timer from that moment', async () => {
    const sink = new MemorySink();
    const sim = makeSim(sink);
    await sim.start();
    await vi.advanceTimersByTimeAsync(6000); // plays at 2500 and 5000
    await sim.tick(); // at 6000
    await vi.advanceTimersByTimeAsync(2499); // 8499: nothing (the old timer would have fired at 7500)
    expect(sink.balls.map((b) => b.appendedAt)).toEqual([2500, 5000, 6000]);
    await vi.advanceTimersByTimeAsync(1); // 8500
    await sim.stop();

    expect(sink.balls.map((b) => b.appendedAt)).toEqual([2500, 5000, 6000, 8500]);
    expectNoRepeatNoSkip(sink);
  });

  it('a tick during a slow timer play waits its turn: no entry is played twice', async () => {
    const sink = new MemorySink();
    sink.delayMs = 300;
    const sim = makeSim(sink);
    await sim.start();
    await vi.advanceTimersByTimeAsync(INTERVAL); // timer play has started, append in progress
    const ticked = sim.tick();
    const tickedAgain = sim.tick();
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all([ticked, tickedAgain]);
    await sim.stop();

    expect(sink.balls.map((b) => b.entry.index)).toEqual([0, 1, 2]);
    expectNoRepeatNoSkip(sink);
  });

  it('stop() clears the timer and waits for the play in progress', async () => {
    const sink = new MemorySink();
    sink.delayMs = 300;
    const sim = makeSim(sink);
    await sim.start();
    await vi.advanceTimersByTimeAsync(INTERVAL); // play in progress
    let stopped = false;
    const stopping = sim.stop().then(() => { stopped = true; });
    await vi.advanceTimersByTimeAsync(299);
    expect(stopped).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await stopping;
    expect(stopped).toBe(true);
    expect(sink.balls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10 * INTERVAL);
    expect(sink.balls).toHaveLength(1);
  });

  it('a failed append is reported and the same entry is retried on the next timer', async () => {
    const sink = new MemorySink();
    sink.failNext = true;
    const onError = vi.fn();
    const sim = makeSim(sink, { onError });
    await sim.start();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(sink.balls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    await sim.stop();

    expect(sink.balls.map((b) => b.entry.index)).toEqual([0]);
  });
});

describe('Simulator restart', () => {
  it('a new simulator on the same sink continues with the next entry: no repeat, no skip', async () => {
    const sink = new MemorySink();
    const first = makeSim(sink);
    await first.start();
    await vi.advanceTimersByTimeAsync(37 * INTERVAL);
    await first.stop();
    expect(sink.balls).toHaveLength(37);

    const second = makeSim(sink, { randomSeed: () => { throw new Error('a restart must not draw a new seed'); } });
    await second.start();
    await vi.advanceTimersByTimeAsync(3 * INTERVAL);
    await second.stop();

    const script = generateScript(11);
    expect(sink.balls).toHaveLength(40);
    expect(sink.balls.map((b) => b.entry)).toEqual(script.entries.slice(0, 40));
    expectNoRepeatNoSkip(sink);
  });

  it('moves to the next cycle with the stored next seed, also after a crash between cycles', async () => {
    const sink = new MemorySink();
    const sim = makeSim(sink);
    const length = generateScript(11).entries.length;
    for (let i = 0; i < length; i++) await sim.tick();
    expect(sink.balls.at(-1)?.entry.index).toBe(length - 1);

    // a new process finds cycle 1 complete and nothing of cycle 2 yet
    const afterCrash = makeSim(sink, { randomSeed: () => 99 });
    const played = await afterCrash.tick();

    expect(played).toMatchObject({ cycle: 2, seed: 22, nextSeed: 99 });
    expect(played.entry).toEqual(generateScript(22).entries[0]);
    expect(sink.balls.at(-1)?.seq).toBe(length + 1);
    expectNoRepeatNoSkip(sink);
  });
});

describe('Simulator dev controls', () => {
  it('are refused when SIM_DEV_CONTROLS is off, and play continues', async () => {
    const sink = new MemorySink();
    const sim = makeSim(sink);
    await sim.start();
    for (const control of [() => sim.pause(), () => sim.resume(), () => sim.reset()]) {
      expect(control).toThrow(SimulatorError);
      try {
        control();
      } catch (e) {
        expect((e as SimulatorError).code).toBe('DEV_CONTROLS_DISABLED');
      }
    }
    await vi.advanceTimersByTimeAsync(INTERVAL);
    await sim.stop();
    expect(sink.balls).toHaveLength(1);
  });

  it('pause stops timer plays; tick while paused plays one ball and stays paused; resume restarts', async () => {
    const sink = new MemorySink();
    const sim = makeSim(sink, { devControls: true });
    await sim.start();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    sim.pause();
    await vi.advanceTimersByTimeAsync(10 * INTERVAL);
    expect(sink.balls).toHaveLength(1);

    await sim.tick();
    await vi.advanceTimersByTimeAsync(10 * INTERVAL);
    expect(sink.balls).toHaveLength(2);

    sim.resume();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    await sim.stop();
    expect(sink.balls).toHaveLength(3);
    expectNoRepeatNoSkip(sink);
  });

  it('reset plays index 0 of the next cycle at once; the next play continues that cycle; seq never rewinds', async () => {
    const sink = new MemorySink();
    const sim = makeSim(sink, { devControls: true });
    for (let i = 0; i < 5; i++) await sim.tick(); // cycle 1, indices 0..4

    const reset = await sim.reset();
    expect(reset).toMatchObject({ cycle: 2, seed: 22, nextSeed: 33 });
    expect(reset.entry.index).toBe(0);

    const after = await sim.tick();
    expect(after).toMatchObject({ cycle: 2, seed: 22 });
    expect(after.entry.index).toBe(1);
    expect(sink.balls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expectNoRepeatNoSkip(sink);
  });
});
