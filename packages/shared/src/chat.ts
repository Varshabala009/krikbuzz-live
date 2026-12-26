// Chat rules both sides need: the server enforces them, the page shows them.

export const CHAT_MAX_LENGTH = 280;
/** design-spec §7: 5 messages per 10 seconds per user, every attempt counted */
export const CHAT_PER_WINDOW = 5;
export const CHAT_WINDOW_MS = 10_000;

/**
 * The only text that may be sent when no moderation check can run (design-spec §7). Short,
 * fixed and harmless, so they need no check.
 */
export const PRESET_PHRASES = [
  'What a shot!', 'Great ball!', 'Howzat!', 'Well played!', 'Come on!', 'What a catch!',
  'Brilliant!', 'Unlucky!', 'Six!', 'Four!', 'What a match!', 'Good bowling!',
] as const;

export const PRESET_EMOJI = ['🏏', '🔥', '👏', '😮', '🎉', '💯', '😂', '🙌'] as const;

const fold = (s: string) => s.trim().toLowerCase().replace(/[!.?\s]+$/u, '');
const PRESET_SET = new Set(PRESET_PHRASES.map(fold));

export function isPresetPhrase(text: string): boolean {
  return PRESET_SET.has(fold(text));
}

/** Only emoji (with skin tones, joiners, flags, keycaps), at most 12 of them. Digits alone are not emoji. */
export function isEmojiOnly(text: string): boolean {
  const rest = text.replace(/[\s\u200d\ufe0f\u20e3]|\p{Emoji_Modifier}|[\u{1F1E6}-\u{1F1FF}]/gu, '');
  const pictographs = [...rest];
  if (pictographs.length === 0 || pictographs.length > 12) {
    // a message of only flags or keycaps: allow if there was something visible at all
    return pictographs.length === 0 && /[\u{1F1E6}-\u{1F1FF}]/u.test(text) && [...text.trim()].length <= 12;
  }
  return pictographs.every((c) => /\p{Extended_Pictographic}/u.test(c));
}

/** What may pass when moderation is unavailable. */
export function passesWithoutCheck(text: string): boolean {
  return isPresetPhrase(text) || isEmojiOnly(text);
}
