/**
 * "N watching": the server's count of open connections to the match, read from our own match
 * endpoint every 15 s, and only while the tab is visible. No WebSocket message carries it.
 */
export const WATCH_REFRESH_MS = 15_000;

export interface WatchDeps {
  fetchCount: () => Promise<number | null>;
  isVisible: () => boolean;
  onVisibility: (fn: () => void) => () => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
  onCount: (n: number | null) => void;
}

/** Starts polling; returns a stop function. A failed read keeps the last count rather than inventing one. */
export function watchCount(deps: WatchDeps): () => void {
  let timer: unknown = null;
  let stopped = false;
  const read = () => {
    void deps.fetchCount().then((n) => { if (!stopped) deps.onCount(n); }, () => undefined);
  };
  const start = () => {
    if (timer !== null || stopped) return;
    read();
    timer = deps.setInterval(read, WATCH_REFRESH_MS);
  };
  const pause = () => {
    if (timer === null) return;
    deps.clearInterval(timer);
    timer = null;
  };
  const sync = () => (deps.isVisible() ? start() : pause());
  const off = deps.onVisibility(sync);
  sync();
  return () => { stopped = true; pause(); off(); };
}

/** "1 watching", "12 watching"; nothing when the server sent no count. */
export const watchingText = (n: number | null | undefined): string | null => (typeof n === 'number' && Number.isInteger(n) && n >= 0 ? `${n} watching` : null);
