import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { watchTray } from '../lib/dismiss.js';
import { applyTheme, DARK_QUERY, followDevice, readChoice, resolveTheme, saveChoice } from '../lib/theme.js';
import type { ThemeChoice } from '../lib/theme.js';

const OPTIONS: { key: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { key: 'light', label: 'Light', Icon: Sun },
  { key: 'dark', label: 'Dark', Icon: Moon },
  { key: 'system', label: 'System', Icon: Monitor },
];

const storage = () => { try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; } };
const deviceQuery = () => (typeof window === 'undefined' ? null : window.matchMedia?.(DARK_QUERY) ?? null);

/** The sun/moon button in the top bar: Light, Dark or System (the default). */
export function ThemeMenu() {
  const [choice, setChoice] = useState<ThemeChoice>(() => readChoice(storage()));
  const [open, setOpen] = useState(false);
  const control = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  // apply the choice; on System, keep following the device
  useEffect(() => {
    const query = deviceQuery();
    const bar = document.querySelector('meta[name="theme-color"]');
    applyTheme(resolveTheme(choice, query?.matches ?? true), document.documentElement, bar);
    if (choice !== 'system' || !query) return;
    return followDevice(query, (t) => applyTheme(t, document.documentElement, bar));
  }, [choice]);

  useEffect(() => {
    if (!open) return;
    control.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    return watchTray(document, () => control.current, (how) => { setOpen(false); if (how === 'escape') button.current?.focus(); });
  }, [open]);

  function pick(next: ThemeChoice) {
    saveChoice(next, storage());
    setChoice(next);
    setOpen(false);
    button.current?.focus();
  }

  // up and down move between the three choices, Home and End to the ends
  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    items[(to + items.length) % items.length]?.focus();
  }

  const current = OPTIONS.find((o) => o.key === choice)!;
  return (
    <div ref={control} className="relative">
      <button
        ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`}
        aria-label={`Theme: ${current.label}`} title="Theme" onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted hover:text-primary"
      >
        {/* sun in light, moon in dark; System shows the screen */}
        <current.Icon className="h-5 w-5" aria-hidden />
      </button>
      {open && (
        <div id={`${id}-menu`} role="menu" aria-label="Theme" onKeyDown={moveFocus} className="absolute right-0 top-full z-50 mt-1 w-40 rounded-md bg-raised p-1">
          {OPTIONS.map(({ key, label, Icon }) => (
            <button
              key={key} type="button" role="menuitemradio" aria-checked={choice === key} onClick={() => pick(key)}
              className="flex min-h-11 w-full items-center gap-2 rounded-sm px-2 text-left text-sm text-primary hover:bg-line"
            >
              <Icon className="h-4 w-4 text-muted" aria-hidden />
              <span className="flex-1">{label}</span>
              {choice === key && <Check className="h-4 w-4 text-primary" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
