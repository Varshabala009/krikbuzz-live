// The first moderation check: abuse in English, and Hindi and Tamil written in English
// letters. Matched after normalising (lower case, look-alike digits and symbols mapped to
// letters, repeated letters collapsed, spaced-out letters joined), so "F.U.C.K", "fuuuck"
// and "fvck" are caught. The model catches what a list cannot (context, new spellings).

/** Blocked if a word starts with one of these (so plurals and -ing forms are caught). */
const PREFIX = [
  // English
  'fuck', 'fuk', 'fck', 'fvck', 'phuck', 'shit', 'bitch', 'biatch', 'bastard', 'asshole', 'arsehole', 'cunt', 'dickhead',
  'slut', 'whore', 'retard', 'wanker', 'twat', 'motherfuck', 'nigger', 'nigga', 'faggot', 'douchebag', 'jackass',
  // Hindi / Urdu in English letters
  'chutiya', 'chutia', 'chootiya', 'madarchod', 'maderchod', 'madharchod', 'behenchod', 'bhenchod', 'bhanchod', 'behnchod',
  'bhosdi', 'bhosad', 'gandu', 'gaandu', 'harami', 'haramkhor', 'kamina', 'kamine', 'lavde', 'lavda', 'lawda', 'jhaatu',
  // Tamil in English letters
  'pundai', 'punda', 'thevidiya', 'thevdiya', 'thevudiya', 'oombu', 'ommala',
];

/**
 * Blocked only as a whole word: short or common enough that a prefix would hit clean words
 * (lauda: laudable). Words that collapse onto clean ones (koothi onto kothi, a house) are left
 * to the model.
 */
const EXACT = ['dick', 'prick', 'fag', 'bsdk', 'randi', 'lund', 'kutte', 'kuttiya', 'lauda', 'otha', 'kys', 'stfu'];

/** Threats and self-harm baiting, matched on the normalised text. */
const PHRASES = [
  /\b(kill|murder|shoot|stab|rape|hang|beat)\s+(you|u|him|her|them|ur|your|ya)\b/,
  /\b(i ?ll|i will|gonna|going to|will)\s+(kill|hurt|find|rape|stab)\b/,
  /\b(go|pls|please)\s+die\b/,
  /\bkill\s+(yourself|urself|yourselves)\b/,
];

const LOOKALIKE: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '€': 'e' };

const collapse = (s: string) => s.replace(/(.)\1+/g, '$1');

/** Lower case, look-alikes mapped, spaced letters joined; repeated letters kept. */
function words(text: string): string[] {
  const lowered = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/['’]/g, '') // i'll -> ill, don't -> dont
    .replace(/[!|](?=[a-z])/g, 'i'); // b!tch, but not a trailing "!"
  const mapped = [...lowered].map((c) => LOOKALIKE[c] ?? c).join('');
  const raw = mapped.split(/[^a-z]+/).filter(Boolean);
  // join runs of single letters: "f u c k" and "f.u.c.k" become "fuck"
  const out: string[] = [];
  let run = '';
  for (const w of raw) {
    if (w.length === 1) {
      run += w;
      continue;
    }
    if (run) out.push(run);
    run = '';
    out.push(w);
  }
  if (run) out.push(run);
  return out;
}

/** The words of a message, normalised, with repeated letters collapsed. Exported for tests. */
export function normalisedWords(text: string): string[] {
  return words(text).map(collapse);
}

const PREFIX_C = PREFIX.map(collapse);
const EXACT_C = new Set(EXACT.map(collapse));

/** true if the word list blocks the message. No model call is made for these. */
export function blockedByWordList(text: string): boolean {
  const plain = words(text);
  if (plain.map(collapse).some((w) => EXACT_C.has(w) || PREFIX_C.some((p) => w.startsWith(p)))) return true;
  // threats are matched before collapsing, so "kill" stays "kill"
  const sentence = plain.join(' ');
  return PHRASES.some((re) => re.test(sentence));
}
