import { AlertTriangle, Inbox } from 'lucide-react';
import type { ReactNode } from 'react';

export function Skeleton({ rows = 5, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-12 rounded-xl bg-raised motion-safe:animate-pulse" />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <Inbox className="h-6 w-6 text-muted" aria-hidden />
      <p className="font-semibold">{title}</p>
      {children && <div className="text-base text-muted">{children}</div>}
    </div>
  );
}

export function ErrorState({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <AlertTriangle className="h-6 w-6 text-error" aria-hidden />
      <p className="font-semibold">{title}</p>
      <p className="text-base text-muted">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="min-h-11 rounded-md bg-accent px-4 font-semibold text-on-accent">
          Try again
        </button>
      )}
    </div>
  );
}
