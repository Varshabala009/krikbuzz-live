import { ballFacts } from './ballFacts.js';
import type { Delivery, PlayerId } from './types.js';

// Batter and bowler figures, computed from stored balls. Kept out of nextState on purpose:
// the Ask query functions and the UI both call these, so each figure is defined once.

/** The parts of a stored ball the figures need. */
export interface FigureBall {
  striker: PlayerId;
  nonStriker: PlayerId;
  delivery: Delivery;
}

export interface BatterFigures {
  player: PlayerId;
  runs: number;
  /** balls faced: every delivery except a wide */
  balls: number;
  out: boolean;
}

export interface BowlerFigures {
  player: PlayerId;
  legalBalls: number;
  /** runs charged to the bowler: no byes or leg-byes */
  runs: number;
  /** wickets credited to the bowler: every dismissal except run-out */
  wickets: number;
}

/** One entry per batter, in the order they first appear at the crease. */
export function batterFigures(balls: readonly FigureBall[]): BatterFigures[] {
  const byPlayer = new Map<PlayerId, BatterFigures>();
  const get = (player: PlayerId): BatterFigures => {
    let figures = byPlayer.get(player);
    if (!figures) {
      figures = { player, runs: 0, balls: 0, out: false };
      byPlayer.set(player, figures);
    }
    return figures;
  };

  for (const { striker, nonStriker, delivery } of balls) {
    const facing = get(striker);
    get(nonStriker);
    facing.runs += ballFacts(delivery).batterRuns;
    if (delivery.kind !== 'wide') facing.balls += 1;
    if (delivery.wicket) get(delivery.wicket.playerOut).out = true;
  }
  return [...byPlayer.values()];
}

/** One entry per bowler, in the order they first bowl. */
export function bowlerFigures(balls: readonly FigureBall[]): BowlerFigures[] {
  const byPlayer = new Map<PlayerId, BowlerFigures>();

  for (const { delivery } of balls) {
    const facts = ballFacts(delivery);
    const figures = byPlayer.get(delivery.bowler) ?? { player: delivery.bowler, legalBalls: 0, runs: 0, wickets: 0 };
    figures.legalBalls += facts.legal ? 1 : 0;
    figures.runs += facts.bowlerRuns;
    figures.wickets += delivery.wicket && delivery.wicket.kind !== 'runout' ? 1 : 0;
    byPlayer.set(delivery.bowler, figures);
  }
  return [...byPlayer.values()];
}
