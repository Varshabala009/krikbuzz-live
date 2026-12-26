import type { BallDto } from '@krikbuzz/shared';
import { useEffect, useReducer, useRef } from 'react';
import type { Connection } from '../lib/feedClient.js';
import { hypeLines } from '../lib/hype.js';
import { onSpeechBus, speechInUse } from '../lib/speechBus.js';
import { VoiceCommentary } from '../lib/voiceCommentary.js';

function create(): VoiceCommentary {
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  return new VoiceCommentary(synth, (text) => new SpeechSynthesisUtterance(text));
}

/**
 * Voice commentary for the match screen. `animateSeq` is the ball that just arrived live on its
 * own (never a replayed batch), so only those are spoken. Everything runs in effects after the
 * feed and score have rendered, so speaking can never hold them up.
 */
export function useVoiceCommentary(balls: readonly BallDto[], animateSeq: number, connection: Connection) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const voice = useRef<VoiceCommentary | null>(null);
  voice.current ??= create();
  const ballsRef = useRef(balls);
  ballsRef.current = balls;

  // browsers load their voices late. The voice is read fresh before every line, so nothing goes
  // stale; this listener (addEventListener, not onvoiceschanged) and the read right after it
  // only make Chrome start loading the list early
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const again = () => { try { synth.getVoices(); } catch { /* none yet */ } };
    synth.addEventListener('voiceschanged', again);
    again();
    return () => synth.removeEventListener('voiceschanged', again);
  }, []);

  useEffect(() => {
    const sync = () => voice.current?.setBlocked('hidden', document.visibilityState !== 'visible');
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  useEffect(() => {
    const sync = () => voice.current?.setBlocked('speech', speechInUse());
    sync();
    return onSpeechBus(sync);
  }, []);

  useEffect(() => { voice.current?.setBlocked('offline', connection !== 'live'); }, [connection]);

  useEffect(() => {
    if (!animateSeq) return;
    const held = ballsRef.current;
    const ball = held.at(-1);
    if (!ball || ball.seq !== animateSeq) return;
    voice.current?.onLiveBall(ball, hypeLines(held).get(ball.seq) ?? null);
  }, [animateSeq]);

  // muting (or leaving the match) stops at once
  useEffect(() => () => voice.current?.setEnabled(false), []);

  const v = voice.current;
  return {
    enabled: v.enabled,
    unavailable: v.unavailable,
    toggle: () => { v.setEnabled(!v.enabled); rerender(); },
  };
}
