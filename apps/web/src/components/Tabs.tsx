import type { LucideIcon } from 'lucide-react';
import { useRef } from 'react';
import type { KeyboardEvent } from 'react';

export interface TabDef<K extends string> {
  key: K;
  label: string;
  icon: LucideIcon;
}

/**
 * A tab bar with the ARIA tabs pattern: arrow keys move between tabs, Home and End jump. The
 * selected tab is green (text and a bar); the others are muted. Every tab is at least 48 px tall.
 * `bar` is the phone's bottom bar: the indicator sits on top, next to the content above it.
 */
export function Tabs<K extends string>({ tabs, active, onChange, idPrefix, label, bar = false }: { tabs: readonly TabDef<K>[]; active: K; onChange: (key: K) => void; idPrefix: string; label: string; bar?: boolean }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (event: KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = tabs.length - 1;
    if (next === null) return;
    event.preventDefault();
    const tab = tabs[next];
    if (tab) onChange(tab.key);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="flex">
      {tabs.map((tab, i) => {
        const selected = tab.key === active;
        const Icon = tab.icon;
        const indicator = <span className={`h-0.5 w-8 rounded-full ${selected ? 'bg-accent' : 'bg-transparent'}`} aria-hidden />;
        return (
          <button
            key={tab.key}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.key}`}
            aria-selected={selected}
            aria-controls={`panel-${tab.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => onKey(e, i)}
            className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium ${selected ? 'text-accent' : 'text-muted hover:text-primary'}`}
          >
            {bar && indicator}
            <Icon className="h-5 w-5" aria-hidden />
            {tab.label}
            {!bar && indicator}
          </button>
        );
      })}
    </div>
  );
}
