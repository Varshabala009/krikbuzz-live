import { readFileSync } from 'node:fs';
import { MAX_TAPS_PER_REQUEST, REACTION_GROUPS, REACTION_LABELS, REACTIONS } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { floatHeight, LiveReactions, pressedOutside, trayRoom, watchTray } from '../src/components/LiveReactions.js';
import { parseMessage } from '../src/lib/feedClient.js';
import { countsText, FloatQueue, MAX_FLOATING, OwnLedger, parseReactions, RISE_MS, SIZE_PX, spreadOver, TapBatcher } from '../src/lib/reactions.js';
import { highlightKeyFor } from '../src/screens/MatchScreen.js';
import { ball } from './helpers.js';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const html = () => renderToStaticMarkup(<LiveReactions matchId="demo" token={null} incoming={null} highlightKey={null} />);

describe('the shared list of 48', () => {
  it('five groups with a screen-reader label for every emoji', () => {
    expect(REACTION_GROUPS.map((g) => [g.name, g.emojis.length])).toEqual([['Love', 10], ['Happy', 8], ['Shock and sad', 10], ['Cheer', 10], ['Match', 10]]);
    expect(new Set(REACTIONS).size).toBe(48);
    for (const e of REACTIONS) expect(REACTION_LABELS[e], e).toMatch(/^[a-z ]+$/);
  });
});

describe('reactions are not chat', () => {
  it('the chat panel has no emoji buttons; typed messages and preset phrases stay', () => {
    const chat = src('components/ChatPanel.tsx');
    expect(chat).not.toContain('PRESET_EMOJI');
    expect(chat).toContain('PRESET_PHRASES');
    expect(chat).toContain('placeholder="Say something about the match"');
    expect(chat).not.toMatch(/reaction/i);
  });

  it('a reactions message never becomes a ball or a chat message', () => {
    const parsed = parseMessage(JSON.stringify({ type: 'reactions', counts: { '❤️': 2 }, total: 2 }));
    expect(parsed?.kind).toBe('other');
    expect(parseReactions(parsed!.message as never)).toEqual({ '❤️': 2 });
    expect(parseReactions({ type: 'chat', counts: {} })).toBeNull();
  });
});

describe('the heart dock, on every tab', () => {
  it('one control: a pink heart with a white heart icon, and a 44 px smiley 8 px above it, both labelled', () => {
    const out = html();
    expect(out).toContain('aria-label="Send a heart. Hold to send more."');
    expect(out).toContain('aria-label="More reactions"');
    expect(out).toMatch(/class="reaction-dock fixed z-40 flex flex-col items-center gap-2"/); // gap-2 = 8 px
    expect(out.indexOf('More reactions')).toBeLessThan(out.indexOf('Send a heart')); // the smiley is above
    // 48 px on a phone, 52 px wide screens, the icon 22 px
    expect(out).toMatch(/class="heart-button flex h-12 w-12 [^"]*rounded-full bg-heart text-heart-icon lg:h-13 lg:w-13"/);
    expect(out).toMatch(/<svg[^>]*class="lucide lucide-heart size-\[22px\] fill-current"/);
    expect(out).toMatch(/class="smiley-button flex h-11 w-11 [^"]*rounded-full bg-heart\/15 text-heart-ink/);
  });

  it('no yellow outline in any state: a four, six or wicket gives the soft pink glow its hover has', () => {
    const file = src('components/LiveReactions.tsx');
    expect(file).not.toMatch(/outline-(boundary|2|offset)/);
    expect(file).not.toMatch(/\bring-/);
    const heart = css.slice(css.indexOf('.heart-button {'), css.indexOf('/* the tray grows'));
    expect(heart).toContain('box-shadow: 0 0 18px 2px color-mix(in srgb, var(--heart) 30%, transparent)');
    expect(heart).toContain('.heart-button[data-lit] { box-shadow: 0 0 24px 5px color-mix(in srgb, var(--heart) 42%, transparent); }');
    expect(heart).toContain('@media (hover: hover) { .heart-button:hover { box-shadow: 0 0 24px 5px');
    expect(heart).not.toMatch(/outline/); // the focus ring stays the global :focus-visible one
    expect(css).toContain(':focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }');
    // the only glow in the app
    const shadows = [...css.matchAll(/box-shadow:/g)].length;
    expect(shadows).toBe(css.slice(css.indexOf('.heart-button {'), css.indexOf('/* the tray grows')).match(/box-shadow:/g)!.length);
  });

  it('a tap gives a quick small press, and nothing grows or presses under reduced motion', () => {
    expect(css).toContain('@media (prefers-reduced-motion: no-preference) { .heart-button:active, .smiley-button:active { transform: scale(0.92); } }');
    expect(css).toContain('.reaction-tray { transform-origin: bottom right; animation: tray-grow 140ms ease-out;');
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toContain('animation: none !important; transition: none !important;');
  });

  it('rendered once by the match screen, fixed to the screen, outside the feed and the panels', () => {
    const screen = src('screens/MatchScreen.tsx');
    expect(screen.match(/<LiveReactions/g)).toHaveLength(1);
    expect(screen.indexOf('<LiveReactions')).toBeGreaterThan(screen.indexOf('</main>'));
    for (const f of ['components/Feed.tsx', 'components/BallRow.tsx', 'components/ChatPanel.tsx', 'components/AskPanel.tsx']) expect(src(f)).not.toContain('LiveReactions');
  });

  it('phone and tablet: 16 px above the tabs, and above the message box on Chat and Ask; wide: in the 72 px lane, 24 px up', () => {
    expect(css).toContain('.reaction-dock, .reaction-layer { --dock-bottom: calc(var(--tabbar-h) + 1rem + env(safe-area-inset-bottom)); --dock-right: 1rem; }');
    expect(css).toContain('[data-above="composer"] { --dock-bottom: calc(var(--tabbar-h) + var(--composer-h) + 1rem + env(safe-area-inset-bottom)); }');
    expect(css).toContain('--dock-bottom: 1.5rem;');
    expect(css).toContain('--lane-right: calc(max(0px, (100vw - var(--page-max)) / 2) + var(--page-pad) + var(--side-w));');
    expect(css).toContain('--dock-right: calc(var(--lane-right) + (var(--lane-w) - 52px) / 2);');
    expect(css).toContain('@media (min-width: 1024px) { .reaction-layer { right: var(--lane-right); width: var(--lane-w);');
    expect(renderToStaticMarkup(<LiveReactions matchId="demo" token={null} incoming={null} highlightKey={null} above="composer" />)).toMatch(/class="reaction-dock[^"]*" data-above="composer"/);
    // both message boxes really have that fixed height
    expect(src('components/ChatPanel.tsx')).toContain('h-[var(--composer-h)]');
    expect(src('components/AskPanel.tsx')).toContain('h-[var(--composer-h)]');
    const screen = src('screens/MatchScreen.tsx');
    expect(screen).toContain("const composerTab = !wide && (tab === 'chat' || tab === 'ask');");
    expect(screen).toContain("above={composerTab ? 'composer' : null}");
    // bottom space so the last row scrolls clear of the heart
    expect(screen).toContain("'pb-[calc(var(--tabbar-h)+8.5rem+env(safe-area-inset-bottom))]'");
  });

  it('the rising layer is fixed, ignores taps, and stops below the scoreboard', () => {
    const out = html();
    expect(out).toMatch(/aria-hidden="true" data-floats="[^"]*" class="reaction-layer pointer-events-none fixed z-30/);
    const layer = css.slice(css.indexOf('.reaction-layer {'), css.indexOf('/* The heart.'));
    expect(layer).toContain('--layer-h: min(60vh, calc(100dvh - var(--dock-bottom) - 15rem));'); // about 60%, never into the top 15rem
    expect(layer).toContain('bottom: calc(var(--dock-bottom) + 6.5rem);'); // rises from just above the smiley
    expect(floatHeight(760, 337, 616)).toBe(271);
    expect(floatHeight(800, 150, 656)).toBe(480);
    expect(floatHeight(500, 480, 400)).toBe(0);
  });
});

describe('the emoji tray', () => {
  const tapAt = (doc: EventTarget, target: object) => {
    const e = new Event('pointerdown');
    Object.defineProperty(e, 'target', { value: target });
    doc.dispatchEvent(e);
  };
  const key = (doc: EventTarget, k: string) => { const e = new Event('keydown'); Object.assign(e, { key: k }); doc.dispatchEvent(e); };
  const inside = { id: 'tray button' };
  const control = { contains: (n: unknown) => n === inside };

  it('six quick emojis and "+" for the full list, opened from the smiley (closed at first)', () => {
    expect(html()).not.toContain('role="dialog"');
    const file = src('components/LiveReactions.tsx');
    expect(file).toContain('{QUICK_REACTIONS.map((e) => (');
    expect(file).toContain("aria-label={all ? 'Fewer reactions' : 'All reactions'}");
    expect(file).toContain('{all && REACTION_GROUPS.map((g) => (');
  });

  it('closes with Escape or a tap outside, not with a tap inside or another key', () => {
    const doc = new EventTarget();
    const closed: string[] = [];
    const stop = watchTray(doc, () => control, (how) => closed.push(how));
    tapAt(doc, inside);
    key(doc, 'Enter');
    expect(closed).toEqual([]);
    tapAt(doc, { id: 'the feed' });
    key(doc, 'Escape');
    expect(closed).toEqual(['outside', 'escape']);
    stop(); // once closed, it stops listening
    tapAt(doc, { id: 'the feed' });
    key(doc, 'Escape');
    expect(closed).toEqual(['outside', 'escape']);
    expect(pressedOutside(inside as unknown as EventTarget, null)).toBe(false); // not mounted: nothing to close
  });

  it('never goes off screen or over the score', () => {
    // it grows up from the heart's bottom and stops 8 px under the scoreboard
    expect(trayRoom(700, 300)).toBe(392);
    expect(trayRoom(300, 320)).toBe(0);
    expect(src('components/LiveReactions.tsx')).toContain('style={room === null ? undefined : { maxHeight: room }}');
    // one row of 6 emojis and + (7 x 44 px + 16 px padding), never wider than the screen less 16 px a side
    expect(7 * 44 + 16).toBeLessThanOrEqual(20.75 * 16);
    expect(css).toContain('width: min(20.75rem, calc(100vw - 2rem));');
    // phone: up from above the smiley (right edges lined up); wide: out to the left of the heart
    expect(src('components/LiveReactions.tsx')).toContain('reaction-tray absolute bottom-full right-0 mb-2 overflow-y-auto rounded-md bg-raised p-2 lg:bottom-0 lg:right-full lg:mb-0 lg:mr-2');
  });
});

describe('taps and the stream', () => {
  it('each tap is taken up to the cap per batch; then sent together', async () => {
    const sent: Record<string, number>[] = [];
    const b = new TapBatcher(async (c) => { sent.push(c); return { ok: true, status: 202 }; });
    for (let i = 0; i < MAX_TAPS_PER_REQUEST; i++) expect(b.tap('❤️')).toBe(true);
    expect(b.tap('❤️')).toBe(false);
    await b.flush();
    expect(sent).toEqual([{ '❤️': MAX_TAPS_PER_REQUEST }]);
  });

  it('when refused it slows down quietly', async () => {
    let now = 0;
    const b = new TapBatcher(async () => ({ ok: false, status: 429, retryAfterMs: 2000 }), () => now);
    b.tap('❤️');
    await b.flush();
    expect(b.tap('❤️')).toBe(false);
    now = 2001;
    expect(b.tap('❤️')).toBe(true);
    expect(b.limit).toBe(MAX_TAPS_PER_REQUEST / 2);
  });

  it("other fans' taps leave out my own, and rise spread over the second, not all at once", () => {
    const l = new OwnLedger();
    l.add(new Map([['❤️', 2]]));
    const others = l.others({ '❤️': 5, '👏': 3, '🍕': 4 });
    expect([...others]).toEqual([['❤️', 3], ['👏', 3]]);
    const spread = spreadOver(others, 1000, () => 0.5);
    expect(spread).toHaveLength(6);
    const delays = spread.map((s) => s.delayMs);
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...delays)).toBeLessThan(1000);
    expect(new Set(delays).size).toBe(6); // each at its own moment
  });
});

describe('how they float', () => {
  it('28 to 44 px, 2 to 3 s, a sway; at most 20 on screen and the rest as a count', () => {
    for (const r of [0, 0.999]) {
      const q = new FloatQueue(() => r);
      q.add('❤️');
      const f = q.items[0]!;
      expect(f.size).toBeGreaterThanOrEqual(SIZE_PX.min);
      expect(f.size).toBeLessThanOrEqual(SIZE_PX.max);
      expect(f.ms).toBeGreaterThanOrEqual(RISE_MS.min);
      expect(f.ms).toBeLessThanOrEqual(RISE_MS.max);
      expect(f.sway).toBeGreaterThan(0);
    }
    expect([SIZE_PX.min, SIZE_PX.max, RISE_MS.min, RISE_MS.max]).toEqual([28, 44, 2000, 3000]);
    const q = new FloatQueue(() => 0.5);
    for (let i = 0; i < 25; i++) q.add('❤️');
    expect(q.items).toHaveLength(MAX_FLOATING);
    expect(q.overflow).toBe(5);
  });

  it('grow in, rise, fade out, sway: transform and opacity only; reduced motion shows counts only', () => {
    const rise = css.slice(css.indexOf('@keyframes reaction-rise'), css.indexOf('.reaction-rise {'));
    expect(new Set([...rise.matchAll(/([a-z-]+):/g)].map((m) => m[1]))).toEqual(new Set(['transform', 'opacity']));
    expect(rise).toMatch(/0% \{ transform: translateY\(0\) scale\(0\.3\); opacity: 0; \}/);
    expect(rise).toMatch(/100% \{[^}]*opacity: 0; \}/);
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toContain('.reaction-rise, .reaction-sway { display: none; }');
    expect(countsText(new Map([['👏', 3], ['❤️', 12]]))).toBe('❤️ 12 · 👏 3');
  });

  it('the heart is highlighted only for a four, six or wicket that just arrived live', () => {
    expect(highlightKeyFor(ball(9, { batterRuns: 6 }), 9)).toBe(9);
    expect(highlightKeyFor(ball(9, { batterRuns: 6 }), 0)).toBeNull();
    expect(highlightKeyFor(ball(9, { batterRuns: 2 }), 9)).toBeNull();
  });
});
