import type { PlayerId } from '@krikbuzz/shared';

/** Most overs one bowler may bowl in a 20-over innings. */
export const BOWLER_QUOTA = 4;

/**
 * Picks the bowler for the next over: never the bowler of the previous over, never anyone
 * who has used their quota, and only from those with the most overs left.
 *
 * Why "most overs left": with 5 bowlers and 20 overs every bowler must bowl exactly 4.
 * A random choice can get stuck (for example, only one bowler left with overs, and they
 * bowled the over before). Always taking a bowler with the most overs left is the standard
 * greedy rule for arranging items with no two the same in a row, so it never gets stuck.
 */
export function chooseBowler(
  rand: () => number,
  bowlers: readonly PlayerId[],
  oversBowled: ReadonlyMap<PlayerId, number>,
  lastBowler: PlayerId | null,
): PlayerId {
  const left = (b: PlayerId) => BOWLER_QUOTA - (oversBowled.get(b) ?? 0);
  const eligible = bowlers.filter((b) => b !== lastBowler && left(b) > 0);
  const most = Math.max(...eligible.map(left));
  const candidates = eligible.filter((b) => left(b) === most);

  const pick = candidates[Math.floor(rand() * candidates.length)];
  if (pick === undefined) throw new Error('no eligible bowler: the over limit cannot be met');
  return pick;
}
