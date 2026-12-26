import type { LucideIcon } from 'lucide-react';
import { useRef } from 'react';
import type { KeyboardEvent } from 'react';

export interface TabDef<K extends string> {
  key: K;
  label: string;
  icon: LucideIcon;
  /** hidden from the tab bar at this width and up (the feed is always shown on desktop) */
  mobileOnly?: boolean;
}

/** A tab bar with the ARIA tabs pattern: arrow keys move between tabs, Home and End jump. */
export function Tabs<K extends string>({ tabs, active, onChange, idPrefix }: { tabs: readonly TabDef<K>[]; active: K; onChange: (key: K) => void; idPrefix: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (event: KeyboardEvent, index: number) => {
    const visible = tabs.map((t, i) => ({ t, i })).filter(({ i }) => refs.current[i]?.offsetParent !== null);
    const pos = visible.findIndex((v) => v.i === index);
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = visible[(pos + 1) % visible.length]?.i ?? null;
    if (event.key === 'ArrowLeft') next = visible[(pos - 1 + visible.length) % visible.length]?.i ?? null;
    if (event.key === 'Home') next = visible[0]?.i ?? null;
    if (event.key === 'End') next = visible.at(-1)?.i ?? null;
    if (next === null) return;
    event.preventDefault();
    const tab = tabs[next];
    if (tab) onChange(tab.key);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label="Match panels" className="flex">
      {tabs.map((tab, i) => {
        const selected = tab.key === active;
        const Icon = tab.icon;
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
            className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-medium ${tab.mobileOnly ? 'lg:hidden' : ''} ${selected ? 'text-accent' : 'text-muted hover:text-primary'}`}
          >
            <Icon className="h-5 w-5" aria-hidden />
            {tab.label}
            <span className={`h-0.5 w-8 rounded-full ${selected ? 'bg-accent' : 'bg-transparent'}`} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
