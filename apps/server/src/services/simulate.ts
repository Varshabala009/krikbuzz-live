import type { Pool } from '../db/pool.js';
import { findMatch } from '../db/queries/matches.js';
import { SimulatorError } from '../sim/errors.js';
import type { Simulator } from '../sim/simulator.js';

export const SIMULATE_ACTIONS = ['tick', 'pause', 'resume', 'reset'] as const;
export type SimulateAction = (typeof SIMULATE_ACTIONS)[number];

export type SimulateOutcome = 'OK' | 'MATCH_NOT_FOUND' | 'SIMULATOR_OFF' | 'DEV_CONTROLS_DISABLED';

/** The simulator that drives a match, or null (no such simulator, or SIM_ENABLED=false). */
export type SimulatorFor = (matchId: string) => Simulator | null;

/**
 * Runs one admin action on a match's simulator. pause, resume and reset throw
 * DEV_CONTROLS_DISABLED unless SIM_DEV_CONTROLS=true; that becomes a 409, so the deployed
 * demo can never be stopped.
 */
export async function simulate(
  deps: { pool: Pool; simulatorFor: SimulatorFor },
  matchId: string,
  action: SimulateAction,
): Promise<SimulateOutcome> {
  if (!(await findMatch(deps.pool, matchId))) return 'MATCH_NOT_FOUND';
  const simulator = deps.simulatorFor(matchId);
  if (!simulator) return 'SIMULATOR_OFF';
  try {
    if (action === 'tick') await simulator.tick();
    else if (action === 'pause') simulator.pause();
    else if (action === 'resume') simulator.resume();
    else await simulator.reset();
    return 'OK';
  } catch (error) {
    if (error instanceof SimulatorError && error.code === 'DEV_CONTROLS_DISABLED') return 'DEV_CONTROLS_DISABLED';
    throw error;
  }
}
