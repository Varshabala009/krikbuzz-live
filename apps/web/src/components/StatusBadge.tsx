import { CircleDot, Clock, Loader, RefreshCw, WifiOff } from 'lucide-react';
import type { Connection } from '../lib/feedClient.js';

interface Props {
  connection: Connection;
  /** scoreboard overs of the score on screen, for "Score as of 14.2" */
  overs: string | null;
  confirmedAt: number | null;
  offline: boolean;
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Status in words and an icon, never by colour alone. */
export function StatusBadge({ connection, overs, confirmedAt, offline }: Props) {
  const base = 'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[13px] font-medium';
  switch (connection) {
    case 'live':
      return (
        <span className={`${base} border-accent/40 text-accent`}>
          <CircleDot className="h-4 w-4" aria-hidden /> Live
        </span>
      );
    case 'connecting':
      return (
        <span className={`${base} border-info/40 text-info`}>
          <Loader className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Connecting
        </span>
      );
    case 'catching_up':
      return (
        <span className={`${base} border-info/40 text-info`}>
          <RefreshCw className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Catching up
        </span>
      );
    case 'reconnecting':
      return (
        <span className={`${base} border-warning/40 text-warning`}>
          <Loader className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Reconnecting
          {confirmedAt !== null && <span className="font-normal text-muted">· last update {time(confirmedAt)}</span>}
        </span>
      );
    case 'stale':
      return (
        <span className={`${base} border-warning/40 text-warning`}>
          {offline ? <WifiOff className="h-4 w-4" aria-hidden /> : <Clock className="h-4 w-4" aria-hidden />}
          {offline ? 'Offline' : 'Stale'}
          {overs !== null && <span className="font-normal">· score as of {overs}</span>}
        </span>
      );
  }
}
