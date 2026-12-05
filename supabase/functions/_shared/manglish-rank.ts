/**
 * Ranked offline Manglish suggestions: which real Malayalam words a Manglish word stands for.
 *
 * manglish.ts spells letter by letter, so on its own "enthaanu" becomes എന്താനു. This module adds
 * a word list (most used first, one word per line; built by scripts/build-manglish-words.mjs) and
 * finds the words that sound like what was typed:
 *
 * - Every word gets a loose sound skeleton (ന/ണ, ല/ള, ര/റ, ത/ട/ദ, long and short vowels, doubled
 *   letters and a final u or ് fall together), indexed by its consonant outline.
 * - The Manglish word gives a few skeletons of its own (ee may be ഈ or ഏ, an English c before e/i is s…).
 * - Words in the same outline are scored by how close their skeleton is, how close they are to the
 *   plain letter reading, the vowel lengths the writer typed, and how common they are.
 *
 * Writers invent words, so nothing is forced: when no real word fits closely the plain reading
 * leads, and it always stays in the first six. Capitals, ~ and _ (spelling exactly), Litma's own
 * fixed words (COMMON), pieces of words and anything with digits or punctuation keep today's
 * suggestions. Online, Google's list still comes first (mergeOnline); this is the offline list.
 *
 * Phone app: lib/core/manglish_rank.dart must give the same answers (test/manglish_rank_vectors.json).
 */
import { COMMON, exactReading, foldCaps, manglishCandidates, manglishWord } from "./manglish.ts";

// ---------------------------------------------------------------- sound skeleton

const VIRAMA = "്";
const SIGN: Record<string, string> = {
  "ാ": "a", "ി": "i", "ീ": "i", "ു": "u", "ൂ": "u", "ൃ": "ri", "െ": "e", "േ": "e",
  "ൈ": "ai", "ൊ": "o", "ോ": "o", "ൌ": "au", "ൗ": "au",
};
const IND: Record<string, string> = {
  "അ": "a", "ആ": "a", "ഇ": "i", "ഈ": "i", "ഉ": "u", "ഊ": "u", "ഋ": "ri", "എ": "e", "ഏ": "e",
  "ഐ": "ai", "ഒ": "o", "ഓ": "o", "ഔ": "au",
};
const CONS: Record<string, string> = {
  "ക": "k", "ഖ": "k", "ഗ": "g", "ഘ": "g", "ങ": "n",
  "ച": "c", "ഛ": "c", "ജ": "j", "ഝ": "j", "ഞ": "J",
  "ട": "t", "ഠ": "t", "ഡ": "t", "ഢ": "t", "ണ": "n",
  "ത": "t", "ഥ": "t", "ദ": "t", "ധ": "t", "ന": "n",
  "പ": "p", "ഫ": "p", "ബ": "b", "ഭ": "b", "മ": "m",
  "യ": "y", "ര": "r", "റ": "r", "ല": "l", "ള": "l", "വ": "v",
  "ശ": "s", "ഷ": "s", "സ": "s", "ഹ": "h", "ഴ": "z",
};
const CHILLU: Record<string, string> = {
  "ൻ": "n", "ൺ": "n", "ൽ": "l", "ൾ": "l", "ർ": "r", "ൿ": "k", "ൔ": "m", "ൕ": "y", "ൖ": "z", "ം": "m", "ഃ": "h",
};

function squeeze(s: string): string {
  return s
    .replace(/(.)\1+/g, "$1") // doubled letters
    .replace(/[nm](?=[^aeiouyJ])/g, "n") // ം, n or m before a consonant
    .replace(/(?<=[ie])y(?=[aeiou])/g, "") // glide: koriyan = korean
    .replace(/(?<=[^aeiou])u$/, ""); // a final u or half-u
}

/** Sound skeleton of a word in Malayalam script. */
export function scriptKey(word: string): string {
  const ch = [...word.replace(/[‌‍]/g, "")];
  let out = "";
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (CONS[c]) {
      let k = CONS[c];
      const prev = ch[i - 1], prev2 = ch[i - 2];
      // ന്റ and റ്റ are typed nt and tt
      if (c === "റ" && prev === VIRAMA && (prev2 === "ന" || prev2 === "റ")) k = "t";
      if (c === "റ" && ch[i + 1] === VIRAMA && ch[i + 2] === "റ") k = "t";
      // ങ്ങ is typed ng
      if (c === "ങ" && ch[i + 1] === VIRAMA && ch[i + 2] === "ങ") {
        out += "ng";
        i += 2;
        continue;
      }
      // ജ്ഞ is typed jn, ഞ്ച nch
      if (c === "ഞ" && prev === VIRAMA && prev2 === "ജ") k = "n";
      if (c === "ഞ" && ch[i + 1] === VIRAMA && ch[i + 2] === "ച") k = "n";
      out += k;
      const nx = ch[i + 1];
      if (nx === VIRAMA) {
        i++;
        continue;
      }
      if (nx && SIGN[nx]) {
        out += SIGN[nx];
        i++;
        continue;
      }
      out += "a";
      continue;
    }
    if (IND[c]) out += IND[c];
    else if (CHILLU[c]) out += CHILLU[c];
    else if (SIGN[c]) out += SIGN[c];
  }
  return squeeze(out);
}

/** Consonant outline of a skeleton: the index key (vowels are scored, not matched). */
export function outline(skel: string): string {
  return skel.replace(/[aeiouy]/g, "").replace(/g/g, "k").replace(/b/g, "p").replace(/z/g, "r");
}

// Manglish → skeleton. First match wins, so longer keys come first; some spellings branch.
const LAT: [string, string[]][] = [
  ["chh", ["c"]], ["ksh", ["ks"]], ["nch", ["nc"]], ["nth", ["nt"]],
  ["ng", ["ng", "n"]], ["nk", ["nk"]], ["nj", ["J", "nc", "Jj"]], ["ny", ["J", "ny"]], ["cch", ["c"]],
  ["th", ["t"]], ["dh", ["t"]], ["kh", ["k"]], ["gh", ["g"]], ["ch", ["c"]], ["jh", ["j"]],
  ["sh", ["s"]], ["zh", ["z"]], ["ph", ["p"]], ["bh", ["b"]],
  ["aa", ["a"]], ["ee", ["i", "e"]], ["ii", ["i"]], ["oo", ["u", "o"]], ["uu", ["u"]],
  ["ae", ["e"]], ["ai", ["ai"]], ["ei", ["ai"]], ["ou", ["au"]], ["au", ["au", "o"]], ["oa", ["o"]],
  ["x", ["ks"]], ["q", ["k"]], ["f", ["p"]], ["w", ["v"]], ["z", ["s", "z"]], ["d", ["t"]],
  ["a", ["a"]], ["e", ["e"]], ["i", ["i"]], ["o", ["o"]], ["u", ["u"]],
  ["k", ["k"]], ["g", ["g"]], ["c", ["c", "k"]], ["j", ["j"]], ["t", ["t"]], ["n", ["n"]],
  ["p", ["p"]], ["b", ["b"]], ["m", ["m"]], ["y", ["y"]], ["Y", ["y", "i"]], ["r", ["r"]], ["l", ["l"]],
  ["v", ["v"]], ["s", ["s"]], ["h", ["h"]],
];

/** The skeletons a Manglish word may stand for (a handful at most). */
export function latinKeys(word: string, limit = 16): string[] {
  const w = word
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/c[ck](?!h)/g, "k")
    .replace(/c(?=[eiy])/g, "s") // English: officer, license, cylinder
    .replace(/tion/g, "shan")
    .replace(/(?<=[^aeiou][^aeiou]?)e$/, "") // a silent final e: license
    // y before a consonant or at the end: the consonant യ് (പെയ്തു, നായ്) or the vowel of ai (മൈ)
    .replace(/y(?![aeiou])/g, "Y");
  let acc = [""];
  let i = 0;
  while (i < w.length) {
    const hit = LAT.find(([k]) => w.startsWith(k, i));
    if (!hit) {
      i++;
      continue;
    }
    // a stray h after a consonant (krishhna) adds nothing
    if (hit[0] === "h" && i > 0 && !/[aeiou]/.test(w[i - 1])) {
      i++;
      continue;
    }
    const next: string[] = [];
    for (const a of acc) for (const v of hit[1]) next.push(a + v);
    acc = next.slice(0, limit);
    i += hit[0].length;
  }
  return [...new Set(acc.map(squeeze))];
}

const LONG = new Set(["ാ", "ീ", "ൂ", "േ", "ോ", "ആ", "ഈ", "ഊ", "ഏ", "ഓ", "ൈ", "ൗ", "ൌ", "ഐ", "ഔ"]);
const SHORT = new Set(["ി", "ു", "െ", "ൊ", "ൃ", "അ", "ഇ", "ഉ", "എ", "ഒ", "ഋ"]);

/** Vowel lengths written in a word (S short, L long), e.g. താരാ → "SL"; a final short one is left out. */
export function scriptLengths(word: string): string {
  const ch = [...word];
  let out = "";
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (LONG.has(c)) out += "L";
    else if (SHORT.has(c)) out += "S";
    else if (CONS[c]) {
      const nx = ch[i + 1];
      if (!nx || (!LONG.has(nx) && !SHORT.has(nx) && nx !== VIRAMA)) out += "S"; // the inherent a
    }
  }
  return out.replace(/S$/, "");
}

/** Vowel lengths the writer typed (aa, ee, oo… are long). */
export function latinLengths(word: string): string {
  const groups = word.toLowerCase().match(/[aeiou]+/g) ?? [];
  const out = groups.map((g) => (g.length > 1 && !/^(ai|au|ou|ei|ia|io|iu|ua|ue|ui|eo|ea|oe)$/.test(g) ? "L" : "S")).join("");
  return out.replace(/S$/, "");
}

// ---------------------------------------------------------------- distances

const VOW = new Set(["a", "e", "i", "o", "u"]);
const NEAR = new Set(["kg", "gk", "pb", "bp", "cj", "jc", "nJ", "Jn"]);
const cost = (c: string) => (VOW.has(c) ? 0.5 : 1);

/** Edit distance between skeletons: a vowel slip costs half a consonant slip. */
function skelDist(a: string, b: string): number {
  const n = b.length;
  let prev: number[] = [0];
  for (let j = 1; j <= n; j++) prev[j] = prev[j - 1] + cost(b[j - 1]);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [prev[0] + cost(a[i - 1])];
    for (let j = 1; j <= n; j++) {
      const x = a[i - 1], y = b[j - 1];
      const sub = x === y ? 0 : (VOW.has(x) && VOW.has(y)) || NEAR.has(x + y) ? 0.5 : 1;
      cur[j] = Math.min(prev[j - 1] + sub, prev[j] + cost(x), cur[j - 1] + cost(y));
    }
    prev = cur;
  }
  return prev[n];
}

/** Plain edit distance on characters. */
function lev(a: string, b: string): number {
  const A = [...a], B = [...b];
  let prev = B.map((_, j) => j + 1);
  prev.unshift(0);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1), prev[j] + 1, cur[j - 1] + 1);
    prev = cur;
  }
  return prev[B.length];
}

/** Weights, tuned on the Dakshina and Aksharantar test sets (Nov 2026). */
export const RANK_WEIGHTS = { skel: 2, lit: 0.6, freq: 0.2, maxSkel: 1.5, len: 0.6 };

// ---------------------------------------------------------------- compound words

// Malayalam letter → its exact Manglish (the strict scheme of manglish.ts), for spelling a known word back
const OUT_CONS: Record<string, string> = {
  "ക": "k", "ഖ": "kh", "ഗ": "g", "ഘ": "gh", "ച": "ch", "ഛ": "chh", "ജ": "j", "ഝ": "jh", "ഞ": "nj",
  "ട": "T", "ഠ": "Th", "ഡ": "D", "ഢ": "Dh", "ണ": "N", "ത": "th", "ഥ": "thh", "ദ": "d", "ധ": "dh", "ന": "n",
  "പ": "p", "ഫ": "ph", "ബ": "b", "ഭ": "bh", "മ": "m", "യ": "y", "ര": "r", "റ": "R", "ല": "l", "ള": "L",
  "വ": "v", "ശ": "S", "ഷ": "sh", "സ": "s", "ഹ": "h", "ഴ": "zh",
};
const OUT_SIGN: Record<string, string> = {
  "ാ": "aa", "ി": "i", "ീ": "ii", "ു": "u", "ൂ": "uu", "െ": "e", "േ": "E", "ൈ": "ai", "ൊ": "o", "ോ": "O", "ൗ": "au", "ൌ": "au",
};
const OUT_IND: Record<string, string> = {
  "അ": "a", "ആ": "aa", "ഇ": "i", "ഈ": "ii", "ഉ": "u", "ഊ": "uu", "എ": "e", "ഏ": "E", "ഐ": "ai", "ഒ": "o", "ഓ": "O", "ഔ": "au",
};
const OUT_CHILLU: Record<string, string> = { "ൻ": "n", "ൺ": "N", "ൽ": "l", "ൾ": "L", "ർ": "r", "ം": "M" };

/**
 * A Malayalam word spelt back in exact Manglish (കാവിൽ → kaavil, നാൾ → naaL, അലഞ്ഞ → alanj~nja), so a
 * known word can be joined to the rest of what was typed and read again. Null when the spelling
 * wouldn't read back to the same word.
 */
export function spellOut(word: string): string | null {
  const ch = [...word.replace(/[‌‍]/g, "")];
  let out = "";
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (OUT_CONS[c]) {
      // ന്റ is typed nt; any other consonant + ് is the consonant and ~ (ങ has no letter of its own)
      if (c === "ന" && ch[i + 1] === VIRAMA && ch[i + 2] === "റ") {
        out += "nt";
        i += 2;
      } else out += OUT_CONS[c];
      const nx = ch[i + 1];
      if (nx === VIRAMA) {
        out += "~";
        i++;
      } else if (nx && OUT_SIGN[nx]) {
        out += OUT_SIGN[nx];
        i++;
      } else out += "a";
    } else if (c === "ങ" && ch[i + 1] === VIRAMA && (ch[i + 2] === "ങ" || ch[i + 2] === "ക")) {
      out += ch[i + 2] === "ങ" ? "ng" : "nk";
      i += 2;
      const nx = ch[i + 1];
      if (nx === VIRAMA) {
        out += "~";
        i++;
      } else if (nx && OUT_SIGN[nx]) {
        out += OUT_SIGN[nx];
        i++;
      } else out += "a";
    } else if (OUT_IND[c]) out += OUT_IND[c];
    else if (OUT_CHILLU[c]) out += OUT_CHILLU[c] + (i < ch.length - 1 ? "_" : "");
    else return null;
  }
  return manglishWord(out, { natural: false }) === ch.join("") ? out : null;
}

/**
 * Endings writers join to a word without a space (kaavil|ekku → കാവിലേക്ക്, thira|kal|ilekku): typed →
 * Malayalam. Used only after a known word, never on their own.
 */
const ENDINGS: Record<string, string> = {
  ekku: "ഏക്ക്", ekk: "ഏക്ക്", ilekku: "ഇലേക്ക്", ude: "ഉടെ", ile: "ഇലെ", ilum: "ഇലും", il: "ഇൽ",
  um: "ഉം", ode: "ഓട്", odu: "ഓട്", odum: "ഓടും", kal: "കൾ", kalude: "കളുടെ", kalil: "കളിൽ", kale: "കളെ",
  ennu: "എന്ന്", enna: "എന്ന", ennum: "എന്നും", aanu: "ആണ്", aayi: "ആയി", ppol: "പ്പോൾ", ppozhum: "പ്പോഴും",
  oppam: "ഒപ്പം", kku: "ക്ക്", kkum: "ക്കും", ne: "നെ", ye: "യെ", yil: "യിൽ", yude: "യുടെ", yum: "യും",
  yaanu: "യാണ്", vum: "വും", ilninnu: "ഇൽനിന്ന്",
};
let endingOut: Map<string, string> | null = null;
function endings(): Map<string, string> {
  if (!endingOut) {
    endingOut = new Map();
    for (const [k, v] of Object.entries(ENDINGS)) {
      const o = spellOut(v);
      if (o) endingOut.set(k, o);
    }
  }
  return endingOut;
}

/** The endings in Malayalam (for telling whether a word is listed words joined). */
const ENDING_SET = new Set(Object.values(ENDINGS));

/**
 * Compound reading weights: a piece must sound within half a vowel slip of a word among the most used
 * (`top`); each piece costs `perPiece`, so one known word beats two pieces that sound the same.
 */
export const COMPOUND = { maxD: 0.5, top: 80000, minLength: 7, minPiece: 3, perPiece: 2, ending: -1.5, behind: 1.5 };

const SIGN_IND: Record<string, string> = {
  "ാ": "ആ", "ി": "ഇ", "ീ": "ഈ", "ു": "ഉ", "ൂ": "ഊ", "െ": "എ", "േ": "ഏ", "ൈ": "ഐ", "ൊ": "ഒ", "ോ": "ഓ", "ൗ": "ഔ",
};
const TO_CHILLU: Record<string, string> = { "ന": "ൻ", "ണ": "ൺ", "ല": "ൽ", "ള": "ൾ", "ര": "ർ", "മ": "ം" };

/**
 * The ways a Malayalam word may be two words joined at letter `k`, with the join undone: കാവില|മ്മ →
 * കാവിൽ + അമ്മ, അത|ും → അത് + ഉം, പറഞ്ഞതു|പോലെ → പറഞ്ഞത് + പോലെ, പുലരി|ക്കാലത്ത് → പുലരി + കാലത്ത്.
 */
function splitsAt(ch: string[], k: number): [string, string][] {
  const L = ch.slice(0, k), R = ch.slice(k);
  const l = L.join(""), r = R.join("");
  const last = L[L.length - 1], first = R[0];
  const out: [string, string][] = [];
  const consFirst = !!CONS[first];
  if (SIGN_IND[first] && CONS[last]) {
    // the vowel of the second word sits on the last letter of the first: ൽ + ഏ → ലേ, ് + ഉ → ു
    const rest = SIGN_IND[first] + R.slice(1).join("");
    if (TO_CHILLU[last]) out.push([L.slice(0, -1).join("") + TO_CHILLU[last], rest]);
    out.push([l + VIRAMA, rest]);
  }
  if (consFirst || IND[first]) {
    out.push([l, r]);
    // a word ending in a chillu before അ: കാവിൽ + അമ്മ → കാവിലമ്മ
    if (consFirst && CONS[last] && TO_CHILLU[last]) out.push([L.slice(0, -1).join("") + TO_CHILLU[last], "അ" + r]);
    // a half-u written as ു before the next word: പറഞ്ഞതു|പോലെ
    if (consFirst && last === "ു") out.push([L.slice(0, -1).join("") + VIRAMA, r]);
    // a doubled first letter: പുലരി|ക്കാലത്ത്
    if (consFirst && R[1] === VIRAMA && R[2] === first) out.push([l, R.slice(2).join("")]);
  }
  return out;
}

/** Where a piece of a compound sits in the typed word, and the known word (or ending) it stands for. */
interface Piece {
  typed: string;
  out: string;
  score: number;
}

/**
 * Whether a typed word may be cut before letter `j`: next to a vowel, or after a letter that ends a
 * word as a chillu (kadal|kkara, kannuneer|thulli), never inside a letter group (nj, ng, nt, th…).
 */
function canSplit(w: string, j: number): boolean {
  const a = w[j - 1], b = w[j];
  if (/[aeiou]/.test(a) || /[aeiou]/.test(b)) return !(/[aeiou]/.test(a) && /[aeiou]/.test(b));
  if (b === "h" || b === "y" && a !== "l" && a !== "r") return false;
  if (a === "n") return !/[gjtdkc]/.test(b);
  return /[lrm]/.test(a);
}

/** Join the pieces' exact spellings as Malayalam joins words (ൽ + അ → ല, ് + ഉ → ു, a doubled first letter). */
function joinPieces(pieces: Piece[]): string {
  let acc = "";
  for (let k = 0; k < pieces.length; k++) {
    const p = pieces[k];
    let out = p.out;
    // a doubled first letter typed at the join (pulari|kkaalam, ponnona|ppulari) stays doubled
    const g = /^(cch|tth|([bcdfghjklmnprstvwyz])\2)/.exec(p.typed);
    if (k > 0 && g && !/^(.{1,3})~\1/.test(out)) {
      const first = /^(chh|thh|ch|th|sh|zh|kh|gh|jh|ph|bh|dh|nj|[A-Za-z])/.exec(out)?.[0];
      if (first && !/^[aeiouAEIOU]/.test(first)) out = first + "~" + out;
    }
    if (acc) {
      const vowelNext = /^[aeiouAEIOU]/.test(out);
      if (acc.endsWith("~")) {
        // the half-u: dropped before a vowel (അത് + ഉം), a full u when the writer typed one (പറഞ്ഞതു|പോലെ)
        if (vowelNext) acc = acc.slice(0, -1);
        else if (/u$/.test(pieces[k - 1].typed)) acc = acc.slice(0, -1) + "u";
      } else if (/[nNlLrM]$/.test(acc) && vowelNext) {
        // a chillu before a vowel is its letter again (കാവിൽ + അമ്മ → കാവിലമ്മ; ം → മ)
        if (acc.endsWith("M")) acc = acc.slice(0, -1) + "m";
      } else if (/[nNlLr]$/.test(acc) && !vowelNext) acc += "_";
    }
    acc += out;
  }
  return manglishWord(acc, { natural: false });
}

// ---------------------------------------------------------------- ranker

interface Entry {
  w: string;
  s: string;
  /** commonness: higher is more used */
  f: number;
}

export interface ManglishRanker {
  /** How many words the list holds. */
  size: number;
  /** Known words that fit a Manglish word, best first, with their scores. */
  lookup(word: string, max?: number): { word: string; score: number }[];
  /** The offline suggestion list: known words first, then the letter readings (never dropped). */
  suggest(word: string, max?: number): string[];
  /** A long word typed as known words run together, read as one Malayalam word (palanaalalanja → പലനാളലഞ്ഞ), or null. */
  compound(word: string): string | null;
  /** Whether a Malayalam word is listed, or is two or three listed words joined (കാവിലമ്മ). */
  isKnown(word: string): boolean;
  /**
   * Known words that sound like a Malayalam word (കര്യം → കാര്യം): spelling suggestions for a word
   * the dictionary doesn't know. Close words only; most used first among equals.
   */
  similar(word: string, max?: number): string[];
  /**
   * The writer's own words (Story World names, invented places…): suggested first when they fit
   * what was typed, ahead of common words. Replaces the previous set.
   */
  setOwnWords(words: string[]): void;
  /** Where a word stands in the list (0 = most used), or -1 when it isn't listed. */
  rankOf(word: string): number;
  /**
   * Spelling fixes for a word the engine calls a likely typo: its fixes and the known words that
   * sound like it, the common and close ones first (most fixes are one slip away from a common word).
   */
  rankFixes(word: string, fixes: string[], max?: number): string[];
  /**
   * For a word nobody knows (not listed, not in the dictionary, not the engine's): common words one
   * letter away, so it can be asked about as a likely typo (ണൽകാൻ → നൽകാൻ). Empty when nothing is
   * that close, so names and new words stay unmarked.
   */
  closeWords(word: string): string[];
}

/** How common a fix must be (its place in the list) to turn an unknown word into "Check spelling?". */
const CLOSE_TOP = 30000;

/** Malayalam words in a name or phrase ("ഹന്ന ജോസഫ്" → ഹന്ന, ജോസഫ്), for setOwnWords. */
export function ownWordsFrom(texts: string[]): string[] {
  const out = new Set<string>();
  for (const t of texts)
    for (const w of (t ?? "").replace(/[\u200c\u200d]/g, "").split(/[^\u0D00-\u0D7F]+/)) if ([...w].length >= 2) out.add(w);
  return [...out];
}

/** Commonness given to the writer's own words: above every listed word (the most used has 0). */
const OWN = 2;

/** One word per line, most used first (ZWJ/ZWNJ ignored; blank lines skipped). */
export function parseWordList(text: string): string[] {
  return text.split("\n").map((w) => w.trim()).filter(Boolean);
}

/** Add words to an index, a slice at a time (so phones can build it in idle moments). */
function addWords(idx: Map<string, Entry[]>, words: string[], start: number, end: number, ranks: Map<string, number>) {
  for (let i = start; i < end && i < words.length; i++) {
    const w = words[i];
    if (!ranks.has(w)) ranks.set(w, i);
    const s = scriptKey(w);
    if (!s) continue;
    const o = outline(s);
    let b = idx.get(o);
    if (!b) idx.set(o, (b = []));
    b.push({ w, s, f: -Math.log(i + 1) });
  }
}

function makeRanker(idx: Map<string, Entry[]>, size: () => number, ranks: Map<string, number>): ManglishRanker {
  const W = RANK_WEIGHTS;
  let own = new Map<string, Entry[]>();
  const buckets = (o: string) => [...(own.get(o) ?? []), ...(idx.get(o) ?? [])];
  function lookup(typed: string, max = 8) {
    return scored(typed)
      .slice(0, max)
      .map(({ word, score }) => ({ word, score }));
  }
  /** Known words that fit a Manglish word, best first, with their scores and sound distance. */
  function scored(typed: string): { word: string; score: number; d: number }[] {
    const word = foldCaps(typed);
    const keys = latinKeys(word);
    const literal = manglishWord(word);
    // a typed final u may be ് or ു (enthaanu → എന്താണ്): usage decides, as with Google
    const literalHalf = literal.replace(/ു$/, "്");
    const lens = latinLengths(word);
    const seen = new Map<string, { score: number; d: number }>();
    for (const o of new Set(keys.map(outline))) {
      for (const e of buckets(o)) {
        if (seen.has(e.w)) continue;
        const es = e.s.replace(/^y(?=[aeiou])/, ""); // യു… is typed u…
        let d = Infinity;
        for (const k of keys) d = Math.min(d, skelDist(k, e.s) + (VOW.has(k[0]) === VOW.has(es[0]) ? 0 : 1));
        if (d > W.maxSkel) continue;
        seen.set(e.w, { d, score: -W.skel * d - W.lit * Math.min(lev(literal, e.w), lev(literalHalf, e.w)) + W.freq * e.f - W.len * lev(lens, scriptLengths(e.w)) });
      }
    }
    return [...seen].map(([w, x]) => ({ word: w, score: x.score, d: x.d })).sort((a, b) => b.score - a.score);
  }

  // ---- compound words: a long word typed as two or three known words (and endings) run together
  const pieceCache = new Map<string, Piece | null>();
  /** The known word a piece of a compound stands for: a close sound match among the common words. */
  function piece(typed: string): Piece | null {
    const hit = pieceCache.get(typed);
    if (hit !== undefined) return hit;
    let found: Piece | null = null;
    // short pieces must sound exactly like their word (pon|nona is not പൊൻ|നിന)
    const maxD = typed.length <= 4 ? 0 : COMPOUND.maxD;
    for (const c of scored(typed).slice(0, 3)) {
      if (c.d > maxD) break;
      const r = ranks.get(c.word);
      if (r === undefined || r >= COMPOUND.top || [...c.word].length < 2) continue;
      // spelt nearly as typed: a ല/ള, ന/ണ or a vowel length, not a different word (ting is not തിന്ന്)
      if (lev(manglishWord(typed), c.word) > Math.max(1, Math.floor([...c.word].length / 4))) continue;
      const out = spellOut(c.word);
      if (out) {
        found = { typed, out, score: c.score };
        break;
      }
    }
    if (pieceCache.size > 4000) pieceCache.clear();
    pieceCache.set(typed, found);
    return found;
  }
  /**
   * The reading of a long word nobody listed as known words run together, with Malayalam's joins
   * (palanaalalanja → പല|നാൾ|അലഞ്ഞ → പലനാളലഞ്ഞ, kaavilekku → കാവിൽ|ഏക്ക് → കാവിലേക്ക്), or null.
   */
  function compound(typed: string): string | null {
    return compoundScored(typed)?.word ?? null;
  }
  function compoundScored(typed: string): { word: string; score: number } | null {
    const w = foldCaps(typed);
    if (!/^[a-z]+$/.test(w) || w.length < COMPOUND.minLength || w.length > 40) return null;
    const n = w.length;
    // best[i]: the best way to read the first i letters as pieces (at most three)
    const best: ({ score: number; pieces: Piece[] } | null)[] = Array(n + 1).fill(null);
    best[0] = { score: 0, pieces: [] };
    const ends = endings();
    for (let i = COMPOUND.minPiece; i <= n; i++) {
      for (let j = 0; j <= i - 2; j++) {
        if (j > 0 && !canSplit(w, j)) continue;
        const prev = best[j];
        if (!prev || prev.pieces.length >= 3) continue;
        const t = w.slice(j, i);
        let p: Piece | null = null;
        const e = j > 0 ? ends.get(t) : undefined;
        if (e) p = { typed: t, out: e, score: COMPOUND.ending };
        else if (t.length >= COMPOUND.minPiece) p = piece(t);
        if (!p) continue;
        const score = prev.score + p.score - COMPOUND.perPiece;
        if (!best[i] || score > best[i]!.score) best[i] = { score, pieces: [...prev.pieces, p] };
      }
    }
    const b = best[n];
    if (!b || b.pieces.length < 2) return null;
    const ml = joinPieces(b.pieces);
    if (/[A-Za-z~_]/.test(ml)) return null;
    // the whole must still sound like what was typed (no piece may swallow letters)
    const sk = scriptKey(ml);
    let d = Infinity;
    for (const k of latinKeys(w)) d = Math.min(d, skelDist(k, sk));
    return d === 0 ? { word: ml, score: b.score } : null;
  }
  /** Whether a Malayalam word is listed, or is two or three listed words joined (കാവിൽ + അമ്മ → കാവിലമ്മ). */
  function isKnown(word: string): boolean {
    const w = word.replace(/[‌‍]/g, "");
    return ranks.has(w) || joins(w, 3);
  }
  function listed(w: string) {
    const r = ranks.get(w);
    return r !== undefined && r < COMPOUND.top && [...w].length >= 2;
  }
  /** `w` split into at most `left` listed words, undoing Malayalam's joins at each split. */
  function joins(w: string, left: number): boolean {
    if (left < 2) return false;
    const ch = [...w];
    for (let k = 2; k <= ch.length - 2; k++) {
      for (const [a, b] of splitsAt(ch, k)) {
        if (!listed(a)) continue;
        if (listed(b) || ENDING_SET.has(b) || joins(b, left - 1)) return true;
      }
    }
    return false;
  }
  function suggest(typed: string, max = 6) {
    // capitals that don't mean a letter (Kerala, TV, YouTube) are read as small letters
    const word = foldCaps(typed);
    const out: string[] = [];
    const add = (s: string) => {
      if (s && !out.includes(s)) out.push(s);
    };
    // Litma's own fixed spellings win
    if (Object.prototype.hasOwnProperty.call(COMMON, word)) add(COMMON[word]);
    // pieces of words (ngal, mpi, rr), digits and punctuation keep the letter readings
    if (!/^[A-Za-z]{3,}$/.test(word) || /^(ng|nk|mp|nt|nd|nch|nth|rr|thh)/.test(word)) {
      for (const c of manglishCandidates(word, max)) add(c);
      return out.slice(0, max);
    }
    // capitals, ~ or _ mean the writer is spelling exactly: their reading leads
    const exact = exactReading(word);
    if (exact) add(exact);
    const found = scored(word);
    // a long word no listed word fits closely: known words run together lead (പലനാളലഞ്ഞ); with a close
    // listed word, the compound reading comes right after it
    const c = exact ? null : compoundScored(word);
    // …unless the plain reading is itself a listed word (karanjju → കരഞ്ഞു)
    const lead = c && !ranks.has(manglishWord(word)) && (!found.length || found[0].d > COMPOUND.maxD);
    if (lead) add(c.word);
    for (const s of found.slice(0, max)) {
      add(s.word);
      // close behind the best known word: offered second
      if (c && !lead && c.score > found[0].score - COMPOUND.behind) add(c.word);
    }
    for (const c of manglishCandidates(word, max)) add(c);
    // the plain reading always stays within the first six
    const lit = manglishWord(word);
    const keep = Math.min(max, 6);
    if (!out.slice(0, keep).includes(lit)) {
      const at = out.indexOf(lit);
      if (at >= 0) out.splice(at, 1);
      out.splice(keep - 1, 0, lit);
    }
    return out.slice(0, max);
  }
  function similar(word: string, max = 6) {
    const w = word.replace(/[\u200c\u200d]/g, "");
    const s = scriptKey(w);
    if (!s) return [];
    const found: { word: string; score: number }[] = [];
    for (const e of buckets(outline(s))) {
      if (e.w === w || found.some((x) => x.word === e.w)) continue;
      const d = skelDist(s, e.s);
      if (d > W.maxSkel) continue;
      const l = lev(w, e.w);
      if (l > 2) continue;
      found.push({ word: e.w, score: -W.skel * d - W.lit * l + W.freq * e.f });
    }
    return found.sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.word);
  }
  // tuned on 387 realistic slips of common words (ന/ണ, ല/ള, ര/റ, vowel length, a lost ് or double
  // letter): the right fix first 66.7% → 72.4% for the engine's own suspects, and 86 of 102 typos it
  // had nothing for are now asked about, while only 1.7% of real words it doesn't know are (Nov 2026)
  function rankFixes(word: string, fixes: string[], max = 4) {
    const cands = [...fixes];
    for (const s of similar(word, 3)) if (!cands.includes(s)) cands.push(s);
    return cands
      .map((c) => {
        const r = ranks.get(c);
        const k = fixes.indexOf(c);
        return { c, score: 0.2 * (r !== undefined ? -Math.log(r + 1) : -14) - lev(word, c) - 0.3 * (k >= 0 ? k : 2) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, max)
      .map((x) => x.c);
  }
  function closeWords(word: string) {
    const w = word.replace(/[\u200c\u200d]/g, "");
    if (ranks.has(w) || [...w].length < 3) return [];
    return similar(w, 3).filter((c) => {
      const r = ranks.get(c);
      return r !== undefined && r < CLOSE_TOP && lev(w, c) <= 1;
    });
  }
  return {
    get size() {
      return size();
    },
    rankFixes,
    closeWords,
    lookup,
    compound,
    isKnown,
    suggest,
    similar,
    rankOf: (word: string) => ranks.get(word) ?? -1,
    setOwnWords(words: string[]) {
      const next = new Map<string, Entry[]>();
      for (const w of words) {
        const s = scriptKey(w);
        if (!s) continue;
        const o = outline(s);
        let b = next.get(o);
        if (!b) next.set(o, (b = []));
        if (!b.some((e) => e.w === w)) b.push({ w, s, f: OWN });
      }
      own = next;
    },
  };
}

/** Build a ranker from a word list (most used first) in one go. */
export function createManglishRanker(words: string[]): ManglishRanker {
  const idx = new Map<string, Entry[]>();
  const ranks = new Map<string, number>();
  addWords(idx, words, 0, words.length, ranks);
  return makeRanker(idx, () => words.length, ranks);
}

/**
 * Build a ranker a slice at a time, yielding between slices (`pause` is e.g. a
 * requestIdleCallback/setTimeout promise), so typing never waits on it.
 */
export async function buildManglishRanker(words: string[], pause: () => Promise<void>, slice = 5000): Promise<ManglishRanker> {
  const idx = new Map<string, Entry[]>();
  const ranks = new Map<string, number>();
  for (let i = 0; i < words.length; i += slice) {
    addWords(idx, words, i, i + slice, ranks);
    await pause();
  }
  return makeRanker(idx, () => words.length, ranks);
}

// ---------------------------------------------------------------- merging Google's list

const LONG_SIGN: Record<string, [string, string]> = { "ാ": ["a", ""], "ീ": ["i", "ി"], "ൂ": ["u", "ു"] };
const LONG_IND: Record<string, [string, string]> = { "ആ": ["a", "അ"], "ഈ": ["i", "ഇ"], "ഊ": ["u", "ഉ"] };
const SHORT_Q: Record<string, string> = { "ി": "i", "ു": "u", "ൃ": "ri", "െ": "e", "ൊ": "o", "േ": "e", "ോ": "o", "ൈ": "ai", "ൌ": "au", "ൗ": "au" };
const IND_Q: Record<string, string> = { "അ": "a", "ഇ": "i", "ഉ": "u", "എ": "e", "ഏ": "e", "ഒ": "o", "ഓ": "o", "ഐ": "ai", "ഔ": "au", "ഋ": "ri" };
const DIPHTHONG = /^(ai|au|ou|ei|ia|io|iu|ua|ue|ui|eo|ea|oe)$/;

/**
 * Google's spelling with the vowel lengths the writer typed: a long ാ, ീ or ൂ where the writer typed a
 * single a, i or u becomes short (palanaalalanja: പലനാലാളഞ്ഞ → പലനാലളഞ്ഞ). Null when it already
 * has the typed lengths, or when its vowels can't be matched one to one with the typed ones.
 * Only a, i and u count: writers type e and o for ഏ and ഓ all the time, and Google is right then.
 */
export function withTypedLengths(typed: string, ml: string): string | null {
  const groups = (foldCaps(typed).toLowerCase().match(/[aeiou]+/g) ?? []).map((g) => ({ q: g[0], long: g.length > 1 && !DIPHTHONG.test(g) }));
  const ch = [...ml.replace(/[‌‍]/g, "")];
  // where each vowel of the Malayalam word sits: [index of its sign or letter (-1 for the inherent a), quality, long]
  const vs: { at: number; q: string; long: boolean }[] = [];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (CONS[c]) {
      const nx = ch[i + 1];
      if (nx === VIRAMA) {
        i++;
        continue;
      }
      if (nx && LONG_SIGN[nx]) vs.push({ at: i + 1, q: LONG_SIGN[nx][0], long: true });
      else if (nx && SHORT_Q[nx]) vs.push({ at: i + 1, q: SHORT_Q[nx], long: false });
      else vs.push({ at: -1, q: "a", long: false });
      if (nx && (LONG_SIGN[nx] || SHORT_Q[nx])) i++;
    } else if (LONG_IND[c]) vs.push({ at: i, q: LONG_IND[c][0], long: true });
    else if (IND_Q[c]) vs.push({ at: i, q: IND_Q[c], long: false });
  }
  // a typed final u or i that the Malayalam spells as ് or leaves out (paranjathu → പറഞ്ഞത്)
  if (groups.length === vs.length + 1 && !groups[groups.length - 1].long) groups.pop();
  if (groups.length !== vs.length) return null;
  let changed = false;
  for (let k = 0; k < vs.length; k++) {
    const t = groups[k], v = vs[k];
    if (!v.long || t.long || t.q !== v.q || v.at < 0) continue;
    const c = ch[v.at];
    ch[v.at] = LONG_SIGN[c] ? LONG_SIGN[c][1] : LONG_IND[c][1];
    changed = true;
  }
  return changed ? ch.join("") : null;
}

/**
 * The online suggestion list: Google's spellings merged with Litma's.
 *
 * Google leads, except (owner, 29 Nov 2026) when its first spelling adds a long vowel the writer
 * didn't type and isn't a known word (palanaalalanja → പലനാലാളഞ്ഞ, with a ാ never typed). Then the
 * writer's own reading comes first, then Google's spellings with the typed vowel lengths (they keep
 * Google's ല/ള, ന/ണ, ര/റ choices: പലനാലളഞ്ഞ) or else a known offline word with those lengths, then
 * Google's list. A known word Google lengthens
 * (kazhchayil → കാഴ്ചയിൽ) stays first: on real words Google is right far more often.
 * Capitals that spell exactly (kaLam) lead as before. `known` says whether a word is in the word
 * list; without it (list not loaded yet) Google's order is kept.
 */
export function mergeOnline(word: string, google: string[], offline: string[] = [], known?: (w: string) => boolean): string[] {
  const g = google.map((s) => s.trim()).filter(Boolean);
  const head: string[] = [];
  const exact = exactReading(word);
  if (exact) head.push(exact);
  else if (g.length && known && !Object.prototype.hasOwnProperty.call(COMMON, foldCaps(word))) {
    const first = g[0];
    const plain = first.replace(/[‌‍]/g, "");
    const fixed = withTypedLengths(word, first);
    if (fixed && !known(plain)) {
      // the writer's reading: the offline list's best when it spells the same sounds with the typed
      // lengths (a compound of known words: പലനാളലഞ്ഞ), else the letter reading
      const letters = manglishWord(foldCaps(word));
      const best = offline[0];
      const own = best && known(best) && scriptKey(best) === scriptKey(letters) && scriptLengths(best) === scriptLengths(letters) ? best : letters;
      head.push(own);
      const key = scriptKey(own), lens = scriptLengths(own);
      for (const s of g) {
        const t = withTypedLengths(word, s) ?? s.replace(/[‌‍]/g, "");
        if (head.length < 3 && !head.includes(t) && scriptKey(t) === key && scriptLengths(t) === lens) head.push(t);
      }
      // no close spelling from Google: a known word from the offline list with the typed lengths
      if (head.length === 1) {
        const v = offline.find((c) => c !== own && known(c) && scriptLengths(c) === lens);
        if (v) head.push(v);
      }
    }
  }
  return [...new Set([...head, ...g, ...offline])];
}
