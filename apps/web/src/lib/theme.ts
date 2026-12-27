/**
 * Light, dark or System (follows the device). The choice is kept in this browser; index.html
 * applies it before the first paint with the same key and colours, so the wrong theme never
 * flashes. Only token values change between themes (index.css), never components.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'krikbuzz-theme';
/** the browser bar takes the page colour of each theme (--bg-page) */
export const BAR_COLOUR: Record<Theme, string> = { dark: '#0E0F11', light: '#F5F6F7' };
export const DARK_QUERY = '(prefers-color-scheme: dark)';

export function readChoice(storage: Pick<Storage, 'getItem'> | null): ThemeChoice {
  try {
    const v = storage?.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system'; // storage blocked: follow the device
  }
}

/** System is kept by removing the stored choice, so a later device change is followed */
export function saveChoice(choice: ThemeChoice, storage: Pick<Storage, 'setItem' | 'removeItem'> | null): void {
  try {
    if (choice === 'system') storage?.removeItem(THEME_KEY);
    else storage?.setItem(THEME_KEY, choice);
  } catch { /* storage blocked: the choice lasts for this visit only */ }
}

export const resolveTheme = (choice: ThemeChoice, deviceDark: boolean): Theme =>
  choice === 'system' ? (deviceDark ? 'dark' : 'light') : choice;

interface Root { dataset: DOMStringMap; style: { colorScheme: string } }
interface Meta { setAttribute(name: string, value: string): void }

export function applyTheme(theme: Theme, root: Root, bar: Meta | null): void {
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  bar?.setAttribute('content', BAR_COLOUR[theme]);
}

/** On System, a change on the device (dark mode at sunset) is followed at once. Returns the stop. */
interface DeviceQuery { matches: boolean; addEventListener(type: 'change', listener: () => void): void; removeEventListener(type: 'change', listener: () => void): void }

export function followDevice(query: DeviceQuery, onTheme: (t: Theme) => void): () => void {
  const listener = () => onTheme(query.matches ? 'dark' : 'light');
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
