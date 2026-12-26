/**
 * Inside the system `over` is zero-based. The API adds OVER_BASE to every `over` it sends
 * and subtracts it from every `over` it accepts. If the organisers say overs are 1-based,
 * this one line changes and nothing else does.
 */
export const OVER_BASE = 0;

export const toApiOver = (over: number, base: number = OVER_BASE): number => over + base;
export const fromApiOver = (over: number, base: number = OVER_BASE): number => over - base;
