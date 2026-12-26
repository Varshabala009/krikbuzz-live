import type { Openers, PlayerId } from '@krikbuzz/shared';

// Fictional teams and players for the simulated demo match. Player names double as player ids,
// so all 22 must be unique (tested).

export interface Team {
  name: string;
  /** batting order, 11 players */
  players: readonly PlayerId[];
  /** the five who bowl: the last five in the batting order */
  bowlers: readonly PlayerId[];
}

function team(name: string, players: readonly PlayerId[]): Team {
  return { name, players, bowlers: players.slice(6) };
}

export const TEAMS: readonly [Team, Team] = [
  team('Coastal Comets', [
    'Aarav Kulkarni', 'Ishaan Rao', 'Kabir Menon', 'Dev Malhotra', 'Rohan Pillai', 'Vihaan Desai',
    'Aditya Nair', 'Kian Fernandes', 'Neel Bhatt', 'Samar Joshi', 'Tanay Gupta',
  ]),
  team('Highland Hawks', [
    'Arnav Chatterjee', 'Reyansh Iyer', 'Vivaan Saxena', 'Yash Banerjee', 'Krish Mathur', 'Ayaan Qureshi',
    'Shaurya Reddy', 'Advait Sinha', 'Omkar Hegde', 'Pranav Dutta', 'Zubin Kapoor',
  ]),
];

export function openersOf(t: Team): Openers {
  const [striker, nonStriker] = t.players;
  if (striker === undefined || nonStriker === undefined) throw new Error(`${t.name} has fewer than 2 players`);
  return { striker, nonStriker };
}
