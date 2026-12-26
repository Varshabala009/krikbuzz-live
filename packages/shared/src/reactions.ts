/**
 * Live fan reactions: the one list the page and the server share. Only these are accepted.
 * Reactions are never stored or replayed; the server only adds them up for a moment.
 */
export const REACTION_GROUPS = [
  { name: 'Love', emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '😍', '🥰', '😘', '🫶'] },
  { name: 'Happy', emojis: ['😂', '🤣', '😄', '😁', '😎', '🥳', '🤩', '😜'] },
  { name: 'Shock and sad', emojis: ['😮', '😱', '🤯', '😳', '😬', '😢', '😭', '💔', '😤', '🤔'] },
  { name: 'Cheer', emojis: ['👏', '🙌', '👍', '💪', '🙏', '🤞', '🫡', '🤝', '👑', '💯'] },
  { name: 'Match', emojis: ['🔥', '🎉', '🎊', '🏏', '🏆', '⚡', '🚀', '💥', '⭐', '🎯'] },
] as const;

export type Reaction = (typeof REACTION_GROUPS)[number]['emojis'][number];

export const REACTIONS: readonly Reaction[] = REACTION_GROUPS.flatMap((g) => [...g.emojis]);
export const QUICK_REACTIONS: readonly Reaction[] = ['🔥', '👏', '😮', '💔', '❤️', '😂'];

const SET = new Set<string>(REACTIONS);
export const isReaction = (s: unknown): s is Reaction => typeof s === 'string' && SET.has(s);

/** Words for screen readers (the emoji alone reads badly or not at all). */
export const REACTION_LABELS: Record<Reaction, string> = {
  '❤️': 'red heart', '🧡': 'orange heart', '💛': 'yellow heart', '💚': 'green heart', '💙': 'blue heart', '💜': 'purple heart',
  '😍': 'heart eyes', '🥰': 'smiling with hearts', '😘': 'blowing a kiss', '🫶': 'heart hands',
  '😂': 'tears of joy', '🤣': 'rolling with laughter', '😄': 'big smile', '😁': 'grinning', '😎': 'cool', '🥳': 'party face', '🤩': 'star struck', '😜': 'winking tongue out',
  '😮': 'open mouth', '😱': 'screaming in fear', '🤯': 'mind blown', '😳': 'flushed', '😬': 'grimacing', '😢': 'crying', '😭': 'sobbing', '💔': 'broken heart', '😤': 'huffing', '🤔': 'thinking',
  '👏': 'clapping', '🙌': 'raised hands', '👍': 'thumbs up', '💪': 'flexed biceps', '🙏': 'folded hands', '🤞': 'fingers crossed', '🫡': 'saluting', '🤝': 'handshake', '👑': 'crown', '💯': 'hundred points',
  '🔥': 'fire', '🎉': 'party popper', '🎊': 'confetti ball', '🏏': 'cricket bat and ball', '🏆': 'trophy', '⚡': 'lightning', '🚀': 'rocket', '💥': 'boom', '⭐': 'star', '🎯': 'bullseye',
};

/** POST /api/matches/:id/reactions {reactions: {emoji: count}}: at most this many taps per request */
export const MAX_TAPS_PER_REQUEST = 10;
/** and at most this many requests a minute per signed-in fan, or per IP for everyone else */
export const REACTION_REQUESTS_PER_MINUTE = 60;
/** the server sends the match's total at most this often, and only when there were any */
export const REACTION_FLUSH_MS = 1000;

/** The extras-only message with the taps of the last moment (everyone's, the receiver's included). */
export interface ReactionsMessage {
  type: 'reactions';
  counts: Partial<Record<Reaction, number>>;
  total: number;
}
