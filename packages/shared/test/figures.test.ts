import { describe, expect, it } from 'vitest';
import { ballFacts, batterFigures, bowlerFigures } from '../src/engine/index.js';
import type { Delivery, FigureBall } from '../src/engine/index.js';
import { bat, bye, noball, out, wide } from './helpers.js';

const by = (bowler: string, d: Delivery): Delivery => ({ ...d, bowler });

// A short passage with every case the figures care about.
const balls: FigureBall[] = [
  { striker: 'A', nonStriker: 'B', delivery: by('X', bat(4)) },                       // A 4 off 1
  { striker: 'A', nonStriker: 'B', delivery: by('X', wide(0)) },                      // wide: not a ball faced
  { striker: 'A', nonStriker: 'B', delivery: by('X', noball(1, 'bat')) },             // no-ball: a ball faced, 1 to A
  { striker: 'B', nonStriker: 'A', delivery: by('X', bye(2)) },                       // bye: ball faced, no runs to B or X
  { striker: 'B', nonStriker: 'A', delivery: by('Y', bat(0, out('caught', 'B', 'C'))) },  // Y takes the wicket
  { striker: 'C', nonStriker: 'A', delivery: by('Y', bat(1, out('runout', 'A', 'D'))) },  // run-out: no bowler wicket
];

describe('batterFigures', () => {
  it('counts bat runs and balls faced (wides excluded), and dismissals', () => {
    expect(batterFigures(balls)).toEqual([
      { player: 'A', runs: 5, balls: 2, out: true },
      { player: 'B', runs: 0, balls: 2, out: true },
      { player: 'C', runs: 1, balls: 1, out: false },
    ]);
  });

  it('is empty for no balls', () => {
    expect(batterFigures([])).toEqual([]);
  });
});

describe('bowlerFigures', () => {
  it('counts legal balls, runs charged (no byes) and wickets (no run-outs)', () => {
    expect(bowlerFigures(balls)).toEqual([
      { player: 'X', legalBalls: 2, runs: 7, wickets: 0 },
      { player: 'Y', legalBalls: 2, runs: 1, wickets: 1 },
    ]);
  });
});

describe('ballFacts', () => {
  it('defines legal, total and bowler runs for each delivery type', () => {
    expect(ballFacts(bat(4))).toEqual({
      legal: true, batterRuns: 4, totalRuns: 4, bowlerRuns: 4,
      extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    });
    expect(ballFacts(wide(4))).toEqual({
      legal: false, batterRuns: 0, totalRuns: 5, bowlerRuns: 5,
      extras: { wides: 5, noBalls: 0, byes: 0, legByes: 0 },
    });
    expect(ballFacts(noball(2, 'legbye'))).toEqual({
      legal: false, batterRuns: 0, totalRuns: 3, bowlerRuns: 1,
      extras: { wides: 0, noBalls: 1, byes: 0, legByes: 2 },
    });
  });
});
