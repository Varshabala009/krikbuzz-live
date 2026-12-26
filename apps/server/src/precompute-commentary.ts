import { renameSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { ProviderHttpError, withTimeout } from './ai/adapter.js';
import { readLinesFile, batchRequest, LINES_FILE, parseBatch, scriptBallDto, ballHash, ballFacts } from './ai/precomputed.js';
import type { LinesFileData } from './ai/precomputed.js';
import { geminiProvider } from './ai/providers.js';
import { generateScript } from './sim/index.js';

// Writes AI commentary in advance for fixed seeded matches (see ai/precomputed.ts):
//   npm run commentary:precompute -- --matches 3 --max-calls 20
// Paced for the free tier, saved after every call, and resumable: a rerun only asks for the
// lines still missing. Stops cleanly on a daily-quota 429 and after --max-calls, so quota is
// left for chat moderation and Ask. The API key is read from env and never printed.

/** The matches the server may play with saved lines. Order matters: --matches N takes the first N. */
export const FIXED_SEEDS = [11, 23, 37, 41, 59, 67, 73, 89, 97, 103, 113, 127] as const;

const { values: args } = parseArgs({
  options: {
    matches: { type: 'string', default: '3' },
    'max-calls': { type: 'string', default: '30' },
    batch: { type: 'string', default: '25' },
    'retry-batch': { type: 'string', default: '8' },
    'interval-ms': { type: 'string', default: '8000' },
    samples: { type: 'string', default: '10' },
  },
});
const matches = Math.min(FIXED_SEEDS.length, Number(args.matches));
const maxCalls = Number(args['max-calls']);
const batchSize = Number(args.batch);
const retryBatch = Number(args['retry-batch']);
const intervalMs = Number(args['interval-ms']);
const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error('GEMINI_API_KEY is not set');
  process.exit(1);
}

// the last 429's body, to tell a per-minute limit from the daily quota
let last429 = '';
const provider = geminiProvider(key, model, async (url, init) => {
  const res = await fetch(url, init);
  if (res.status === 429) last429 = await res.clone().text();
  return res;
});

const data: LinesFileData = readLinesFile();
const save = () => {
  const tmp = `${LINES_FILE}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 1)}\n`);
  renameSync(tmp, LINES_FILE);
};

let calls = 0;
let lastCallAt = 0;
let rejected = 0;
class Stop extends Error {}

/** One paced model call for these items; saves every line that passes. Returns the indices that failed. */
async function ask(seed: number, items: { i: number; ball: ReturnType<typeof scriptBallDto> }[]): Promise<number[]> {
  for (let attempt = 0; ; attempt++) {
    if (calls >= maxCalls) throw new Stop(`stopped after --max-calls ${maxCalls}, leaving quota for chat and Ask`);
    const wait = lastCallAt + intervalMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCallAt = Date.now();
    calls++;
    const result = await withTimeout((signal) => provider.complete(batchRequest(items), signal), 60_000);
    if (result.ok) {
      const seedData = data.seeds[String(seed)]!;
      const failed: number[] = [];
      for (const [i, line] of parseBatch(result.value, items)) {
        const ball = items.find((x) => x.i === i)!.ball;
        if (line) seedData.lines[String(i)] = { hash: ballHash(ball), line, model };
        else failed.push(i);
      }
      rejected += failed.length;
      save();
      return failed;
    }
    const err = result.error;
    if (err instanceof ProviderHttpError && err.status === 429) {
      if (/per ?day|daily/i.test(last429)) throw new Stop('the daily quota is used up (429); rerun tomorrow to continue');
      if (attempt === 0) {
        const ms = err.retryAfterMs ?? 60_000;
        console.log(`  429 (per-minute limit): waiting ${Math.round(ms / 1000)} s, then retrying once`);
        await new Promise((r) => setTimeout(r, ms));
        continue;
      }
      throw new Stop('rate-limited twice in a row (429); stopping');
    }
    // 5xx (often 503, "model overloaded") is usually brief: wait and retry once
    if (err instanceof ProviderHttpError && err.status >= 500 && attempt === 0) {
      console.log(`  HTTP ${err.status}: waiting 20 s, then retrying once`);
      await new Promise((r) => setTimeout(r, 20_000));
      continue;
    }
    console.log(`  call failed: ${result.reason}; these ${items.length} balls stay missing`);
    return items.map((x) => x.i);
  }
}

const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, k) => xs.slice(k * n, k * n + n));

let stopReason = 'done';
try {
  for (const seed of FIXED_SEEDS.slice(0, matches)) {
    const script = generateScript(seed);
    const balls = script.entries.map((e) => ({ i: e.index, ball: scriptBallDto(seed, e) }));
    const seedData = (data.seeds[String(seed)] ??= { model, balls: balls.length, lines: {} });
    seedData.balls = balls.length;
    // a saved line whose ball no longer matches (changed engine or script) is dropped and redone
    for (const [i, l] of Object.entries(seedData.lines)) if (l.hash !== ballHash(balls[Number(i)]!.ball)) delete seedData.lines[i];
    const missing = balls.filter((b) => !seedData.lines[String(b.i)]);
    console.log(`seed ${seed}: ${balls.length} balls, ${missing.length} without a line`);
    for (const chunk of chunks(missing, batchSize)) {
      const failed = await ask(seed, chunk);
      // retry the failures once, in smaller batches
      for (const retry of chunks(chunk.filter((b) => failed.includes(b.i)), retryBatch)) await ask(seed, retry);
    }
  }
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  stopReason = error.message;
}
save();

const summary = Object.entries(data.seeds).map(([seed, s]) => ({ seed: Number(seed), lines: Object.keys(s.lines).length, balls: s.balls }));
console.log(`\n${stopReason}. Model calls this run: ${calls}; lines rejected by the checks this run: ${rejected}.`);
for (const s of summary) console.log(`seed ${s.seed}: ${s.lines}/${s.balls}${s.lines === s.balls ? ' (fully covered)' : ` (${s.balls - s.lines} missing)`}`);
console.log(`fully covered: ${summary.filter((s) => s.lines === s.balls).length} matches; saved lines: ${summary.reduce((n, s) => n + s.lines, 0)}`);

const samples = Number(args.samples);
if (samples > 0) {
  console.log('\nsamples:');
  const all = summary.flatMap((s) => {
    const script = generateScript(s.seed);
    return Object.entries(data.seeds[String(s.seed)]!.lines).map(([i, l]) => ({ seed: s.seed, i: Number(i), line: l.line, facts: ballFacts(scriptBallDto(s.seed, script.entries[Number(i)]!)) }));
  });
  const step = Math.max(1, Math.floor(all.length / samples));
  for (const x of all.filter((_, k) => k % step === 0).slice(0, samples)) console.log(`seed ${x.seed} #${x.i} ${JSON.stringify(x.facts)}\n   -> ${x.line}`);
}
