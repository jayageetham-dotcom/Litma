// Shipped engine on the Dakshina lists (plain reading, letter candidates, ranked top-1/top-6, and words with a vowel + nj).
// usage: node --experimental-strip-types --max-old-space-size=8000 scripts/manglish-lab/shipped.mjs (word list built, data in /home/claude/data)
import fs from "node:fs";
const root = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const M = await import(root + "/packages/shared/src/manglish.ts");
const R = await import(root + "/packages/shared/src/manglish-rank.ts");
const words = R.parseWordList(fs.readFileSync(root + "/apps/web/public/dict/manglish-words.txt", "utf8"));
const rk = R.createManglishRanker(words);
const load = (f) => fs.readFileSync(f, "utf8").trim().split("\n").slice(1).map((l) => l.split("\t"));
for (const f of ["dakshina-test.tsv", "dakshina-valid.tsv"]) {
  const rows = load("/home/claude/data/" + f).filter(([, e]) => /^[a-z]+$/.test(e));
  let p1 = 0, c6 = 0, t1 = 0, t6 = 0, njRows = 0, nj1 = 0, nj6 = 0, njp = 0;
  for (const [ml, en] of rows) {
    const s = rk.suggest(en, 6);
    if (M.manglishWord(en) === ml) p1++;
    if (M.manglishCandidates(en, 6).includes(ml)) c6++;
    if (s[0] === ml) t1++;
    if (s.includes(ml)) t6++;
    if (/[aeiou]nj/.test(en)) { njRows++; if (s[0] === ml) nj1++; if (s.includes(ml)) nj6++; if (M.manglishWord(en) === ml) njp++; }
  }
  const pc = (x, n) => (100 * x / n).toFixed(1);
  console.log(f, rows.length, "plain", pc(p1, rows.length), "letters-top6", pc(c6, rows.length), "ranked top1", pc(t1, rows.length), "top6", pc(t6, rows.length), "| vowel+nj rows", njRows, "plain", pc(njp, njRows), "top1", pc(nj1, njRows), "top6", pc(nj6, njRows));
}
