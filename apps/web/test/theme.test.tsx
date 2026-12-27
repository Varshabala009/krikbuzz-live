import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ThemeMenu } from '../src/components/ThemeMenu.js';
import { applyTheme, BAR_COLOUR, followDevice, readChoice, resolveTheme, saveChoice, THEME_KEY } from '../src/lib/theme.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

/** this browser's storage */
function store(start: Record<string, string> = {}) {
  const m = new Map(Object.entries(start));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
/** the device's dark-mode setting, which can change while the page is open */
function device(dark: boolean) {
  const listeners = new Set<() => void>();
  return {
    matches: dark,
    addEventListener: (_: string, l: () => void) => void listeners.add(l),
    removeEventListener: (_: string, l: () => void) => void listeners.delete(l),
    set(next: boolean) { this.matches = next; listeners.forEach((l) => l()); },
    listeners,
  };
}
const root = () => ({ dataset: {} as DOMStringMap, style: { colorScheme: '' } });
const bar = () => { const a: Record<string, string> = {}; return { setAttribute: (k: string, v: string) => { a[k] = v; }, a }; };

describe('saving the theme', () => {
  it('System is the default, with nothing saved', () => {
    expect(readChoice(store())).toBe('system');
    expect(readChoice(null)).toBe('system');
  });

  it('Light and Dark are kept in this browser and read back', () => {
    const s = store();
    saveChoice('light', s);
    expect(s.m.get(THEME_KEY)).toBe('light');
    expect(readChoice(s)).toBe('light');
    saveChoice('dark', s);
    expect(readChoice(s)).toBe('dark');
  });

  it('choosing System again forgets the choice, so the device is followed from then on', () => {
    const s = store({ [THEME_KEY]: 'dark' });
    saveChoice('system', s);
    expect(s.m.has(THEME_KEY)).toBe(false);
    expect(readChoice(s)).toBe('system');
  });

  it('an unknown or unreadable value, or blocked storage, falls back to System without breaking', () => {
    expect(readChoice(store({ [THEME_KEY]: 'sepia' }))).toBe('system');
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(readChoice(blocked)).toBe('system');
    expect(() => saveChoice('light', blocked)).not.toThrow();
  });
});

describe('System follows the device', () => {
  it('resolves to the device setting; Light and Dark ignore it', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('a change on the device is applied at once, and no longer once the watch stops', () => {
    const d = device(true);
    const r = root(); const b = bar();
    const seen: string[] = [];
    const stop = followDevice(d, (t) => { seen.push(t); applyTheme(t, r, b); });
    d.set(false);
    expect(seen).toEqual(['light']);
    expect(r.dataset.theme).toBe('light');
    expect(b.a.content).toBe('#F5F6F7');
    d.set(true);
    expect(r.dataset.theme).toBe('dark');
    stop();
    expect(d.listeners.size).toBe(0);
    d.set(false);
    expect(seen).toEqual(['light', 'dark']);
  });

  it('applying a theme sets the token switch, color-scheme and the browser bar colour', () => {
    const r = root(); const b = bar();
    applyTheme('light', r, b);
    expect(r).toEqual({ dataset: { theme: 'light' }, style: { colorScheme: 'light' } });
    expect(b.a.content).toBe(BAR_COLOUR.light);
    applyTheme('dark', r, null); // no bar meta: still fine
    expect(r.style.colorScheme).toBe('dark');
    // the bar colours are the two page colours
    expect(css).toContain(`--bg-page: ${BAR_COLOUR.dark};`);
    expect(css).toContain(`--bg-page: ${BAR_COLOUR.light};`);
  });
});

describe('before the first paint', () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? '';
  /** runs index.html's inline script against a fake page, as the browser would before painting */
  function run(saved: string | null, deviceLight: boolean | null) {
    const r = root(); const b = bar();
    const window = deviceLight === null ? {} : { matchMedia: (q: string) => ({ matches: q === '(prefers-color-scheme: light)' && deviceLight }) };
    const localStorage = { getItem: (k: string) => (k === THEME_KEY ? saved : null) };
    const document = { documentElement: r, querySelector: (q: string) => (q === 'meta[name="theme-color"]' ? b : null) };
    new Function('window', 'localStorage', 'document', script)(window, localStorage, document);
    return { theme: r.dataset.theme, scheme: r.style.colorScheme, bar: b.a.content };
  }

  it('runs in <head>, before the app script and before <body>', () => {
    expect(script).not.toBe('');
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('</head>'));
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('src="/src/main.tsx"'));
    expect(html.indexOf('<meta name="theme-color"')).toBeLessThan(html.indexOf('<script>'));
    expect(html).toContain('<meta name="color-scheme" content="dark light" />');
    expect(script).toContain(`'${THEME_KEY}'`);
  });

  it('gives the same theme as the app for every choice and device', () => {
    for (const saved of [null, 'light', 'dark'] as const) {
      for (const light of [true, false]) {
        const want = resolveTheme(saved ?? 'system', !light);
        expect(run(saved, light), `${saved} on a ${light ? 'light' : 'dark'} device`).toEqual({ theme: want, scheme: want, bar: BAR_COLOUR[want] });
      }
    }
    expect(run(null, null).theme).toBe('dark'); // no matchMedia: the dark default
  });

  it('storage that throws still gives a theme', () => {
    const r = root();
    const throwing = { getItem: () => { throw new Error('blocked'); } };
    new Function('window', 'localStorage', 'document', script)({}, throwing, { documentElement: r, querySelector: () => bar() });
    expect(r.dataset.theme).toBe('dark');
  });
});

describe('the sun/moon button', () => {
  it('in the top bar, labelled with the current choice, opening a menu of Light, Dark and System', () => {
    const out = renderToStaticMarkup(<ThemeMenu />);
    expect(out).toContain('aria-label="Theme: System"');
    expect(out).toContain('aria-haspopup="menu"');
    expect(out).toMatch(/class="flex min-h-11 min-w-11 /);
    const menu = readFileSync(new URL('../src/components/ThemeMenu.tsx', import.meta.url), 'utf8');
    expect(menu).toMatch(/key: 'light', label: 'Light'[\s\S]*key: 'dark', label: 'Dark'[\s\S]*key: 'system', label: 'System'/);
    expect(menu).toContain('role="menuitemradio" aria-checked={choice === key}');
    expect(menu).toContain('watchTray(document'); // closes with Escape or a tap outside
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
    expect(app).toContain('<ThemeMenu />');
  });
});
