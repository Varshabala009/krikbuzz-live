import { describe, expect, it } from 'vitest';
import { findTarget, openTargets } from '../../src/services/predictionWindow.js';
import { firstOverWindowStart, generateScript } from '../../src/sim/index.js';
import type { Script } from '../../src/sim/index.js';

const script: Script = generateScript(4242);
const at = (index: number) => {
  const e = script.entries[index];
  if (!e) throw new Error(`no entry ${index}`);
  return { cycle: 7, scriptIndex: e.index, innings: e.innings, over: e.over };
};
const lastOf = (innings: 1 | 2) => script.entries.filter((e) => e.innings === innings).at(-1)!;
const firstOfOver = (innings: 1 | 2, over: number) => script.entries.find((e) => e.innings === innings && e.over === over)!;

describe('openTargets: which overs fans can pick', () => {
  it('none before the first ball of a fresh database', () => {
    expect(openTargets(null, script)).toEqual([]);
  });

  it('mid-innings: only the over after the one in progress', () => {
    const e = firstOfOver(1, 3);
    expect(openTargets(at(e.index + 1), script)).toEqual([{ cycle: 7, innings: 1, over: 4 }]);
  });

  it('between overs (the 6th legal ball just went): the over about to start, not the one after', () => {
    const lastOfOver3 = script.entries.filter((e) => e.innings === 1 && e.over === 3).at(-1)!;
    expect(openTargets(at(lastOfOver3.index), script)).toEqual([{ cycle: 7, innings: 1, over: 4 }]);
  });

  it('opens over 0 of innings 2 when the second-to-last over of innings 1 starts, and not before', () => {
    const start = firstOverWindowStart(script, 1);
    expect(findTarget(openTargets(at(start - 1), script), 2, 0)).toBeNull();
    expect(findTarget(openTargets(at(start), script), 2, 0)).toEqual({ cycle: 7, innings: 2, over: 0 });
  });

  it('at the end of innings 1, only over 0 of innings 2 is open', () => {
    expect(openTargets(at(lastOf(1).index), script)).toEqual([{ cycle: 7, innings: 2, over: 0 }]);
  });

  it('opens over 0 of innings 1 of the next cycle late in innings 2, and keeps it open at the match end', () => {
    const start = firstOverWindowStart(script, 2);
    expect(findTarget(openTargets(at(start), script), 1, 0)).toEqual({ cycle: 8, innings: 1, over: 0 });
    expect(openTargets(at(lastOf(2).index), script)).toEqual([{ cycle: 8, innings: 1, over: 0 }]);
  });

  it('never opens an over the script does not bowl, nor the over in progress', () => {
    for (let i = 0; i < script.entries.length; i += 7) {
      const pos = at(i);
      for (const t of openTargets(pos, script)) {
        expect(t.cycle === pos.cycle && t.innings === pos.innings && t.over === pos.over).toBe(false);
        if (t.cycle === pos.cycle) expect(script.entries.some((e) => e.innings === t.innings && e.over === t.over)).toBe(true);
      }
    }
  });
});
