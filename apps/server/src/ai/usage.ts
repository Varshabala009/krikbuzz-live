import type { Pool } from '../db/pool.js';
import { incrementAiUsage } from '../db/queries/aiUsage.js';
import type { AiKind, UsageCounter } from './adapter.js';

/** The hourly counter in ai_usage: atomic, so it stays right even with a second instance. */
export const dbUsageCounter = (pool: Pool): UsageCounter => (kind: AiKind) => incrementAiUsage(pool, kind);
