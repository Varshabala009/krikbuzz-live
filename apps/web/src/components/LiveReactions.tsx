import { REACTION_GROUPS, REACTION_LABELS } from '@krikbuzz/shared';
import type { Reaction } from '@krikbuzz/shared';
import { Heart, SmilePlus, X } from 'lucide-react';
import { useEffect, useId, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { api, ApiError } from '../lib/api.js';
import { countsText, FloatQueue, FLUSH_MS, OwnLedger, spreadOver, TapBatcher } from '../lib/reactions.js';

const HOLD_REPEAT_MS = 140;

/** px the floats may rise: about 60% of the screen, but stopping 8 px under the scoreboard */
export function floatHeight(viewportH: number, headerBottom: number, layerBottom: number): number {
  return Math.max(0, Math.min(Math.round(viewportH * 0.6), Math.round(layerBottom - headerBottom - 8)));
}
const HIGHLIGHT_MS = 3000;
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

interface Props {
  matchId: string;
  token: string | null;
  /** the latest totals from the extras socket (everyone's taps, own included), with an id per message */
  incoming: { id: number; counts: Record<string, unknown> } | null;
  /** changes when a four, six or wicket arrives live: the heart is highlighted for 3 s */
  highlightKey: number | null;
  /** phone, Chat tab: the dock sits above the chat box as well as the tabs */
  above?: 'chat' | null;
}

/**
 * Instagram Live style reactions, not part of chat: one round heart at the bottom right of the
 * match screen on every tab (a tap sends ❤️ at once; holding makes a stream), a small button
 * above it for the other emojis, and a fixed layer where taps rise up the right edge. The layer
 * ignores taps and stops well below the score.
 */
export function LiveReactions({ matchId, token, incoming, highlightKey, above = null }: Props) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(false);
  const [still, setStill] = useState<Map<Reaction, number> | null>(null);
  const reduce = useRef(reducedMotion());
  const floats = useRef(new FloatQueue());
  const ledger = useRef(new OwnLedger());
  const moreButton = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const holdTimer = useRef<number | null>(null);
  const pendingTimers = useRef(new Set<number>());
  const id = useId();
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const batcher = useRef<TapBatcher | null>(null);
  batcher.current ??= new TapBatcher(async (counts) => {
    try {
      await api(`/api/matches/${encodeURIComponent(matchId)}/reactions`, { method: 'POST', body: { reactions: counts }, token: tokenRef.current });
      return { ok: true, status: 202 };
    } catch (e) {
      return e instanceof ApiError ? { ok: false, status: e.status, ...(e.retryAfter ? { retryAfterMs: e.retryAfter * 1000 } : {}) } : { ok: false, status: 0 };
    }
  }, () => Date.now(), (counts) => ledger.current.add(counts));

  useEffect(() => {
    const t = window.setInterval(() => void batcher.current?.flush(), FLUSH_MS);
    const timers = pendingTimers.current;
    return () => {
      window.clearInterval(t);
      void batcher.current?.flush();
      for (const p of timers) window.clearTimeout(p);
      if (holdTimer.current !== null) window.clearInterval(holdTimer.current);
    };
  }, []);

  const float = (emoji: Reaction) => { floats.current.add(emoji); rerender(); };

  // other fans' taps, without the fan's own, spread over the second
  useEffect(() => {
    if (!incoming) return;
    const others = ledger.current.others(incoming.counts);
    if (others.size === 0) return;
    if (reduce.current) { setStill(others); return; }
    for (const { emoji, delayMs } of spreadOver(others, FLUSH_MS)) {
      const t = window.setTimeout(() => { pendingTimers.current.delete(t); float(emoji); }, delayMs);
      pendingTimers.current.add(t);
    }
  }, [incoming]);

  useEffect(() => {
    if (highlightKey === null) return;
    setLit(true);
    const t = window.setTimeout(() => setLit(false), HIGHLIGHT_MS);
    return () => window.clearTimeout(t);
  }, [highlightKey]);

  useEffect(() => { if (open) picker.current?.querySelector('button')?.focus(); }, [open]);

  // the layer may rise to about 60% of the screen, but never into the sticky scoreboard: its
  // height is measured against the header's real bottom (it changes with width and the tabs)
  const layer = useRef<HTMLDivElement>(null);
  const [layerH, setLayerH] = useState<number | null>(null);
  useEffect(() => {
    const measure = () => {
      const el = layer.current;
      const header = document.querySelector('header');
      if (!el || !header) return;
      setLayerH(floatHeight(window.innerHeight, header.getBoundingClientRect().bottom, el.getBoundingClientRect().bottom));
    };
    measure();
    window.addEventListener('resize', measure);
    const t = window.setInterval(measure, 2000); // the header grows and shrinks (catch-up card)
    return () => { window.removeEventListener('resize', measure); window.clearInterval(t); };
  }, []);

  function tap(emoji: Reaction): void {
    if (!batcher.current?.tap(emoji)) return; // over the limit: quietly not taken
    if (reduce.current) setStill((prev) => new Map(prev ?? []).set(emoji, (prev?.get(emoji) ?? 0) + 1));
    else float(emoji);
  }
  const startHold = (emoji: Reaction) => (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    tap(emoji);
    stopHold();
    holdTimer.current = window.setInterval(() => tap(emoji), HOLD_REPEAT_MS);
  };
  function stopHold() {
    if (holdTimer.current !== null) window.clearInterval(holdTimer.current);
    holdTimer.current = null;
  }
  const pressProps = (emoji: Reaction) => ({
    onPointerDown: startHold(emoji), onPointerUp: stopHold, onPointerLeave: stopHold, onPointerCancel: stopHold,
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
    // a keyboard press has detail 0; pointer taps were already counted on pointerdown
    onClick: (e: { detail: number }) => { if (e.detail === 0) tap(emoji); },
  });

  function closePicker() {
    setOpen(false);
    moreButton.current?.focus();
  }
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && open) { event.stopPropagation(); closePicker(); } };

  const queue = floats.current;
  return (
    <div onKeyDown={onKey}>
      {/* the rising layer: fixed, ignores taps, from the button up the right edge to about 60% of
          the screen, never higher than the bottom of the scoreboard area */}
      {!reduce.current && (
        <div
          ref={layer} aria-hidden data-floats data-above={above ?? undefined} className="reaction-layer pointer-events-none fixed z-30 w-28 overflow-hidden"
          style={layerH === null ? undefined : { height: layerH, ['--layer-h' as string]: `${layerH}px` }}
        >
          {queue.items.map((f) => (
            <span
              key={f.id} className="reaction-rise absolute bottom-0"
              style={{ right: `calc(1.75rem + ${f.offset}px)`, fontSize: f.size, ['--rise-ms' as string]: `${f.ms}ms` }}
              onAnimationEnd={(e) => { if (e.target === e.currentTarget) { queue.done(f.id); rerender(); } }}
            >
              <span className="reaction-sway block" style={{ ['--sway' as string]: `${f.sway}px`, ['--sway-ms' as string]: `${f.swayMs}ms` }}>{f.emoji}</span>
            </span>
          ))}
        </div>
      )}

      <div className="reaction-dock fixed z-40 flex flex-col items-center gap-2" data-above={above ?? undefined}>
        {reduce.current && still && still.size > 0 && (
          <p className="tabular max-w-40 rounded-md bg-surface px-2 py-1 text-right text-xs text-muted" data-still-counts>{countsText(still)}</p>
        )}
        {queue.overflow > 0 && !reduce.current && (
          <span aria-hidden className="tabular rounded-full bg-surface px-2 text-xs text-primary">+{queue.overflow}</span>
        )}
        <button
          ref={moreButton} type="button" aria-label="More reactions" aria-expanded={open} aria-controls={`${id}-picker`} onClick={() => setOpen((o) => !o)}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-raised text-muted transition-colors hover:text-primary active:bg-page"
        >
          {open ? <X className="h-5 w-5" aria-hidden /> : <SmilePlus className="h-5 w-5" aria-hidden />}
        </button>
        <button
          type="button" aria-label="Send a heart. Hold to send more." {...pressProps('❤️')}
          className={`flex h-14 w-14 select-none items-center justify-center rounded-full bg-wicket text-on-fill transition-transform motion-safe:active:scale-90 ${lit ? 'outline-2 outline-offset-2 outline-boundary' : ''}`}
          data-lit={lit || undefined}
        >
          <Heart className="h-7 w-7 fill-current" aria-hidden />
        </button>
      </div>

      {open && (
        <div
          ref={picker} id={`${id}-picker`} role="dialog" aria-label="All reactions. Press Escape to close." data-above={above ?? undefined}
          className="reaction-picker fixed z-40 max-h-[50vh] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto rounded-md bg-raised p-2"
        >
          {REACTION_GROUPS.map((g) => (
            <section key={g.name} aria-label={g.name} className="mb-1">
              <h3 className="px-1 text-xs font-semibold text-muted">{g.name}</h3>
              <div className="flex flex-wrap">
                {g.emojis.map((e) => (
                  <button key={e} type="button" aria-label={`React ${REACTION_LABELS[e]}`} title={REACTION_LABELS[e]} {...pressProps(e)}
                    className="flex h-11 w-11 select-none items-center justify-center rounded-full text-2xl transition-colors hover:bg-line active:bg-page">
                    <span aria-hidden>{e}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
