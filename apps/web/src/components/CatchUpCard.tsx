import { CheckCircle2, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FeedView } from '../lib/feedClient.js';

const SHOW_MS = 8000;

/** "Caught up: 14 balls recovered, none missing", using the client's checked count. */
export function catchUpText(c: NonNullable<FeedView['caughtUp']>): string {
  const balls = (n: number) => `${n} ball${n === 1 ? '' : 's'}`;
  if (c.recovered === 0 && c.missing === 0) return 'Back live: no balls were bowled while you were away.';
  const missing = c.missing === 0 ? 'none missing' : `${balls(c.missing)} could not be recovered (removed by the server's cleanup)`;
  return `Caught up: ${balls(c.recovered)} recovered, ${missing}.`;
}

/** Shown under the scoreboard after a reconnect; dismissible, and gone by itself after 8 s. */
export function CatchUpCard({ caughtUp }: { caughtUp: FeedView['caughtUp'] }) {
  const [hiddenAt, setHiddenAt] = useState<number | null>(null);
  useEffect(() => {
    if (!caughtUp) return;
    const t = window.setTimeout(() => setHiddenAt(caughtUp.at), SHOW_MS);
    return () => window.clearTimeout(t);
  }, [caughtUp]);
  if (!caughtUp || hiddenAt === caughtUp.at) return null;
  const Icon = caughtUp.missing > 0 ? TriangleAlert : CheckCircle2;
  return (
    <div role="status" className="flex items-center gap-2 border-b border-line bg-raised px-4 text-[15px]">
      <Icon className={`h-4 w-4 shrink-0 ${caughtUp.missing > 0 ? 'text-warning' : 'text-success'}`} aria-hidden />
      <p className="min-w-0 flex-1 py-2">{catchUpText(caughtUp)}</p>
      <button type="button" onClick={() => setHiddenAt(caughtUp.at)} aria-label="Dismiss" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted hover:text-primary">
        <X className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
}
