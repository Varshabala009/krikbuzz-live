/**
 * Who else is using speech right now: the Ask microphone, or an Ask answer being read aloud.
 * Voice commentary stops while either is in use, and resumes with new balls only.
 */
export type SpeechOwner = 'mic' | 'ask';
const busy = new Set<SpeechOwner>();
const listeners = new Set<() => void>();

export function claimSpeech(owner: SpeechOwner): void {
  if (busy.has(owner)) return;
  busy.add(owner);
  for (const l of listeners) l();
}
export function releaseSpeech(owner: SpeechOwner): void {
  if (!busy.delete(owner)) return;
  for (const l of listeners) l();
}
export const speechInUse = (): boolean => busy.size > 0;
export function onSpeechBus(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
