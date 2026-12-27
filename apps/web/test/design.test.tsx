import { readdirSync, readFileSync } from 'node:fs';
import type { BallDto } from '@krikbuzz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Feed } from '../src/components/Feed.js';
import { ScoreHeader } from '../src/components/ScoreHeader.js';
import { withoutScore } from '../src/lib/ballText.js';
import { inningsFigures } from '../src/lib/figures.js';
import { score } from './helpers.js';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const files = ['App.tsx', 'screens/MatchScreen.tsx', 'screens/HomeScreen.tsx', 'screens/StatusScreen.tsx', ...readdirSync(new URL('../src/components/', import.meta.url)).map((f) => `components/${f}`)];

// ---- an innings with the server's running score on every ball ----
type Step = { runs?: number; wide?: boolean; out?: 'bowled' | 'runout'; bowler?: string; by?: string };
function innings(steps: Step[], firstSeq = 1): BallDto[] {
  let runs = 0; let wickets = 0; let legal = 0;
  return steps.map((s, i) => {
    const bat = s.wide ? 0 : (s.runs ?? 0);
    const total = s.wide ? 1 : bat;
    const over = Math.floor(legal / 6); const ballInOver = legal % 6;
    runs += total; if (s.out) wickets += 1; if (!s.wide) legal += 1;
    return {
      seq: firstSeq + i, cycle: 1, innings: 1, over, ballInOver, legal: !s.wide, striker: s.by ?? 'Aarav Kulkarni', nonStriker: 'Ishaan Rao', bowler: s.bowler ?? 'Neel Bhatt',
      batterRuns: bat, extraType: s.wide ? 'wide' : null, extraRuns: s.wide ? 1 : 0, totalRuns: total,
      extras: { wides: s.wide ? 1 : 0, noBalls: 0, byes: 0, legByes: 0 },
      wicket: s.out ? { type: s.out, playerOut: s.by ?? 'Aarav Kulkarni', newBatter: 'Dev Malhotra' } : null,
      score: score(runs, legal, { wickets, striker: 'Aarav Kulkarni', nonStriker: 'Ishaan Rao' }), commentary: null, committedAt: 0,
    } satisfies BallDto;
  });
}

describe('one shared set of tokens', () => {
  it('colours, type sizes, radius and spacing come only from the theme; the defaults are reset', () => {
    for (const reset of ['--color-*: initial;', '--shadow-*: initial;', '--blur-*: initial;', '--radius-*: initial;', '--text-*: initial;', '--spacing: 0.25rem;']) expect(css).toContain(reset);
    for (const f of files) {
      const src = read(f);
      expect(src, `${f}: a one-off size`).not.toMatch(/\btext-\[\d+px\]/);
      expect(src, `${f}: a radius outside sm, md, full`).not.toMatch(/\brounded(-t|-b|-l|-r)?-(lg|xl|2xl|3xl|none)\b/);
      expect(src, `${f}: no shadows, glows, gradients or glass`).not.toMatch(/\b(shadow-|drop-shadow|blur|backdrop-|bg-gradient|bg-linear|from-|via-|to-\w+\/|ring-4)/);
      expect(src, `${f}: no hex colours`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      // a see-through surface is glass; a hover shade and the modal's dimmed backdrop are not
      expect(src.replace(/hover:bg-[a-z]+\/\d+/g, '').replace('absolute inset-0 bg-page/70', ''), `${f}: no see-through surfaces`).not.toMatch(/\bbg-(surface|raised|page)\/\d+/);
    }
  });

  it('one icon set (lucide outline)', () => {
    for (const f of files) {
      for (const m of read(f).matchAll(/from '([^']+)'/g)) expect(m[1], f).not.toMatch(/heroicons|react-icons|feather|phosphor|material/);
    }
  });

  // both themes: the same names, read from the dark :root block and the light override
  const block = (selector: string) => {
    const start = css.indexOf(`${selector} {`);
    return css.slice(start, css.indexOf('\n}', start));
  };
  const themes = { dark: block(':root'), light: block(':root[data-theme="light"]') };
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
  /** a colour at `alpha` over a background, as bg-wicket/12 paints it */
  const over = (c: string, bg: string, alpha: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * alpha + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('');

  for (const [name, text] of Object.entries(themes)) {
    const hex = (token: string) => {
      const v = text.match(new RegExp(`--${token}: (#[0-9A-Fa-f]{6});`))?.[1];
      expect(v, `${name}: --${token}`).toBeDefined();
      return v!;
    };
    it(`${name}: every text colour is at least 4.5:1 on every background, tint and hover shade`, () => {
      const backgrounds = ['bg-page', 'bg-surface', 'bg-raised'].map(hex);
      for (const t of ['text-primary', 'text-muted', 'accent-primary', 'state-warning', 'state-error', 'state-info', 'event-wicket', 'event-six', 'event-four']) {
        for (const bg of backgrounds) expect(ratio(hex(t), bg), `${t} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
      // event rows (hover is the strongest tint, 16%) and the Ask "not sure" card, on the surface
      const surface = hex('bg-surface');
      for (const [colour, alpha] of [['event-wicket', 0.16], ['event-six', 0.15], ['event-four', 0.15], ['state-warning', 0.1]] as const) {
        const tint = over(hex(colour), surface, alpha);
        for (const t of ['text-primary', 'text-muted', colour]) expect(ratio(hex(t), tint), `${t} on ${colour}/${alpha * 100}`).toBeGreaterThanOrEqual(4.5);
      }
      // the Live badge and the voice-on button: green on its own 12% tint, on page and surface
      for (const bg of [hex('bg-page'), surface]) expect(ratio(hex('accent-primary'), over(hex('accent-primary'), bg, 0.12)), 'Live badge').toBeGreaterThanOrEqual(4.5);
      // rows and menu items that hover to the line shade
      for (const t of ['text-primary', 'text-muted']) expect(ratio(hex(t), hex('border-default')), `${t} on hover`).toBeGreaterThanOrEqual(4.5);
      // text on the filled chips, badges and main buttons; disabled buttons use muted on raised (above)
      for (const fill of ['event-wicket', 'event-six', 'event-four', 'team-a', 'team-b']) expect(ratio(hex('text-on-fill'), hex(fill)), fill).toBeGreaterThanOrEqual(4.5);
      expect(ratio(hex('text-on-accent'), hex('accent-primary')), 'main button').toBeGreaterThanOrEqual(4.5);
      expect(ratio(hex('heart-icon'), hex('heart')), 'the heart').toBeGreaterThanOrEqual(4.5);
    });

    it(`${name}: control borders, the focus ring and icons are at least 3:1`, () => {
      for (const bg of ['bg-page', 'bg-surface', 'bg-raised'].map(hex)) {
        expect(ratio(hex('border-strong'), bg), 'input border').toBeGreaterThanOrEqual(3);
        expect(ratio(hex('focus-ring'), bg), 'focus ring').toBeGreaterThanOrEqual(3);
        // the smiley's icon on its soft pink tint, hovered (the strongest), over whatever is behind it
        expect(ratio(hex('heart-ink'), over(hex('heart'), bg, 0.25)), 'smiley').toBeGreaterThanOrEqual(3);
      }
      for (const bg of ['bg-page', 'bg-surface'].map(hex)) expect(ratio(hex('heart'), bg), 'the heart circle').toBeGreaterThanOrEqual(3);
    });
  }

  it('the two themes: the charcoal dark set and the given light set, with only token values changing', () => {
    expect(themes.dark).toContain('--bg-page: #0E0F11;');
    expect(themes.dark).toContain('color-scheme: dark;');
    for (const v of ['--bg-page: #F5F6F7;', '--bg-surface: #FFFFFF;', '--bg-raised: #ECEEF0;', '--text-primary: #15171A;', '--text-muted: #555D66;', '--border-default: #DDE0E4;', 'color-scheme: light;']) expect(themes.light).toContain(v);
    // every token the dark set defines, the light set redefines (none is left dark by accident),
    // except the layout values, which do not change
    const names = (t: string) => [...t.matchAll(/--([a-z-]+): #/g)].map((m) => m[1]);
    expect(names(themes.light).sort()).toEqual(names(themes.dark).sort());
    // no colour outside the two blocks
    const rest = css.replace(themes.dark, '').replace(themes.light, '');
    expect(rest).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it('green only for live, selected and main buttons', () => {
    const allowed = [
      /bg-accent (px-4 )?font-semibold text-on-accent|w-full rounded-md bg-accent/, // main buttons
      /focus:bg-accent/, // the skip link, a main action
      /pick-selected border-accent bg-accent/, // the selected range
      /\$\{base\} bg-accent\/12 text-accent/, // the Live badge
      /^\s*live: 'bg-accent\/12 text-accent',$/, // a live match on the home page
      /selected \? 'bg-accent'|selected \? 'text-accent'/, // the selected tab
      /enabled \? 'bg-accent\/12 text-accent'/, // the voice, switched on
      /text-sm text-accent">Listening/, // the mic, live
    ];
    for (const f of files) {
      read(f).split(/\r?\n/).forEach((line, i) => {
        if (!/\b(bg|text|border|ring|outline|fill)-accent\b/.test(line)) return;
        expect(allowed.some((a) => a.test(line)), `${f}:${i + 1} uses green: ${line.trim().slice(0, 120)}`).toBe(true);
      });
    }
  });
});

describe('player figures, only when exactly known', () => {
  it('adds up batters and bowlers from the innings\' first ball; a wide is not a ball faced; a run-out is not the bowler\'s', () => {
    const balls = innings([{ runs: 4 }, { wide: true }, { runs: 6 }, { runs: 0, out: 'runout' }, { runs: 1, by: 'Dev Malhotra', bowler: 'Kian Fernandes' }]);
    const f = inningsFigures(balls)!;
    expect(f.batters.get('Aarav Kulkarni')).toEqual({ runs: 10, balls: 3, fours: 1, sixes: 1 });
    expect(f.bowlers.get('Neel Bhatt')).toEqual({ legalBalls: 3, overs: '0.3', runs: 11, wickets: 0 });
    expect(f.bowlers.get('Kian Fernandes')).toEqual({ legalBalls: 1, overs: '0.1', runs: 1, wickets: 0 });
  });

  it('none at all when the start of the innings, or a ball in between, is not held', () => {
    const balls = innings([{ runs: 4 }, { runs: 6 }, { runs: 1 }]);
    expect(inningsFigures(balls.slice(1))).toBeNull();
    expect(inningsFigures([balls[0]!, balls[2]!])).not.toEqual(inningsFigures(balls)); // a gap: counted from after it only
    expect(inningsFigures([balls[0]!, balls[2]!])?.batters.get('Aarav Kulkarni')?.runs).not.toBe(11);
  });

  it('the scoreboard shows them only when exact', () => {
    const balls = innings([{ runs: 4 }, { runs: 6 }, { runs: 1 }]);
    const props = { title: 'Coastal Comets vs Highland Hawks', live: null, newestSeq: 0, connection: 'live' as const, confirmedAt: 0, offline: false };
    const known = renderToStaticMarkup(<ScoreHeader {...props} score={balls.at(-1)!.score} balls={balls} />);
    expect(known).toContain('11 <span class="text-muted">(3)</span>');
    expect(known).toContain('0/11 (0.3)');
    const partial = renderToStaticMarkup(<ScoreHeader {...props} score={balls.at(-1)!.score} balls={balls.slice(1)} />);
    expect(partial).not.toContain('(2)</span>');
    expect(partial).not.toMatch(/\d+\/\d+ \(\d\.\d\)/);
  });
});

describe('the score', () => {
  const props = { title: 'Coastal Comets vs Highland Hawks', balls: [], live: null, newestSeq: 0, connection: 'live' as const, confirmedAt: 0, offline: false };
  it('is the largest text: 40 px on a phone and 72 px on a wide screen, fixed-width digits; team initials in badges', () => {
    const out = renderToStaticMarkup(<ScoreHeader {...props} score={score(98, 60, { wickets: 1 })} />);
    expect(out).toMatch(/class="tabular text-score font-bold lg:text-hero" aria-label="98 runs for 1 wickets">98\/1</);
    expect(css).toContain('--text-score: 2.5rem;');
    expect(css).toContain('--text-hero: 4.5rem;');
    expect(css).toContain('.tabular { font-variant-numeric: tabular-nums; }');
    expect(out).toContain('>CC</span>');
    expect(out).toContain('>HH</span>');
    for (const f of files.filter((x) => !x.endsWith('ScoreHeader.tsx'))) expect(read(f), `${f}: only the score is that large`).not.toMatch(/\btext-(score|hero)\b/);
  });

  it('in a chase, "Need X from Y" is large', () => {
    const s = score(120, 100, { innings: 2, target: 150, required: { runsNeeded: 30, ballsLeft: 20, rate: 9 } });
    expect(renderToStaticMarkup(<ScoreHeader {...props} score={s} />)).toMatch(/class="tabular text-lg font-bold lg:mt-1 lg:text-2xl">Need 30 from 20 balls</);
  });
});

describe('the feed', () => {
  it('the latest ball is one large card at the top with its result, players and commentary', () => {
    const balls = innings([{ runs: 1 }, { runs: 6 }]);
    balls[1]!.commentary = { text: 'Neel Bhatt to Aarav Kulkarni, SIX! Score is 7/0.', source: 'ai' };
    const out = renderToStaticMarkup(<Feed balls={balls} newestSeq={0} />);
    const first = out.slice(out.indexOf('<li'), out.indexOf('</li>'));
    expect(first).toContain('data-latest');
    expect(first).toContain('id="ball-2"');
    expect(first).toContain('SIX');
    expect(first).toContain('Neel Bhatt to <span class="text-primary">Aarav Kulkarni</span>');
    expect(first).toContain('Neel Bhatt to Aarav Kulkarni, SIX!</p>'); // the line, without its score
  });

  it('dots and singles are small, quiet rows; fours, sixes and wickets bigger, in blue, amber and red', () => {
    const balls = innings([{ runs: 0 }, { runs: 1 }, { runs: 4 }, { runs: 6 }, { runs: 0, out: 'bowled' }, { runs: 1 }]);
    const out = renderToStaticMarkup(<Feed balls={balls} newestSeq={0} />);
    const row = (seq: number) => out.slice(out.indexOf(`id="ball-${seq}"`), out.indexOf('</li>', out.indexOf(`id="ball-${seq}"`)));
    for (const quiet of [1, 2]) { expect(row(quiet)).toContain('py-1.5'); expect(row(quiet)).toContain('h-7 min-w-7'); }
    expect(row(3)).toContain('bg-four/10'); expect(row(3)).toContain('bg-four text-on-fill'); expect(row(3)).toContain('h-10 min-w-10');
    expect(row(4)).toContain('bg-boundary/10'); expect(row(4)).toContain('bg-boundary text-on-fill');
    expect(row(5)).toContain('bg-wicket/12'); expect(row(5)).toContain('bg-wicket text-on-fill');
  });

  it('hides "score is 62/2" in the rows, without changing the stored line', () => {
    const s = { runs: 62, wickets: 2 };
    const cases: [string, string][] = [
      ['Neel Bhatt to Reyansh Iyer, FOUR runs, driven away. Score is 62/2.', 'Neel Bhatt to Reyansh Iyer, FOUR runs, driven away.'],
      ['Advait Sinha bowls, and it goes for four! The score is 62/2.', 'Advait Sinha bowls, and it goes for four!'],
      ['Shaurya Reddy starts the chase with a dot. 62/2.', 'Shaurya Reddy starts the chase with a dot.'],
      ['Neel Bhatt to Yash Banerjee, no run, score 62/2.', 'Neel Bhatt to Yash Banerjee, no run.'],
      ['Aditya Nair to Vivaan Saxena, no run, 62/2 after 13.2 overs.', 'Aditya Nair to Vivaan Saxena, no run.'],
      ['Omkar Hegde bowls to Rohan Pillai, who takes a single. Score: 62/2', 'Omkar Hegde bowls to Rohan Pillai, who takes a single.'],
      ['Samar Joshi to Reyansh Iyer, SIX! The score moves to 62/2.', 'Samar Joshi to Reyansh Iyer, SIX!'],
      ['A single, and the stand is worth 31/2 now.', 'A single, and the stand is worth 31/2 now.'], // another number: left alone
      ['Neel Bhatt to Aarav, 1 run, 162/2.', 'Neel Bhatt to Aarav, 1 run, 162/2.'], // not this score
    ];
    for (const [stored, shown] of cases) expect(withoutScore(stored, s), stored).toBe(shown);
    const ball = innings([{ runs: 1 }])[0]!;
    ball.commentary = { text: 'Neel Bhatt to Aarav Kulkarni, one run. Score is 1/0.', source: 'ai' };
    const before = ball.commentary.text;
    renderToStaticMarkup(<Feed balls={[ball]} newestSeq={0} />);
    expect(ball.commentary.text).toBe(before);
  });
});

describe('the layout', () => {
  const screen = read('screens/MatchScreen.tsx');
  const app = read('App.tsx');
  it('wide: the page never scrolls; the feed and the side panel each scroll on their own and never hand the scroll on', () => {
    expect(app).toContain('lg:relative lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden');
    expect(screen).toContain('<div className="lg:scroll-own lg:min-h-0 lg:flex-1" data-scroll="feed">');
    expect(screen).toMatch(/panel === 'chat' \|\| panel === 'ask' \? 'lg:flex lg:flex-col' : 'lg:scroll-own'/);
    expect(read('components/ChatPanel.tsx')).toContain('lg:scroll-own lg:min-h-0 lg:flex-1 lg:pb-0" data-scroll="chat"');
    expect(read('components/AskPanel.tsx')).toContain('lg:scroll-own lg:min-h-0 lg:flex-1 lg:pb-3" data-scroll="ask"');
    // the feed, a 72 px lane for the heart, then the side panel
    expect(css).toContain('--lane-w: 4.5rem;');
    expect(screen).toContain('lg:grid-cols-[minmax(0,1fr)_var(--lane-w)_var(--side-w)]');
    expect(screen).toContain('lg:col-start-3');
    expect(css).toContain('@utility scroll-own { overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }');
  });

  it('one side panel with tabs for Predict, Chat, Ask and Board; on a phone the tabs are at the bottom', () => {
    expect(screen).toMatch(/\{ key: 'predict', label: 'Predict'[\s\S]*\{ key: 'chat', label: 'Chat'[\s\S]*\{ key: 'ask', label: 'Ask'[\s\S]*\{ key: 'board', label: 'Board'/);
    expect(screen).toContain('fixed inset-x-0 bottom-0 z-30');
    expect(screen).toContain('const panel: PanelKey | null = wide ? side : tab === \'feed\' ? null : tab;'); // mounted once
  });

  it('touch targets are at least 44 px', () => {
    expect(read('components/Tabs.tsx')).toContain('min-h-12');
    expect(read('components/VoiceToggle.tsx')).toContain('min-h-11 min-w-11');
    // the voice pill matches the Live badge's height (same padding and text size) inside its 44 px tap area
    expect(read('components/VoiceToggle.tsx')).toContain('inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium');
    expect(read('components/StatusBadge.tsx')).toContain("const base = 'inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium';");
    for (const f of files) {
      for (const m of read(f).matchAll(/<button[^>]*className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
        const cls = m[1] ?? m[2] ?? '';
        if (/sr-only|absolute inset-0/.test(cls)) continue; // the skip link and the sheet backdrop
        expect(cls, `${f}: ${cls.slice(0, 80)}`).toMatch(/\b(min-h-1[1-9]|h-1[1-9]|min-h-16|h-14)\b/);
      }
    }
  });
});
