/** Closing a small tray or menu: Escape, or a press outside it. */

/** A pointer press outside the control closes a tray or menu; one on its control (the tray, its button) does not. */
export function pressedOutside(target: EventTarget | null, control: { contains(node: Node | null): boolean } | null): boolean {
  return control !== null && !control.contains(target as Node | null);
}

/**
 * While a tray or menu is open: Escape anywhere, or a press outside the control, closes it. Returns the
 * function that stops watching (called when the tray closes).
 */
export function watchTray(doc: EventTarget, control: () => { contains(node: Node | null): boolean } | null, close: (how: 'escape' | 'outside') => void): () => void {
  const onKey = (e: Event) => { if ((e as globalThis.KeyboardEvent).key === 'Escape') close('escape'); };
  const onDown = (e: Event) => { if (pressedOutside(e.target, control())) close('outside'); };
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('pointerdown', onDown);
  return () => { doc.removeEventListener('keydown', onKey); doc.removeEventListener('pointerdown', onDown); };
}
