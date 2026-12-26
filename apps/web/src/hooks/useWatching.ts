import type { SnapshotDto } from '@krikbuzz/shared';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { watchCount } from '../lib/watching.js';

/** The server's open-connection count for the match, refreshed every 15 s while the tab is visible. */
export function useWatching(matchId: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => watchCount({
    fetchCount: async () => (await api<SnapshotDto>(`/api/matches/${encodeURIComponent(matchId)}`)).watching ?? null,
    isVisible: () => document.visibilityState === 'visible',
    onVisibility: (fn) => { document.addEventListener('visibilitychange', fn); return () => document.removeEventListener('visibilitychange', fn); },
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (id) => window.clearInterval(id as number),
    onCount: setCount,
  }), [matchId]);
  return count;
}
