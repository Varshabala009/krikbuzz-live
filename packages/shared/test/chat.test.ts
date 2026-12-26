import { describe, expect, it } from 'vitest';
import { isEmojiOnly, isPresetPhrase, passesWithoutCheck, PRESET_EMOJI, PRESET_PHRASES } from '../src/chat.js';

describe('what chat lets through when moderation is down', () => {
  it('preset phrases, ignoring case and trailing punctuation', () => {
    for (const p of PRESET_PHRASES) expect(isPresetPhrase(p)).toBe(true);
    expect(isPresetPhrase('  what a SHOT  ')).toBe(true);
    expect(isPresetPhrase('What a shot, you idiot')).toBe(false);
  });

  it('emoji only, including skin tones, joiners and flags', () => {
    for (const e of PRESET_EMOJI) expect(isEmojiOnly(e)).toBe(true);
    expect(isEmojiOnly('👏🏽👏🏽 🔥')).toBe(true);
    expect(isEmojiOnly('👨‍👩‍👧')).toBe(true);
    expect(isEmojiOnly('🇮🇳')).toBe(true);
  });

  it('nothing else: text, digits, or emoji with words', () => {
    for (const t of ['hello', '123', '#', '🔥 nice', '', '🔥'.repeat(13)]) expect(passesWithoutCheck(t)).toBe(false);
  });
});
