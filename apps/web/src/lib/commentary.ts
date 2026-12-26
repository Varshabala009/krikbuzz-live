import type { BallDto, CommentaryDto } from '@krikbuzz/shared';

export type CommentaryLines = ReadonlyMap<number, CommentaryDto>;

/** How many live lines to keep: the feed shows at most FEED_LIMIT balls anyway. */
export const MAX_LINES = 200;

/** The line for a ball: the live message if one came, else the one stored with the ball. */
export function lineFor(ball: BallDto, lines: CommentaryLines): CommentaryDto | null {
  return lines.get(ball.seq) ?? ball.commentary;
}

/** A `commentary` socket message, checked; null if it is anything else. */
export function parseCommentary(message: { type: string } & Record<string, unknown>): ({ seq: number } & CommentaryDto) | null {
  if (message.type !== 'commentary') return null;
  const { seq, text, source, writtenLive } = message;
  if (typeof seq !== 'number' || typeof text !== 'string' || (source !== 'ai' && source !== 'template')) return null;
  return { seq, text, source, ...(writtenLive === true ? { writtenLive: true as const } : {}) };
}

/** Adds a line, dropping the oldest beyond MAX_LINES. */
export function addLine(lines: CommentaryLines, seq: number, line: CommentaryDto): CommentaryLines {
  const next = new Map(lines).set(seq, line);
  if (next.size > MAX_LINES) {
    const oldest = [...next.keys()].sort((a, b) => a - b).slice(0, next.size - MAX_LINES);
    for (const k of oldest) next.delete(k);
  }
  return next;
}
