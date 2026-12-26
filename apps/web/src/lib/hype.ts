import type { BallDto } from '@krikbuzz/shared';

/**
 * TV-style hype lines, written by code from the balls the server sent: never AI, never a guess.
 * A ball's runs and wickets are the server's score after it minus the score after the ball
 * before (seq - 1, same loop and innings), or its own figures when its score proves it opened
 * the innings. If that is not exactly known, the ball and everything that needs it get no line.
 * Streaks never cross an innings change or a loop reset. Nothing about shots, the crowd, the
 * pitch or the weather, and nothing about the next ball.
 */
export type HypeKind = 'two_wickets' | 'three_boundaries' | 'two_boundaries' | 'ten_off_two' | 'milestone' | 'on_fire' | 'big_over' | 'dots' | 'tense_chase';
export interface Hype { kind: HypeKind; text: string }

const W: Record<HypeKind, ((v: Record<string, string | number>) => string)[]> = {
  two_wickets: [
    (v) => `Two wickets in ${v.n} balls! What a turnaround!`,
    (v) => `Two down in ${v.n} balls! The game has flipped!`,
    (v) => `Another one! Two wickets in ${v.n} balls!`,
    (v) => `Double strike: two wickets in ${v.n} balls!`,
  ],
  three_boundaries: [
    () => 'Three boundaries in a row! Unstoppable!',
    () => 'Boundary, boundary, boundary! Three on the trot!',
    () => 'Three in a row to the rope! What a run!',
    () => 'That is three straight boundaries!',
  ],
  two_boundaries: [
    () => 'Back-to-back boundaries!',
    () => 'Two in a row to the rope!',
    () => 'Boundary after boundary!',
    () => 'Two boundaries on the bounce!',
  ],
  ten_off_two: [
    (v) => `${v.runs} runs off the last 2 balls!`,
    (v) => `${v.runs} from the last two! Big hitting!`,
    (v) => `What a burst: ${v.runs} off 2 balls!`,
    (v) => `${v.runs} runs in two balls! The score is flying!`,
  ],
  milestone: [
    (v) => `${v.name} brings up ${v.mark}!`,
    (v) => `${v.mark} for ${v.name}! Take a bow!`,
    (v) => `There it is: ${v.name} reaches ${v.mark}!`,
    (v) => `${v.name} gets to ${v.mark}! A superb knock!`,
  ],
  on_fire: [
    (v) => `${v.name} is on fire: ${v.runs} from ${v.balls}.`,
    (v) => `${v.name} is flying: ${v.runs} off ${v.balls}!`,
    (v) => `${v.runs} from ${v.balls} for ${v.name}! Red hot!`,
    (v) => `${v.name} is in a hurry: ${v.runs} from ${v.balls}!`,
  ],
  big_over: [
    (v) => `${v.runs} runs from this over!`,
    (v) => `A big over: ${v.runs} and counting!`,
    (v) => `${v.runs} off the over! Expensive!`,
    (v) => `This over has gone for ${v.runs}!`,
  ],
  dots: [
    () => 'The pressure is building!',
    () => 'Dot after dot! The squeeze is on!',
    (v) => `${v.n} dot balls in a row! Tight stuff!`,
    () => 'No runs coming now! The pressure mounts!',
  ],
  tense_chase: [
    (v) => `${v.need} needed from ${v.balls}. This is tense!`,
    (v) => `${v.need} from ${v.balls} now. Nerves everywhere!`,
    (v) => `It comes down to ${v.need} from ${v.balls}!`,
    (v) => `${v.need} to win from ${v.balls}. Edge of the seat!`,
  ],
};
export const WORDINGS = W;

const same = (a: BallDto, b: BallDto) => a.cycle === b.cycle && a.innings === b.innings && a.seq === b.seq - 1;
const isBoundary = (b: BallDto) => b.batterRuns === 4 || b.batterRuns === 6;

interface Known { runs: number; wickets: number }

/** Hype lines by seq for the held balls (oldest first). At most one line per ball. */
export function hypeLines(balls: readonly BallDto[]): Map<number, Hype> {
  const out = new Map<number, Hype>();
  // the ball's exact runs and wickets, or null
  const delta: (Known | null)[] = [];
  // whether everything of this innings up to and including the ball is held and known
  const fromStart: boolean[] = [];
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i]!;
    const p = i > 0 ? balls[i - 1]! : undefined;
    const opens = b.score.innings === b.innings && b.score.runs === b.totalRuns && b.score.wickets === (b.wicket ? 1 : 0) && b.score.legalBalls === (b.legal ? 1 : 0);
    if (p && same(p, b) && p.score.innings === b.innings) {
      delta.push({ runs: b.score.runs - p.score.runs, wickets: b.score.wickets - p.score.wickets });
      fromStart.push(fromStart[i - 1]! && delta[i - 1] !== null);
    } else if (opens) {
      delta.push({ runs: b.totalRuns, wickets: b.wicket ? 1 : 0 });
      fromStart.push(true);
    } else {
      delta.push(null);
      fromStart.push(false);
    }
  }
  /** the index of the earliest ball of the unbroken, known run of balls ending at i */
  const runStart: number[] = [];
  for (let i = 0; i < balls.length; i++) runStart.push(delta[i] === null ? i + 1 : i > 0 && delta[i - 1] !== null && same(balls[i - 1]!, balls[i]!) ? runStart[i - 1]! : i);

  const batters = new Map<string, { runs: number; balls: number }>();
  const fireOver = new Set<string>(); // "innings:over:name"
  const lastIdx = new Map<HypeKind, number>(); // the wording last used, so nearby lines differ
  const say = (kind: HypeKind, seq: number, v: Record<string, string | number> = {}): Hype => {
    const forms = W[kind];
    let idx = seq % forms.length;
    if (lastIdx.get(kind) === idx) idx = (idx + 1) % forms.length;
    lastIdx.set(kind, idx);
    return { kind, text: forms[idx]!(v) };
  };

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i]!;
    // a ball that opens an innings (or a loop), or one we cannot place: start the figures again
    if (!fromStart[i] || !(i > 0 && same(balls[i - 1]!, b))) batters.clear();
    // batter figures, only while the whole innings so far is held
    let before = 0;
    let after = 0;
    if (fromStart[i]) {
      const f = batters.get(b.striker) ?? { runs: 0, balls: 0 };
      before = f.runs;
      f.runs += b.batterRuns;
      if (b.extraType !== 'wide') f.balls += 1;
      after = f.runs;
      batters.set(b.striker, f);
    }
    const d = delta[i];
    if (!d) continue;
    const start = runStart[i]!;
    const back = (k: number) => (i - k >= start ? balls[i - k]! : null); // the ball k before, if known and in this run
    const candidates: (() => Hype | null)[] = [
      // two wickets within 6 legal balls
      () => {
        if (!b.wicket) return null;
        let legal = b.legal ? 1 : 0;
        for (let k = 1; ; k++) {
          const p = back(k);
          if (!p) return null;
          if (p.legal) legal += 1;
          if (legal > 6) return null;
          if (p.wicket) return say('two_wickets', b.seq, { n: legal });
        }
      },
      () => (isBoundary(b) && back(1) && isBoundary(back(1)!) && back(2) && isBoundary(back(2)!) ? say('three_boundaries', b.seq) : null),
      () => (isBoundary(b) && back(1) && isBoundary(back(1)!) ? say('two_boundaries', b.seq) : null),
      () => {
        const p = back(1);
        const runs = p ? d.runs + delta[i - 1]!.runs : 0;
        return p && runs >= 10 ? say('ten_off_two', b.seq, { runs }) : null;
      },
      () => {
        if (!fromStart[i]) return null;
        const mark = [100, 50].find((m) => before < m && after >= m);
        return mark ? say('milestone', b.seq, { name: b.striker, mark }) : null;
      },
      () => {
        if (!fromStart[i]) return null;
        const f = batters.get(b.striker);
        const key = `${b.innings}:${b.over}:${b.striker}`;
        if (!f || f.runs < 20 || f.balls === 0 || (f.runs / f.balls) * 100 < 180 || fireOver.has(key)) return null;
        fireOver.add(key);
        return say('on_fire', b.seq, { name: b.striker, runs: f.runs, balls: f.balls });
      },
      () => {
        // runs in this over so far: the server's score now minus after the previous over's last ball
        let k = 0;
        while (back(k + 1) && back(k + 1)!.over === b.over) k++;
        const prev = back(k + 1);
        const overStartKnown = prev ? prev.over === b.over - 1 : balls[i - k]!.over === 0 && fromStart[i];
        if (!overStartKnown) return null;
        const base = prev ? prev.score.runs : 0;
        const now = b.score.runs - base;
        const was = now - d.runs;
        return was < 15 && now >= 15 ? say('big_over', b.seq, { runs: now }) : null;
      },
      () => {
        // the 4th dot ball in a row (legal, no run, no wicket)
        const dot = (x: BallDto, dd: Known | null) => x.legal && dd !== null && dd.runs === 0 && !x.wicket;
        if (!dot(b, d)) return null;
        let n = 1;
        while (back(n) && dot(back(n)!, delta[i - n]!)) n++;
        return n === 4 ? say('dots', b.seq, { n }) : null;
      },
      () => {
        const r = b.score.required;
        if (b.innings !== 2 || b.score.status !== 'in_progress' || !r || r.ballsLeft <= 0 || r.ballsLeft > 18 || r.runsNeeded <= 0) return null;
        if (!(b.legal && (r.ballsLeft % 6 === 0 || r.ballsLeft <= 6))) return null;
        return say('tense_chase', b.seq, { need: r.runsNeeded, balls: r.ballsLeft });
      },
    ];
    for (const c of candidates) {
      const h = c();
      if (h) { out.set(b.seq, h); break; }
    }
  }
  return out;
}
