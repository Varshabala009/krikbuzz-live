import { readFileSync } from 'node:fs';
import { MAX_TAPS_PER_REQUEST, REACTION_GROUPS, REACTION_LABELS, REACTIONS } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { floatHeight, LiveReactions } from '../src/components/LiveReactions.js';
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
  it('a round heart at the bottom right, a small "more" button above it, both labelled, never over the chat box, Send or tabs', () => {
    const out = html();
    expect(out).toContain('aria-label="Send a heart. Hold to send more."');
    expect(out).toContain('aria-label="More reactions"');
    expect(out).toMatch(/class="reaction-dock fixed z-40 flex flex-col/);
    // phone: above the bottom tabs; on Chat above the fixed-height chat box as well; wide: left of the side panel
    expect(css).toContain('.reaction-dock, .reaction-layer, .reaction-picker { --dock-bottom: calc(var(--tabbar-h) + 0.75rem + env(safe-area-inset-bottom)); }');
    expect(css).toContain('--dock-bottom: calc(var(--tabbar-h) + var(--composer-h) + 0.75rem + env(safe-area-inset-bottom)); }');
    expect(css).toContain('--dock-right: calc(max(0px, (100vw - var(--page-max)) / 2) + var(--page-pad) + var(--side-w) + 1rem + 0.75rem);');
    expect(css).toContain('.reaction-dock { bottom: var(--dock-bottom); right: var(--dock-right, 0.75rem); }');
    expect(renderToStaticMarkup(<LiveReactions matchId="demo" token={null} incoming={null} highlightKey={null} above="chat" />)).toMatch(/class="reaction-dock[^"]*" data-above="chat"/);
    // the chat box really has that fixed height, and the tabs are the bar the offset is measured from
    expect(src('components/ChatPanel.tsx')).toContain('h-[var(--composer-h)]');
    expect(src('screens/MatchScreen.tsx')).toContain("above={!wide && tab === 'chat' ? 'chat' : null}");
    expect(out.indexOf('More reactions')).toBeLessThan(out.indexOf('Send a heart')); // the small one is above
    expect(out).toMatch(/h-14 w-14[^"]*rounded-full/);
    // rendered once by the match screen, outside the tab panels
    const screen = src('screens/MatchScreen.tsx');
    expect(screen.indexOf('<LiveReactions')).toBeGreaterThan(screen.indexOf('</main>'));
  });

  it('the rising layer is fixed, ignores taps, and stops below the scoreboard', () => {
    const out = html();
    expect(out).toMatch(/aria-hidden="true" data-floats="[^"]*" class="reaction-layer pointer-events-none fixed z-30/);
    const layer = css.slice(css.indexOf('.reaction-layer {'), css.indexOf('@keyframes reaction-rise'));
    expect(layer).toContain('--layer-h: min(60vh, calc(100dvh - var(--dock-bottom) - 15rem));'); // about 60%, never into the top 15rem
    expect(layer).toContain('bottom: calc(var(--dock-bottom) + 3rem);'); // rises from just above the dock
    // measured: at 360 x 760 the header ends at 337 px and the layer at 616 px, so it may rise 271 px, not into the score
    expect(floatHeight(760, 337, 616)).toBe(271);
    expect(floatHeight(800, 150, 656)).toBe(480); // 1280 wide: 60% of 800
    expect(floatHeight(500, 480, 400)).toBe(0); // no room: nothing rises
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
