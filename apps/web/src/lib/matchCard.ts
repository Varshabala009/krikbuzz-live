import type { SnapshotDto } from '@krikbuzz/shared';
import { resultText } from './ballText.js';

/** What a home card says about a match's state, in words, from the server's own score. */
export type CardStatus = { tone: 'live' | 'break' | 'done' | 'waiting'; text: string };

export function cardStatus(snapshot: Pick<SnapshotDto, 'score'>): CardStatus {
  const score = snapshot.score;
  if (!score) return { tone: 'waiting', text: 'Not started' };
  if (score.status === 'match_complete') return { tone: 'done', text: resultText(score) ?? 'Match over' };
  if (score.status === 'innings_complete') return { tone: 'break', text: 'Innings break' };
  return { tone: 'live', text: `Live · Innings ${score.innings}` };
}
