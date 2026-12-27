import { useEffect, useState } from 'react';

/** The desktop layout's breakpoint (Tailwind's lg). */
export const WIDE_QUERY = '(min-width: 1024px)';

/**
 * True on a wide screen. One layout is mounted at a time, so a panel (chat, Ask) never runs twice.
 * Without a window (tests, server render) it is false: the phone layout.
 */
export function useWide(query = WIDE_QUERY): boolean {
  const read = () => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true;
  const [wide, setWide] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const m = window.matchMedia(query);
    const sync = () => setWide(m.matches);
    sync();
    m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, [query]);
  return wide;
}
