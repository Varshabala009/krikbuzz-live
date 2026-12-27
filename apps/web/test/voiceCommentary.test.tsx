import type { BallDto } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { VoiceToggle } from '../src/components/VoiceToggle.js';
import { claimSpeech, releaseSpeech, speechInUse } from '../src/lib/speechBus.js';
import { DELIVERY, LOST_AFTER_MS, linesFor, MAX_WAIT_MS, pickVoice, VoiceCommentary } from '../src/lib/voiceCommentary.js';
import { endKindOf, factsOf, kindOf, LinePicker, RECENT, WORDINGS } from '../src/lib/voiceLines.js';
import type { Facts, LineKind } from '../src/lib/voiceLines.js';
import { score } from './helpers.js';

const v = (lang: string, name = lang) => ({ lang, name }) as SpeechSynthesisVoice;
type U = { text: string; rate?: number; pitch?: number; lang?: string; voice?: unknown; onend?: (() => void) | null };

// ---- an innings built ball by ball, with the server's exact score on every ball ----
type Step = { runs?: number; extra?: 'wide' | 'noball' | 'bye' | 'legbye'; extraRuns?: number; out?: 'bowled' | 'caught' | 'runout'; newBatter?: string };
const A = 'Aarav Kulkarni';
const B = 'Anish Rao';
/** Plays steps from the innings' first ball; strike changes on odd runs and at each over's end. */
function play(steps: Step[], opts: { innings?: 1 | 2; target?: number; maxBalls?: number } = {}): BallDto[] {
  const balls: BallDto[] = [];
  let striker = A; let nonStriker = B; let runs = 0; let wickets = 0; let legal = 0;
  const innings = opts.innings ?? 1;
  steps.forEach((s, i) => {
    const over = Math.floor(legal / 6);
    const ballInOver = legal % 6;
    const isLegal = s.extra !== 'wide' && s.extra !== 'noball';
    const bat = s.extra === 'wide' || s.extra === 'bye' || s.extra === 'legbye' ? 0 : (s.runs ?? 0);
    const extraRuns = s.extra ? (s.extraRuns ?? (s.extra === 'wide' || s.extra === 'noball' ? 1 : 0)) : 0;
    const total = bat + extraRuns;
    runs += total; if (s.out) wickets += 1; if (isLegal) legal += 1;
    const b: BallDto = {
      seq: i + 1, cycle: 1, innings, over, ballInOver, legal: isLegal, striker, nonStriker, bowler: over % 2 ? 'Kian Fernandes' : 'Neel Bhatt',
      batterRuns: bat, extraType: s.extra ?? null, extraRuns, totalRuns: total,
      extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
      wicket: s.out ? { type: s.out, playerOut: striker, newBatter: s.newBatter ?? 'Dev Malhotra' } : null,
      score: score(runs, legal, { innings, wickets, striker, nonStriker, freeHit: s.extra === 'noball' }),
      commentary: null, committedAt: 0,
    };
    // who is on strike next, as the server says
    let st = striker; let ns = nonStriker;
    if (s.out) st = s.newBatter ?? 'Dev Malhotra';
    const ran = s.extra === 'wide' ? extraRuns - 1 : s.extra === 'noball' ? bat : s.extra ? extraRuns : bat;
    if (ran % 2 === 1) [st, ns] = [ns, st];
    if (isLegal && ballInOver === 5) [st, ns] = [ns, st];
    if (opts.target) {
      const left = (opts.maxBalls ?? 120) - legal;
      b.score.target = opts.target;
      b.score.required = { runsNeeded: opts.target - runs, ballsLeft: left, rate: null };
    }
    b.score.striker = st; b.score.nonStriker = ns;
    balls.push(b);
    striker = st; nonStriker = ns;
  });
  return balls;
}

/** a picker that always takes the first fresh wording, so a test can see exactly which */
const firstPick = () => new LinePicker(() => 0);
const allTexts = (kind: LineKind, f: Facts) => WORDINGS[kind].map((w) => w.say(f)).filter((t): t is string => t !== null);
const wordsIn = (t: string) => t.split(/\s+/).filter(Boolean).length;

function fake(voices = [v('en-US'), v('en-IN', 'Heera')], rand = () => 0.5) {
  const spoken: U[] = [];
  const synth = { speak: vi.fn((u: U) => void spoken.push(u)), cancel: vi.fn(), getVoices: () => voices };
  let now = 1000;
  const vc = new VoiceCommentary(synth as never, (text) => ({ text }) as unknown as SpeechSynthesisUtterance, () => now, rand);
  return { vc, synth, spoken, tick: (ms: number) => { now += ms; }, end: () => spoken.at(-1)?.onend?.(), texts: () => spoken.map((u) => u.text) };
}
/** feed balls one by one, as they arrive live */
const upTo = (balls: BallDto[], n: number) => balls.slice(0, n);

describe('the button and the voice', () => {
  it('is off until turned on, then says "Commentary on"', () => {
    const f = fake();
    f.vc.onLiveBall(play([{ runs: 4 }]));
    expect(f.spoken).toEqual([]);
    f.vc.setEnabled(true);
    expect(f.texts()).toEqual(['Commentary on']);
  });

  it('prefers an en-IN "Natural" voice, then any en-IN voice, then any English voice', () => {
    expect(pickVoice([v('en-US', 'Aria (Natural)'), v('en-IN', 'Heera'), v('en-IN', 'Microsoft Neerja Online (Natural) - English (India)')])?.name).toContain('Neerja');
    expect(pickVoice([v('en-US', 'Aria (Natural)'), v('en_IN', 'Heera')])?.name).toBe('Heera');
    expect(pickVoice([v('fr-FR'), v('en-GB'), v('EN-in')])?.lang).toBe('EN-in');
    expect(pickVoice([v('fr-FR'), v('en-GB')])?.lang).toBe('en-GB');
    expect(pickVoice([v('fr-FR')])).toBeNull();
  });

  it('is disabled only when the browser has no speech at all, never because of the voice list', () => {
    expect(new VoiceCommentary(null, () => ({}) as SpeechSynthesisUtterance).unavailable).toBe('This browser cannot speak.');
    expect(fake([]).vc.unavailable).toBeNull();
    const html = renderToStaticMarkup(<VoiceToggle enabled={false} unavailable="This browser cannot speak." onToggle={() => undefined} />);
    expect(html).toContain('disabled=""');
    expect(renderToStaticMarkup(<VoiceToggle enabled onToggle={() => undefined} unavailable={null} />)).toContain('aria-pressed="true"');
  });

  it('voices filled late are used for the next line', () => {
    const voices: SpeechSynthesisVoice[] = [];
    const f = fake(voices);
    f.vc.setEnabled(true);
    expect(f.spoken[0]).toMatchObject({ lang: 'en-IN' });
    expect(f.spoken[0]?.voice).toBeUndefined();
    f.end();
    voices.push(v('en-US'), v('en_IN', 'Heera'));
    f.vc.onLiveBall(play([{ runs: 4 }]));
    expect(f.spoken[1]).toMatchObject({ lang: 'en-IN', voice: { name: 'Heera' } });
  });

  it('the hook listens with addEventListener and passes the held balls of the live ball only', async () => {
    const { readFileSync } = await import('node:fs');
    const hook = readFileSync(new URL('../src/hooks/useVoiceCommentary.ts', import.meta.url), 'utf8');
    expect(hook).toMatch(/synth\.addEventListener\('voiceschanged', again\);\s+again\(\);/);
    expect(hook).toContain('if (!ball || ball.seq !== animateSeq) return;');
    expect(hook).toContain('voice.current?.onLiveBall(held);');
  });
});

describe('the wordings', () => {
  // facts where every wording's condition holds somewhere, to check all of them
  const rich = [
    play([{ runs: 6 }, { runs: 1 }, { runs: 1 }, { runs: 6 }, { runs: 4 }, { runs: 6 }, { runs: 4 }, { runs: 6 }, { runs: 6 }, { runs: 4 }]),
    play([{ runs: 6 }, { runs: 1 }, { runs: 1 }, { runs: 4 }, { runs: 4 }, { runs: 6 }, { runs: 1 }, { runs: 1 }, { runs: 4 }, { runs: 4 }, { runs: 6 }, { runs: 4 }, { runs: 4 }, { runs: 6 }, { runs: 4 }]),
    play([{ runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 0, out: 'bowled' }]),
    play([{ runs: 0, out: 'runout' }]),
    play([{ runs: 0, out: 'caught', newBatter: 'Kabir Menon' }]),
  ];

  it('at least 12 wordings for fours, sixes and wickets, and 6 plain ones (no special fact needed) for every type', () => {
    for (const k of ['four', 'six', 'wicket'] as const) expect(WORDINGS[k].length, k).toBeGreaterThanOrEqual(12);
    for (const [k, ws] of Object.entries(WORDINGS)) {
      expect(ws.length, k).toBeGreaterThanOrEqual(6);
      expect(ws.filter((w) => !w.rich).length, `${k}: always more plain wordings than the last ${RECENT}`).toBeGreaterThan(RECENT);
    }
  });

  it('every line is a full sentence of 8 to 18 words, with no digits run into words and no "1 balls"', () => {
    const samples: Facts[] = [];
    for (const balls of rich) for (let i = 1; i <= balls.length; i++) samples.push(factsOf(balls.slice(0, i))!);
    samples.push(factsOf(play([{ extra: 'wide' }]))!, factsOf(play([{ extra: 'wide', extraRuns: 5 }]))!, factsOf(play([{ extra: 'noball' }]))!);
    samples.push(factsOf(play([{ extra: 'legbye', extraRuns: 1 }]))!, factsOf(play([{ extra: 'bye', extraRuns: 4 }]))!);
    const end = play([{ runs: 1 }]); end[0]!.score.status = 'innings_complete'; end[0]!.score.endReason = 'all_out';
    const won = play([{ runs: 4 }]); won[0]!.score.status = 'match_complete'; won[0]!.score.result = { kind: 'won_by_wickets', margin: 1 };
    const tie = play([{ runs: 1 }]); tie[0]!.score.status = 'match_complete'; tie[0]!.score.result = { kind: 'tie', margin: null };
    samples.push(factsOf(end)!, factsOf(won)!, factsOf(tie)!);
    const chase = play([{ runs: 2 }, { runs: 1 }, { runs: 1 }, { runs: 0 }, { runs: 0 }, { runs: 1 }], { innings: 2, target: 30, maxBalls: 18 });
    samples.push(factsOf(chase)!);
    samples.push(factsOf(play([{ runs: 0 }]))!, factsOf(play([{ runs: 2 }]))!, factsOf(play([{ runs: 3 }]))!, factsOf(play([{ runs: 1 }]))!);
    samples.push(factsOf(play([{ runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 1 }]))!);
    samples.push(factsOf(play([{ runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }]))!);
    samples.push(factsOf(play([{ runs: 0 }, { runs: 1 }, { runs: 0 }, { runs: 0 }, { runs: 1 }, { runs: 0 }]))!);
    const fifty = play([{ runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 4 }, { runs: 4 }]);
    // Aarav: 30 off the first five, then 6 6 6 → 48, then a four (ball 16) to 52: fifty
    samples.push(factsOf(fifty.slice(0, 16))!);
    expect(factsOf(fifty.slice(0, 16))!.bat).toMatchObject({ before: { runs: 48 }, after: { runs: 52 } });
    const four = fifty[15]!;
    samples.push(factsOf([...fifty.slice(0, 15), { ...four, batterRuns: 6, totalRuns: 6, score: { ...four.score, runs: four.score.runs + 2 } }])!);
    const lost = play([{ runs: 4 }]); lost[0]!.score.status = 'match_complete'; lost[0]!.score.result = { kind: 'won_by_runs', margin: 12 };
    samples.push(factsOf(lost)!);
    const used = new Set<string>();
    let checked = 0;
    for (const f of samples) {
      // the wordings of the kinds this ball gets
      for (const kind of [kindOf(f.ball), endKindOf(f.ball)].filter((k): k is LineKind => k !== null)) {
        WORDINGS[kind].forEach((w, i) => { if (w.say(f) !== null) used.add(`${kind}:${i}`); });
        for (const t of allTexts(kind, f)) {
          checked++;
          expect(wordsIn(t), t).toBeGreaterThanOrEqual(8);
          expect(wordsIn(t), t).toBeLessThanOrEqual(18);
          expect(t, t).not.toMatch(/\b1 (balls|runs|wickets|overs|extras)\b|undefined|null|NaN/);
          expect(t, t).toMatch(/[.!]$/);
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
    const every = Object.entries(WORDINGS).flatMap(([k, ws]) => ws.map((_, i) => `${k}:${i}`));
    expect(every.filter((id) => !used.has(id)), 'every wording was checked').toEqual([]);
  });

  it('never reads the feed text: the lines are not the ball\'s commentary', () => {
    const balls = play([{ runs: 4 }]);
    balls[0]!.commentary = { text: 'FOUR! Aarav Kulkarni drives through cover.', source: 'template' };
    const [line] = linesFor(balls, firstPick(), 0);
    expect(line?.text).not.toContain('cover');
    expect(line?.text).not.toBe(balls[0]!.commentary.text);
  });

  it('never a shot direction, catch detail, fielder or crowd', () => {
    for (const ws of Object.values(WORDINGS)) for (const w of ws) {
      const src = w.say.toString();
      expect(src).not.toMatch(/cover|mid-?wicket|square|fine leg|third man|long[- ]?on|long[- ]?off|point|slip cordon|keeper|crowd|fans|catch(es)? (by|at)|taken by/i);
    }
  });
});

describe('exact facts only', () => {
  it('"another six", "on fire" and runs-off-balls come only when the balls prove them', () => {
    // Aarav faces all five: 6 6 6 4 6 → 28 off 5, the fourth six
    const balls = play([{ runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 4 }, { runs: 6 }]);
    const f = factsOf(balls)!;
    expect(f.striker).toBe('Aarav');
    expect(f.bat?.after).toEqual({ runs: 28, balls: 5, fours: 1, sixes: 4 });
    const texts = allTexts('six', f);
    expect(texts).toContain("Oh, that's massive! Aarav is on fire! Another six, and Aarav races to 28 off just 5 balls!");
    expect(texts).toContain("Another six for Aarav! That's four sixes now, and 28 off 5 balls!");
    // the first six of the innings: no "another", no "on fire", no figures that are not true
    const firstSix = allTexts('six', factsOf(play([{ runs: 6 }]))!);
    expect(firstSix.join(' ')).not.toMatch(/another|on fire|back-to-back/i);
    expect(firstSix.join(' ')).not.toMatch(/moves to 6 from/); // no figures line for a batter on 6
    expect(allTexts('six', factsOf(play([{ runs: 6 }, { runs: 6 }]))!)).toContain('Six! Aarav moves to 12 from just 2 balls with that one!');
  });

  it('without the innings from its first ball, no batter figures at all', () => {
    const balls = play([{ runs: 6 }, { runs: 1 }, { runs: 1 }, { runs: 6 }, { runs: 6 }, { runs: 6 }]).slice(2); // the first two are not held
    const f = factsOf(balls)!;
    expect(f.bat).toBeNull();
    const texts = allTexts('six', f).join(' ');
    expect(texts).not.toMatch(/another six|on fire|off just|from just|\bfrom \d+ balls/i);
    expect(texts).toContain('Back-to-back sixes'); // the ball before is held: that is proven
  });

  it('a wicket says the dismissed batter\'s exact score, and "huge" only for 30 or more', () => {
    const balls = play([{ runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 6 }, { runs: 0, out: 'bowled', newBatter: 'Kabir Menon' }]);
    const f = factsOf(balls)!;
    expect(f.out).toBe('Aarav');
    expect(f.outFigures).toMatchObject({ runs: 30, balls: 6 });
    const texts = allTexts('wicket', f);
    expect(texts).toContain('Gone! Huge wicket! Aarav has to walk back for 30!');
    expect(texts).toContain('Bowled! Neel hits the stumps, and Aarav has to go!');
    expect(texts).toContain('Wicket! Aarav falls for 30, and Kabir is the new batter in.');
    const small = allTexts('wicket', factsOf(play([{ runs: 4 }, { runs: 0, out: 'caught' }]))!).join(' ');
    expect(small).not.toMatch(/huge/i);
    expect(small).not.toMatch(/stumps|run out/i); // only for the right dismissal
    expect(small).toContain('caught');
  });

  it('an over end gives the exact runs in the over and the score; a chase gives need and balls', () => {
    const balls = play([{ runs: 4 }, { runs: 1 }, { runs: 6 }, { runs: 0 }, { extra: 'wide' }, { runs: 1 }, { runs: 0 }]);
    const lines = linesFor(balls, firstPick(), 0);
    expect(lines.map((l) => l.kind)).toEqual(['overEnd']); // an ordinary ball that ends the over: the end line only
    const f = factsOf(balls)!;
    expect(f.overRuns).toBe(13);
    expect(allTexts('overEnd', f)).toContain('End of the over, 13 runs from it. They move to 13 for 0.');
    expect(allTexts('overEnd', f)).toContain('A big over, 13 runs from it! They are 13 for 0 now.');
    const chase = play([{ runs: 2 }, { runs: 1 }, { runs: 1 }, { runs: 0 }, { runs: 0 }, { runs: 1 }], { innings: 2, target: 30, maxBalls: 18 });
    expect(allTexts('overEnd', factsOf(chase)!)).toContain('End of the over. They need 25 from 12 balls now.');
  });

  it('"keeps the strike" only when it is true', () => {
    // a single off the last ball of the over: the striker keeps the strike for the next over
    const keep = play([{ runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 1 }]);
    expect(factsOf(keep)!.nextOnStrike).toBe('Aarav');
    expect(allTexts('single', factsOf(keep)!)).toContain('Just a single, and Aarav keeps the strike.');
    // a single mid-over: the other batter is on strike
    const swap = play([{ runs: 1 }]);
    const t = allTexts('single', factsOf(swap)!);
    expect(t).toContain('Just a single, and Anish gets on strike now.');
    expect(t.join(' ')).not.toContain('keeps the strike');
  });

  it('a six that ends the over: the six first, then the over\'s score', () => {
    const balls = play([{ runs: 1 }, { runs: 1 }, { runs: 1 }, { runs: 1 }, { runs: 1 }, { runs: 6 }]);
    expect(linesFor(balls, firstPick(), 0).map((l) => l.kind)).toEqual(['six', 'overEnd']);
  });
});

describe('no repeats', () => {
  it('never one of the last 5 wordings, for every type, over a long run', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const picker = new LinePicker(rand);
    const samples: Record<string, BallDto[]> = {
      six: play([{ runs: 6 }, { runs: 6 }]), four: play([{ runs: 4 }, { runs: 4 }]), wicket: play([{ runs: 4 }, { runs: 0, out: 'bowled' }]),
      dot: play([{ runs: 0 }]), single: play([{ runs: 1 }]), runs: play([{ runs: 2 }]), wide: play([{ extra: 'wide' }]),
      noball: play([{ extra: 'noball' }]), byes: play([{ extra: 'legbye', extraRuns: 2 }]),
      overEnd: play([{ runs: 1 }, { runs: 1 }, { runs: 1 }, { runs: 1 }, { runs: 1 }, { runs: 1 }]),
    };
    const said: string[] = [];
    for (let i = 0; i < 600; i++) {
      const kinds = Object.keys(samples) as LineKind[];
      const kind = kinds[Math.floor(rand() * kinds.length)]!;
      const text = picker.pick(kind, factsOf(samples[kind]!)!)!;
      expect(said.slice(-RECENT), `line ${i}`).not.toContain(text);
      said.push(text);
    }
    // and the same type many times in a row still never repeats within 5
    const sixes: string[] = [];
    for (let i = 0; i < 100; i++) sixes.push(picker.pick('six', factsOf(samples.six!)!)!);
    for (let i = RECENT; i < sixes.length; i++) expect(sixes.slice(i - RECENT, i)).not.toContain(sixes[i]);
  });
});

describe('speaking live balls', () => {
  it('faster and higher for sixes and wickets, calmer for ordinary balls', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    const balls = play([{ runs: 0 }, { runs: 4 }, { runs: 6 }, { runs: 0, out: 'bowled' }]);
    for (let i = 1; i <= 4; i++) { f.vc.onLiveBall(upTo(balls, i)); f.end(); }
    const [, dot, four, six, out] = f.spoken;
    expect(dot).toMatchObject(DELIVERY.dot);
    expect(four).toMatchObject(DELIVERY.four);
    expect(six).toMatchObject(DELIVERY.six);
    expect(out).toMatchObject(DELIVERY.wicket);
    expect(DELIVERY.six.rate).toBeGreaterThan(DELIVERY.four.rate);
    expect(DELIVERY.wicket.pitch).toBeGreaterThan(DELIVERY.overEnd.pitch);
    expect(DELIVERY.dot.rate).toBeLessThan(1);
  });

  it('lets a big line finish: ordinary balls meanwhile are skipped, never queued', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    const balls = play([{ runs: 6 }, { runs: 1 }, { runs: 0 }, { runs: 2 }]);
    f.vc.onLiveBall(upTo(balls, 1)); // the six speaks
    f.vc.onLiveBall(upTo(balls, 2)); // 2.5 s later: a single, skipped
    f.vc.onLiveBall(upTo(balls, 3)); // a dot, skipped
    expect(f.vc.waiting).toBeNull();
    expect(f.spoken).toHaveLength(2);
    expect(f.synth.cancel).not.toHaveBeenCalled();
    f.end(); // the six finishes; nothing old is said
    expect(f.spoken).toHaveLength(2);
    f.vc.onLiveBall(upTo(balls, 4)); // a quiet moment: the next ordinary ball is spoken
    expect(f.spoken).toHaveLength(3);
    expect(f.spoken[2]?.text).toMatch(/\b(two|2)\b/i);
  });

  it('a wicket cuts in on a four or a six; a wicket never cuts off another wicket', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    const balls = play([{ runs: 4 }, { runs: 0, out: 'caught' }, { runs: 0, out: 'bowled' }]);
    f.vc.onLiveBall(upTo(balls, 1));
    f.vc.onLiveBall(upTo(balls, 2));
    expect(f.synth.cancel).toHaveBeenCalledTimes(1);
    expect(f.spoken.at(-1)?.text).toMatch(/Aarav|out|Gone|Wicket/);
    f.vc.onLiveBall(upTo(balls, 3));
    expect(f.synth.cancel).toHaveBeenCalledTimes(1);
    expect(f.vc.waiting?.seq).toBe(3);
  });

  it('a four or six cuts in on an ordinary call or an over\'s score, never on another four or six', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    const balls = play([{ runs: 0 }, { runs: 6 }, { runs: 4 }]);
    f.vc.onLiveBall(upTo(balls, 1));
    f.vc.onLiveBall(upTo(balls, 2));
    expect(f.synth.cancel).toHaveBeenCalledTimes(1);
    expect(f.vc.speaking?.kind).toBe('six');
    f.vc.onLiveBall(upTo(balls, 3));
    expect(f.synth.cancel).toHaveBeenCalledTimes(1);
    expect(f.vc.speaking?.kind).toBe('six');
    const g = fake();
    g.vc.setEnabled(true); g.end();
    const over = play([{ runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 0 }, { runs: 4 }]);
    g.vc.onLiveBall(upTo(over, 6));
    expect(g.vc.speaking?.kind).toBe('overEnd');
    g.vc.onLiveBall(upTo(over, 7));
    expect(g.vc.speaking?.kind).toBe('four');
  });

  it('never speaks an old ball: one at or before the newest already handled is ignored', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    const balls = play([{ runs: 4 }, { runs: 6 }]);
    f.vc.onLiveBall(upTo(balls, 2)); f.end();
    f.vc.onLiveBall(upTo(balls, 1)); // the four arrives late: never spoken
    f.vc.onLiveBall(upTo(balls, 2)); // the same ball again: never twice
    expect(f.spoken).toHaveLength(2);
    expect(f.vc.speaking).toBeNull();
  });

  it('a waiting line is never said once the next ball has arrived', () => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    const balls = play([{ runs: 4 }, { runs: 6 }, { runs: 0 }]);
    f.vc.onLiveBall(upTo(balls, 1)); // the four speaks
    f.vc.onLiveBall(upTo(balls, 2)); // the six waits
    expect(f.vc.waiting?.seq).toBe(2);
    f.vc.onLiveBall(upTo(balls, 3)); // the next ball arrives while the four still speaks: the six is old now
    expect(f.vc.waiting).toBeNull();
    f.end();
    expect(f.spoken).toHaveLength(2);
  });

  it('drops a waiting line older than 5 seconds', () => {
    const f = fake();
    f.vc.setEnabled(true); // "Commentary on" is speaking
    f.vc.onLiveBall(play([{ runs: 4 }]));
    expect(f.vc.waiting?.kind).toBe('four');
    f.tick(MAX_WAIT_MS + 1);
    f.end();
    expect(f.texts()).toEqual(['Commentary on']);
  });

  it('a lost utterance (end never fires) does not silence every moment after it', () => {
    const f = fake();
    f.vc.setEnabled(true);
    const balls = play([{ runs: 4 }, { runs: 6 }]);
    f.vc.onLiveBall(upTo(balls, 1));
    expect(f.spoken).toHaveLength(1);
    f.tick(LOST_AFTER_MS + 1);
    f.vc.onLiveBall(upTo(balls, 2));
    expect(f.spoken).toHaveLength(2);
    expect(f.vc.speaking?.kind).toBe('six');
  });

  it('returns at once, even if the browser\'s speech throws', () => {
    const synth = { speak: () => { throw new Error('busy'); }, cancel: () => undefined, getVoices: () => [v('en-IN')] };
    const vc = new VoiceCommentary(synth as never, (t) => ({ text: t }) as unknown as SpeechSynthesisUtterance);
    vc.setEnabled(true);
    expect(() => vc.onLiveBall(play([{ runs: 6 }]))).not.toThrow();
  });

  it.each(['hidden', 'offline', 'speech'] as const)('%s: stops at once and speaks only balls after it clears', (reason) => {
    const f = fake();
    f.vc.setEnabled(true); f.end();
    const balls = play([{ runs: 4 }, { runs: 6 }, { runs: 0, out: 'bowled' }, { runs: 4 }]);
    f.vc.onLiveBall(upTo(balls, 1));
    f.vc.onLiveBall(upTo(balls, 2));
    f.vc.setBlocked(reason, true);
    expect(f.synth.cancel).toHaveBeenCalled();
    expect(f.vc.waiting).toBeNull();
    f.vc.onLiveBall(upTo(balls, 3)); // while stopped: not spoken, not kept
    f.vc.setBlocked(reason, false);
    f.end();
    expect(f.spoken).toHaveLength(2);
    f.vc.onLiveBall(upTo(balls, 4));
    expect(f.vc.speaking?.kind).toBe('four');
  });

  it('the mic and an Ask answer claim speech', () => {
    claimSpeech('mic');
    expect(speechInUse()).toBe(true);
    releaseSpeech('mic');
    expect(speechInUse()).toBe(false);
  });
});
