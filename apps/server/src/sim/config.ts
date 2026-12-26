import { z } from 'zod';

/** Longest allowed gap. Below 3 s so a ball still arrives at least every 3 s with a slow database. */
export const MAX_INTERVAL_MS = 2800;
export const DEFAULT_INTERVAL_MS = 2500;

const SimEnv = z.object({
  SIM_INTERVAL_MS: z.coerce.number().int().min(500).max(MAX_INTERVAL_MS).default(DEFAULT_INTERVAL_MS),
  SIM_DEV_CONTROLS: z.enum(['true', 'false']).default('false'),
});

export interface SimConfig {
  intervalMs: number;
  devControls: boolean;
}

/** Reads the simulator settings from the environment; throws a ZodError on bad values. */
export function loadSimConfig(env: Readonly<Record<string, string | undefined>>): SimConfig {
  const parsed = SimEnv.parse(env);
  return { intervalMs: parsed.SIM_INTERVAL_MS, devControls: parsed.SIM_DEV_CONTROLS === 'true' };
}
