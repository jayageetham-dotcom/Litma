/**
 * How quiet and how useful the spelling check is (owner, 29 Nov: "you don't have to show an
 * underline for that word as it exists… People also make typos too").
 *
 *   node scripts/build-mlmorph.mjs                              # supabase/functions/litma-spell/data
 *   node scripts/build-manglish-words.mjs                       # apps/web/public/dict/manglish-words.txt
 *   node scripts/build-dictionary.mjs --cache .dict-cache       # apps/web/public/dict/words
 *   node --experimental-transform-types scripts/spell-lab/quiet-check.ts
 *
 * Runs the shared check (packages/shared/src/spell.ts) the way the editor does: the dictionary's
 * word lists, the mlmorph engine (here in-process instead of litma-spell) and the common words.
 *
 * Correct text (should not be marked):
 *   - the 60,000 most used forms of manglish-words.txt, split 0–30k and 30–60k (the common-word
 *     list is the top 30,000, so the second band is the honest one: nothing there is "known" by
 *     being in that list);
 *   - prose.txt (everyday writing from all of Kerala's communities);
 *   - compounds made from known parts with the usual sandhi joins.
 * Typos (should be marked, with the right fix first): one-edit slips of the 5,000 most used words
 * (vowel length, ന/ണ, ല/ള, ര/റ, aspirates, a lost ് or doubled letter, a swap, a lost letter) that no
 * dictionary, word list or the engine knows.
 *
 * Exits 1 when false alarms on the 30–60k band reach 0.5%, or fewer than MIN_CATCH of the slips are
 * caught. SHOW=1 prints examples.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { MlMorph, MlSpeller } from "../../packages/shared/src/mlmorph.ts";
import { createSpeller, type EngineVerdict, type SpellOptions } from "../../packages/shared/src/spell.ts";
import { createCommonWords } from "../../packages/shared/src/spell-words.ts";
import { mlShardName } from "../../packages/shared/src/dict.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const data = process.env.LITMA_SPELL_DATA ?? join(root, "supabase/functions/litma-spell/data");
const dictDir = join(root, "apps/web/public/dict");
for (const f of [join(data, "mlmorph.bin.gz"), join(dictDir, "manglish-words.txt"), join(dictDir, "index.json")])
  if (!existsSync(f)) {
    console.error(`Missing ${f}: see the build steps at the top of this file.`);
    process.exit(2);
  }

const MAX_FALSE = 0.005; // < 0.5% of correct words marked
const MIN_CATCH = 0.8; // most one-edit slips of common words still caught
const SHOW = !!process.env.SHOW;

const morph = new MlMorph(gunzipSync(readFileSync(join(data, "mlmorph.bin.gz"))));
const ml = new MlSpeller(morph, JSON.parse(readFileSync(join(data, "mistakes.json"), "utf8")));
const engine = async (ws: string[]) => {
  const m = new Map<string, EngineVerdict>();
  for (const w of ws) {
    const v = ml.check(w);
    m.set(w, v.ok ? { k: "ok" } : v.fix.length ? { k: v.kind, fix: v.fix } : { k: v.kind });
  }
  return m;
};
const index = JSON.parse(readFileSync(join(dictDir, "index.json"), "utf8"));
const speller = createSpeller(
  async (p) => (existsSync(join(dictDir, `${p}.txt`)) ? readFileSync(join(dictDir, `${p}.txt`), "utf8") : null),
  async () => index,
  mlShardName
);
const list = readFileSync(join(dictDir, "manglish-words.txt"), "utf8").split("\n").map((w) => w.trim()).filter(Boolean);
const common = createCommonWords(list);
const opts: SpellOptions = { engine, common };

const marked = async (w: string) => (await speller.check(w, opts)).find((i) => i.kind !== "punct" && i.kind !== "unknown");
const chars = (w: string) => [...w].length;

async function rate(name: string, ws: string[]) {
  const hits: string[] = [];
  for (const w of ws) if (await marked(w)) hits.push(w);
  const r = hits.length / Math.max(1, ws.length);
  console.log(`${name}: ${hits.length} of ${ws.length} marked (${(100 * r).toFixed(2)}%)${SHOW && hits.length ? "\n  " + hits.slice(0, 40).join(" ") : ""}`);
  return r;
}

// ── correct text ──
const t0 = Date.now();
const band1 = list.slice(0, 30000).filter((w) => /^[ഀ-ൿ]+$/.test(w));
const band2 = list.slice(30000, 60000).filter((w) => /^[ഀ-ൿ]+$/.test(w));
await rate("top forms 0–30k", band1);
const falseRate = await rate("top forms 30–60k", band2);
const prose = [...readFileSync(join(here, "prose.txt"), "utf8").matchAll(/[ഀ-ൿ]+/g)].map((m) => m[0]);
await rate("prose.txt", prose);

// compounds from known parts: noun + noun with the usual joins (മരം + കൊമ്പ് → മരക്കൊമ്പ്,
// കണ്ണ് + ഇല → കണ്ണില, a vowel ending + a word: പൂ + തോട്ടം → പൂന്തോട്ടം is left out, it is irregular)
const SIGN: Record<string, string> = { "അ": "", "ആ": "ാ", "ഇ": "ി", "ഈ": "ീ", "ഉ": "ു", "ഊ": "ൂ", "എ": "െ", "ഏ": "േ", "ഒ": "ൊ", "ഓ": "ോ" };
const DOUBLE = new Set(["ക", "ച", "ട", "ത", "പ"]);
const nouns = list.slice(0, 20000).filter((w) => /^[ഀ-ൿ]+$/.test(w) && chars(w) >= 3 && chars(w) <= 7 && morph.analyse(w, 4).some((a) => /<n>(<nominative>)?$/.test(a)));
function join2(a: string, b: string): string | null {
  const first = b[0];
  if (a.endsWith("ം") && DOUBLE.has(first)) return a.slice(0, -1) + first + "്" + b; // മരം + കൊമ്പ്
  if (a.endsWith("്") && SIGN[first] !== undefined && !a.endsWith("്്")) return a.slice(0, -1) + SIGN[first] + b.slice(1); // കണ്ണ് + ഇല
  if (a.endsWith("ം") && SIGN[first] !== undefined) return a.slice(0, -1) + "മ" + SIGN[first] + b.slice(1); // മരം + ഇല → മരമില
  if (/[ാിീുൂെേൊോ]$/.test(a) && SIGN[first] === undefined) return a + b; // കുട്ടി + കഥ
  return null;
}
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const compounds = new Set<string>();
for (let tries = 0; compounds.size < 2000 && tries < 200000; tries++) {
  const a = nouns[Math.floor(rand() * nouns.length)];
  const b = nouns[Math.floor(rand() * nouns.length)];
  const c = join2(a, b);
  if (c && c !== a && c !== b) compounds.add(c);
}
await rate("compounds", [...compounds]);

// ── typos ──
const SWAPS: [string, string][] = [
  ["ി", "ീ"], ["ീ", "ി"], ["ു", "ൂ"], ["ൂ", "ു"], ["െ", "േ"], ["േ", "െ"], ["ൊ", "ോ"], ["ോ", "ൊ"],
  ["ന", "ണ"], ["ണ", "ന"], ["ല", "ള"], ["ള", "ല"], ["ര", "റ"], ["റ", "ര"], ["ത", "ട"], ["ട", "ത"],
  ["ശ", "ഷ"], ["ഷ", "ശ"], ["സ", "ശ"], ["ത", "ഥ"], ["ദ", "ധ"], ["ധ", "ദ"], ["ബ", "ഭ"], ["ക", "ഖ"], ["ച", "ഛ"],
];
const listed = new Set(list);
function* slipsOf(w: string) {
  const ch = [...w];
  for (let i = 0; i < ch.length; i++) {
    for (const [a, b] of SWAPS) if (ch[i] === a) yield [...ch.slice(0, i), b, ...ch.slice(i + 1)].join("");
    if (ch[i] === "ാ") yield [...ch.slice(0, i), ...ch.slice(i + 1)].join(""); // ാ left out
    if (ch[i] === "്" && i < ch.length - 1) {
      yield [...ch.slice(0, i), ...ch.slice(i + 1)].join(""); // ് left out
      if (ch[i + 1] === ch[i - 1]) yield [...ch.slice(0, i), ...ch.slice(i + 2)].join(""); // doubling left out
    }
    if (i > 0 && i < ch.length - 1 && /[ക-ഹ]/.test(ch[i]) && /[ക-ഹ]/.test(ch[i + 1])) yield [...ch.slice(0, i), ch[i + 1], ch[i], ...ch.slice(i + 2)].join(""); // two letters swapped
  }
}
const sources = list.slice(0, 5000).filter((w) => /^[ഀ-ൿ]+$/.test(w) && chars(w) >= 4);
const typos: [string, string][] = [];
const seenTypo = new Set<string>();
for (const w of sources) {
  const all = [...slipsOf(w)];
  // two slips per word at most, picked evenly, so no word dominates
  for (const s of [all[Math.floor(rand() * all.length)], all[Math.floor(rand() * all.length)]]) {
    if (!s || seenTypo.has(s) || listed.has(s) || !/[ക-ഹ]/.test(s)) continue;
    seenTypo.add(s);
    if (ml.check(s).ok || (await speller.isKnown(s))) continue; // a real word after all
    typos.push([s, w]);
  }
}
let caught = 0;
let first = 0;
const missed: string[] = [];
for (const [s, w] of typos) {
  const i = await marked(s);
  if (i) {
    caught++;
    if (i.fix[0] === w) first++;
  } else missed.push(`${s}(${w})`);
}
const catchRate = caught / typos.length;
console.log(`typos: ${typos.length} one-edit slips of common words, ${caught} caught (${(100 * catchRate).toFixed(1)}%), right fix first ${first} (${((100 * first) / typos.length).toFixed(1)}%)${SHOW ? "\n  missed: " + missed.slice(0, 40).join(" ") : ""}`);
console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);

let failed = 0;
if (falseRate >= MAX_FALSE) (failed++, console.log(`FAIL false alarms on the 30–60k band ${(100 * falseRate).toFixed(2)}% ≥ ${100 * MAX_FALSE}%`));
if (catchRate < MIN_CATCH) (failed++, console.log(`FAIL typos caught ${(100 * catchRate).toFixed(1)}% < ${100 * MIN_CATCH}%`));
console.log(failed ? `${failed} failure(s)` : "quiet-check: all passed");
process.exit(failed ? 1 : 0);
