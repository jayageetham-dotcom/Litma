/**
 * What the spelling check knows about words beyond the dictionary (owner, 29 Nov: "you don't have to
 * show an underline for that word as it exists. Comparing the words in dictionary won't solve
 * compound words. People also make typos too.").
 *
 * - Common words (the most used forms of /dict/manglish-words.txt): a word that is itself common is
 *   fine, and an unknown word is only asked about ("Check spelling?") when it sits one small edit
 *   from a common word, with that word as the fix. An unknown word with nothing that close is left
 *   alone: it is most likely a name, a dialect or community word, or a long compound.
 * - smallEdit: one letter or sign changed, added, left out or swapped with its neighbour, or a
 *   doubled letter or conjunct half (്ക) added or left out.
 * - Compounds: a word that splits into two or three known parts, with the usual sandhi joins
 *   (മരം + കൊമ്പ് → മരക്കൊമ്പ്, കണ്ണ് + ഇല → കണ്ണില, മരം + ഇല → മരമില, a chillu before a vowel).
 * - Learned words: words the writer uses in at least two of their other works, or three times
 *   across them, count as known (built on the device from text the app already has).
 *
 * Dependency-free (sibling imports only); the phone app ports it in lib/data/spell_words.dart with
 * the same cases (test/spell_words_vectors.json, made by npm run mobile:assets).
 */

/** How many of the most used forms count as common (anchors for typos, and known themselves). */
export const COMMON_TOP = 30000;
/** A word in at least this many of the writer's other works counts as theirs… */
export const LEARN_WORKS = 2;
/** …or used at least this many times across them. */
export const LEARN_TIMES = 3;
/** The writer's own words kept with the account (preferences.myWords). */
export const MY_WORDS_MAX = 2000;

const VIRAMA = "്";
const CONSONANT = /[ക-ഺ]/;
/** Letters that start an akshara: vowels, consonants not joined to the one before, chillus. */
const STARTS = /[അ-ഔക-ഺൔ-ൖൟ-ൡൺ-ൿ]/;
const SIGN_OF: Record<string, string> = { "ാ": "ആ", "ി": "ഇ", "ീ": "ഈ", "ു": "ഉ", "ൂ": "ഊ", "ൃ": "ഋ", "െ": "എ", "േ": "ഏ", "ൈ": "ഐ", "ൊ": "ഒ", "ോ": "ഓ", "ൗ": "ഔ", "ൌ": "ഔ" };
const CHILLU: Record<string, string> = { "ന": "ൻ", "ണ": "ൺ", "ര": "ർ", "ല": "ൽ", "ള": "ൾ" };
const DOUBLING = new Set(["ക", "ച", "ട", "ത", "പ"]);

/** Joiners never change a word's spelling here. */
export const plainWord = (w: string) => w.replace(/[‌‍]/g, "");

/** Aksharas in a word (consonant clusters count once). */
export function aksharaCount(word: string): number {
  const ch = [...word];
  let n = 0;
  for (let i = 0; i < ch.length; i++) if (STARTS.test(ch[i]) && !(CONSONANT.test(ch[i]) && ch[i - 1] === VIRAMA)) n++;
  return n;
}

/**
 * One small edit apart: one code point changed, added or left out, two neighbours swapped, or a
 * "്X" pair added or left out (a doubled letter or the second half of a conjunct: പറഞു / പറഞ്ഞു).
 */
export function smallEdit(a: string, b: string): boolean {
  if (a === b) return false;
  const x = [...a];
  const y = [...b];
  if (Math.abs(x.length - y.length) > 2) return false;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let j = 0;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  const dx = x.slice(i, x.length - j);
  const dy = y.slice(i, y.length - j);
  // a doubled letter: the differing part sits between an equal prefix and suffix, so the "്X" pair
  // may be found anywhere next to the letter it doubles (ക്ക: prefix ends with ക or suffix starts with ്)
  const pair = (d: string[]) => d.length === 2 && ((d[0] === VIRAMA && CONSONANT.test(d[1])) || (CONSONANT.test(d[0]) && d[1] === VIRAMA));
  if (dx.length + dy.length === 1) return true; // one added or left out
  if (dx.length === 1 && dy.length === 1) return true; // one changed
  if (dx.length === 2 && dy.length === 2 && dx[0] === dy[1] && dx[1] === dy[0]) return true; // swapped
  if ((dx.length === 0 && pair(dy)) || (dy.length === 0 && pair(dx))) return true;
  return false;
}

/** The forms a word takes with one code point, or one "്X" / "X്" pair, left out. */
function deletions(w: string): string[] {
  const ch = [...w];
  const out = new Set<string>();
  for (let i = 0; i < ch.length; i++) {
    out.add([...ch.slice(0, i), ...ch.slice(i + 1)].join(""));
    if (i + 1 < ch.length && ((ch[i] === VIRAMA && CONSONANT.test(ch[i + 1])) || (CONSONANT.test(ch[i]) && ch[i + 1] === VIRAMA))) out.add([...ch.slice(0, i), ...ch.slice(i + 2)].join(""));
  }
  out.delete(w);
  return [...out];
}

/**
 * A word that is itself in the list (used, but less than the common words) is only asked about when
 * the fix is this many times higher in the list: ജനീവ, ഹകീം are real words that happen to sit one
 * letter from a common one, while a slip like സൈനീക is far rarer than സൈനിക.
 */
export const LISTED_RATIO = 60;

export interface CommonWords {
  /** Place in the whole list (0 = most used), or -1 when the word isn't listed at all. */
  rank(word: string): number;
  /** Among the COMMON_TOP most used words. */
  isCommon(word: string): boolean;
  /** Common words one small edit from `word`, most used first. */
  near(word: string, max?: number): string[];
}

/**
 * Common words from a word list (most used first). The neighbour index (deletions of each word) is
 * built the first time `near` is asked, so loading costs nothing until a word needs it.
 */
export function createCommonWords(list: string[], top = COMMON_TOP): CommonWords {
  const ranks = new Map<string, number>();
  const words: string[] = [];
  for (const raw of list) {
    const w = plainWord(raw.trim());
    if (!w || !/^[\u0D00-\u0D7F]+$/.test(w) || ranks.has(w)) continue;
    ranks.set(w, ranks.size);
    if (words.length < top) words.push(w);
  }
  let index: Map<string, number[]> | null = null;
  const build = () => {
    const idx = new Map<string, number[]>();
    words.forEach((w, n) => {
      if ([...w].length < 3) return;
      for (const d of deletions(w)) {
        const b = idx.get(d);
        if (b) b.push(n);
        else idx.set(d, [n]);
      }
    });
    return idx;
  };
  return {
    rank: (w) => ranks.get(plainWord(w)) ?? -1,
    isCommon: (w) => (ranks.get(plainWord(w)) ?? top) < top,
    near(word, max = 4) {
      const w = plainWord(word);
      if ([...w].length < 3) return [];
      index ??= build();
      const found = new Set<number>();
      const add = (n: number | undefined) => n !== undefined && found.add(n);
      for (const n of index.get(w) ?? []) add(n); // the common word has one more
      for (const d of deletions(w)) {
        const r = ranks.get(d);
        if (r !== undefined && r < top) add(r); // the common word has one less
        for (const n of index.get(d) ?? []) add(n); // one changed or swapped
      }
      return [...found]
        .sort((a, b) => a - b)
        .map((n) => words[n])
        .filter((c) => c !== w && smallEdit(w, c))
        .slice(0, max);
    },
  };
}

/**
 * Words the writer uses in at least LEARN_WORKS of the given texts (their other works), or at least
 * LEARN_TIMES times across them. Short words (one akshara) are left out.
 */
export function learnWords(texts: string[]): Set<string> {
  const works = new Map<string, number>();
  const times = new Map<string, number>();
  for (const t of texts) {
    const seen = new Set<string>();
    for (const m of (t ?? "").matchAll(/[ഀ-ൿ‌‍]+/g)) {
      const w = plainWord(m[0]);
      if (aksharaCount(w) < 2) continue;
      times.set(w, (times.get(w) ?? 0) + 1);
      if (!seen.has(w)) {
        seen.add(w);
        works.set(w, (works.get(w) ?? 0) + 1);
      }
    }
  }
  const out = new Set<string>();
  for (const [w, n] of times) if (n >= LEARN_TIMES || (works.get(w) ?? 0) >= LEARN_WORKS) out.add(w);
  return out;
}

/** The writer's own words merged and capped (newest kept), for preferences.myWords. */
export function mergeMyWords(...lists: (string[] | undefined | null)[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const l of lists) for (const raw of l ?? []) {
    const w = typeof raw === "string" ? plainWord(raw.trim()) : "";
    if (!w || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out.slice(-MY_WORDS_MAX);
}

/**
 * The ways a word may split into a left part and the rest, with the parts as they are written alone:
 * a plain join, a doubled first letter after ം or a vowel (മരക്കൊമ്പ് = മരം + കൊമ്പ്, കുട്ടിക്കഥ),
 * and a vowel sign that was the next word's first vowel (കണ്ണില = കണ്ണ് + ഇല, മരമില = മരം + ഇല,
 * അവനില്ല = അവൻ + ഇല്ല, a glide യ/വ before it dropped).
 */
export function compoundSplits(word: string): [string[], string][] {
  // a vowel that joined the left part's last consonant: the right part needs three aksharas, or
  // slips of one vowel sign read as joins (അവരൂടെ as അവർ + ഊടെ, നടത്തീയ as നടത്ത് + ഈയ)
  const ch = [...word];
  const out: [string[], string][] = [];
  for (let i = 2; i < ch.length - 1; i++) {
    const L = ch.slice(0, i).join("");
    const R = ch.slice(i).join("");
    const r0 = ch[i];
    const prev = ch[i - 1];
    if (SIGN_OF[r0]) {
      // the right part began with a vowel that joined the left part's last consonant
      const right = SIGN_OF[r0] + ch.slice(i + 1).join("");
      if (aksharaCount(right) < 3) continue;
      const lefts = [L + VIRAMA];
      if (prev === "മ") lefts.push(ch.slice(0, i - 1).join("") + "ം");
      if (CHILLU[prev]) lefts.push(ch.slice(0, i - 1).join("") + CHILLU[prev]);
      if ((prev === "യ" || prev === "വ") && i > 2) lefts.push(ch.slice(0, i - 1).join(""));
      out.push([lefts, right]);
      continue;
    }
    // only between aksharas: never before a sign, virama or a consonant joined by a virama
    if (/[ാ-്ൗംഃ‌‍]/.test(r0) || prev === VIRAMA) continue;
    out.push([[L, L + "ം"], R]); // ജലം + ജീവി → ജലജീവി
    // a doubled first letter: കൊമ്പ് written ക്കൊമ്പ് after the join
    if (DOUBLING.has(r0) && ch[i + 1] === VIRAMA && ch[i + 2] === r0) out.push([[L, L + "ം"], ch.slice(i + 2).join("")]);
  }
  return out;
}

/**
 * Whether a word is two or three known parts joined (each part at least two aksharas and three letters). `known`
 * answers for a part written alone; the last part may also carry endings (`knownLast`).
 */
export async function isCompound(word: string, known: (w: string) => boolean | Promise<boolean>, knownLast: (w: string) => boolean | Promise<boolean> = known, depth = 2): Promise<boolean> {
  // parts of two aksharas and three letters at least: shorter ones (അവ, നട) make almost any slip
  // look like a join
  const big = (p: string) => aksharaCount(p) >= 2 && [...p].length >= 3;
  for (const [lefts, right] of compoundSplits(word)) {
    if (!big(right)) continue;
    let left = false;
    for (const l of lefts)
      if (big(l) && (await known(l))) {
        left = true;
        break;
      }
    if (!left) continue;
    if (await knownLast(right)) return true;
    if (depth > 1 && aksharaCount(right) >= 4 && (await isCompound(right, known, knownLast, depth - 1))) return true;
  }
  return false;
}
