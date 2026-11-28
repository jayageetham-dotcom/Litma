// Tester's extra Playwright checks for Journals, beside ui-check.mjs (same local-mode build).
// Run: cp scripts/journal-lab/ui-extra.mjs <dir with playwright>/ && cd <that dir> && BASE=http://localhost:4190 node ui-extra.mjs
// 1. the desk cleanup and a journal whose only writing is in its date line
// 2. Word export of text with control characters (must still be valid XML)
// 3. 1,000 journals: desk render time
// 4. print view with nothing in range; a time zone far from Kerala
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:4173";
const SHOTS = process.env.SHOTS ?? "/tmp/journal-shots";
mkdirSync(SHOTS, { recursive: true });
const ML_M = ["ജനുവരി", "ഫെബ്രുവരി", "മാർച്ച്", "ഏപ്രിൽ", "മേയ്", "ജൂൺ", "ജൂലൈ", "ഓഗസ്റ്റ്", "സെപ്റ്റംബർ", "ഒക്ടോബർ", "നവംബർ", "ഡിസംബർ"];
const ML_W = ["ഞായറാഴ്ച", "തിങ്കളാഴ്ച", "ചൊവ്വാഴ്ച", "ബുധനാഴ്ച", "വ്യാഴാഴ്ച", "വെള്ളിയാഴ്ച", "ശനിയാഴ്ച"];
const line = (d) => `${d.getFullYear()} ${ML_M[d.getMonth()]} ${d.getDate()}, ${ML_W[d.getDay()]}`;
const sb = (variant, text) => ({ type: "styledBlock", attrs: { variant }, content: text ? [{ type: "text", text }] : undefined });
const p = (text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : undefined });
const settings = { font: "Gayathri", fontSize: 13, lineHeight: 1.85, pageSize: "A4", margins: { top: 25, bottom: 25, left: 25, right: 25 } };
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const journal = (n, c, title, blocks, extra = {}) => ({ id: uuid(n), title, kind: "diary", content: { type: "doc", content: blocks }, settings: { ...settings, ...(extra.settings ?? {}) }, word_count: 5, created_at: c.toISOString(), updated_at: (extra.updated ?? c).toISOString() });

let fails = 0;
const check = (name, ok, detail = "") => {
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const browser = await chromium.launch();
async function open(seed, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, ...opts });
  await ctx.addInitScript((d) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.clear();
    localStorage.setItem("litma:docs", JSON.stringify(d));
    localStorage.setItem("litma:theme", "light");
    sessionStorage.setItem("seeded", "1");
  }, seed);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page, errors };
}
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("litma:docs") || "[]"));

// ── 1. desk cleanup ──
{
  const hourAgo = new Date(Date.now() - 2 * 3600_000);
  const c = new Date(hourAgo);
  const seed = [
    // pristine, date title, the writer's words typed after the date in the date line
    journal(1, c, line(c), [sb("title"), sb("dateline", `${line(c)} ഇന്ന് ഉമ്മ പത്തിരി ചുട്ടു`), p()], { settings: { pristine: true } }),
    // pristine, date title, the date line replaced by the writer's own words
    journal(2, c, line(c), [sb("title"), sb("dateline", "അമ്മച്ചി അപ്പം ഉണ്ടാക്കി"), p()], { settings: { pristine: true } }),
    // pristine, untouched: should go
    journal(3, c, line(c), [sb("title"), sb("dateline", line(c)), p()], { settings: { pristine: true } }),
    // a stale pristine flag on a journal with body text (e.g. saved by an app whose flag write failed)
    journal(4, c, line(c), [sb("title"), sb("dateline", line(c)), p("അച്ഛനോടൊപ്പം പാടത്ത് പോയി.")], { settings: { pristine: true } }),
  ];
  const { ctx, page, errors } = await open(seed);
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForTimeout(2500);
  const left = (await stored(page)).map((d) => d.id);
  check("cleanup removes an untouched pristine journal", !left.includes(uuid(3)));
  check("cleanup keeps a journal with words typed after the date in its date line", left.includes(uuid(1)), "deleted with the writer's words");
  check("cleanup keeps a journal whose date line the writer replaced with words", left.includes(uuid(2)), "deleted with the writer's words");
  check("cleanup keeps a journal with body text even when its pristine flag is stale", left.includes(uuid(4)), "deleted with the writer's words");
  check("no page errors (cleanup)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 2. Word export with control characters ──
{
  const c = new Date(2026, 10, 20, 9);
  const seed = [
    journal(10, c, "നിയന്ത്രണ അക്ഷരങ്ങൾ", [sb("title", "നിയന്ത്രണ അക്ഷരങ്ങൾ"), sb("dateline", line(c)), p("വരി\u000bഒന്ന് (vertical tab from a Word paste)"), p("ഫോം\u000cഫീഡ്"), p("NUL\u0000 and \u0001 and ￾"), p("<tag> & \"quote\" 'apos'")]),
    journal(11, new Date(2026, 10, 21, 9), "", [sb("title"), sb("dateline", line(new Date(2026, 10, 21, 9))), p("സാധാരണ വരി.")]),
  ];
  const { ctx, page, errors } = await open(seed);
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForSelector("main li a[href*='/write/']");
  await page.getByRole("button", { name: /^Export$/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("radio", { name: /Word/ }).click();
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }).catch(() => null), dialog.getByRole("button", { name: /^Export$/ }).click()]);
  if (dl) {
    const f = `${SHOTS}/control.docx`;
    await dl.saveAs(f);
    const xml = execFileSync("unzip", ["-p", f, "word/document.xml"]).toString("latin1");
    writeFileSync(`${SHOTS}/control-document.xml`, Buffer.from(xml, "latin1"));
    let valid = true;
    let why = "";
    try {
      execFileSync("xmllint", ["--noout", `${SHOTS}/control-document.xml`], { stdio: "pipe" });
    } catch (e) {
      valid = false;
      why = String(e.stderr).split("\n")[0];
    }
    check("Word export with control characters is valid XML (Word opens it)", valid, why);
  } else check("Word export with control characters: download", false, "no download");
  check("no page errors (control chars)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 3. 1,000 journals ──
{
  const seed = [];
  const start = new Date(2023, 0, 1, 8);
  for (let i = 0; i < 1000; i++) {
    const c = new Date(start.getTime() + i * 1.4 * 86400000);
    seed.push(journal(2000 + i, c, i % 4 ? line(c) : `ദിവസം ${i}`, [sb("title"), sb("dateline", line(c)), p("രാവിലെ ഉമ്മ പത്തിരി ചുട്ടു. ".repeat(6)), p("അമ്മച്ചി അപ്പം ഉണ്ടാക്കി.")]));
  }
  const { ctx, page, errors } = await open(seed);
  await page.goto(`${BASE}/desk/`);
  await page.waitForTimeout(1000);
  const t0 = Date.now();
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForFunction(() => document.querySelectorAll("main li a[href*='/write/']").length >= 1000, null, { timeout: 30000 }).catch(() => {});
  const ms = Date.now() - t0;
  const n = await page.locator("main li a[href*='/write/']").count();
  console.log(`INFO 1,000 journals: ${n} cards in ${ms} ms`);
  check("1,000 journals render within 3 s", n === 1000 && ms < 3000, `${n} cards, ${ms} ms`);
  const search = page.getByPlaceholder("Search journals");
  const t1 = Date.now();
  await search.fill("divasam 1");
  await page.waitForTimeout(50);
  await page.waitForFunction(() => document.querySelectorAll("main li a[href*='/write/']").length < 1000, null, { timeout: 10000 }).catch(() => {});
  console.log(`INFO Manglish search over 1,000 journals: ${Date.now() - t1} ms, ${await page.locator("main li a[href*='/write/']").count()} cards`);
  // typing speed in the search box: each key must stay quick
  await search.fill("");
  const t2 = Date.now();
  await search.pressSequentially("pathiri", { delay: 0 });
  console.log(`INFO typing 7 letters into search with 1,000 journals: ${Date.now() - t2} ms`);
  check("no page errors (1,000)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 4. a writer in Los Angeles: a journal started at 01:30 in Kerala time ──
{
  // 2026-11-27T20:00Z = 28 Nov 01:30 in Kerala, 27 Nov 12:00 in Los Angeles; titled in Kerala
  const seed = [{ ...journal(30, new Date("2026-11-27T20:00:00Z"), "2026 നവംബർ 28, ശനിയാഴ്ച", [sb("title"), sb("dateline", "2026 നവംബർ 28, ശനിയാഴ്ച"), p("ജോസഫ് ചേട്ടന്റെ ഓട്ടോയിൽ വീട്ടിലെത്തി.")]) }];
  const { ctx, page, errors } = await open(seed, { timezoneId: "America/Los_Angeles" });
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForSelector("main li a[href*='/write/']");
  const card = await page.locator("main li a[href*='/write/']").first().innerText();
  console.log(`INFO LA card for a journal titled in Kerala: ${card.replace(/\s+/g, " ")}`);
  // finding 7: lead put it in Open items (no change), so this only reports
  console.log(`INFO other time zone: the Kerala date title ${card.includes("2026 നവംബർ 28") ? "still shows as the title (open item)" : "no longer shows as the title"}`);
  await page.goto(`${BASE}/print/?journals=1&from=2020-01-01&to=2020-01-02`);
  await page.addInitScript(() => (window.print = () => {}));
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${SHOTS}/print-none.png` });
  const t = await page.locator("body").innerText();
  check("print view with nothing in range says so", /No journals were started/.test(t), t.slice(0, 160).replace(/\s+/g, " "));
  check("print view with nothing in range leaves the loading line (Note)", !/Laying out pages/.test(t), "header keeps '…' and 'Laying out pages…'");
  check("no page errors (tz/print)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 5. search reaches words deep in a journal ──
{
  const c = new Date(2026, 10, 10, 9);
  const blocks = [sb("title"), sb("dateline", line(c))];
  for (let i = 0; i < 12; i++) blocks.push(p(i === 10 ? "വൈകുന്നേരം കടപ്പുറത്ത് അപ്പാപ്പനോടൊപ്പം നടന്നു." : `വരി ${i + 1}: ബസ് വൈകി.`));
  const seed = [journal(40, c, "", blocks), ...[1, 2, 3, 4].map((k) => journal(40 + k, new Date(2026, 10, 10 + k, 9), "", [sb("title"), sb("dateline", line(new Date(2026, 10, 10 + k, 9))), p("ഒന്നുമില്ല.")]))];
  const { ctx, page, errors } = await open(seed);
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForSelector("main li a[href*='/write/']");
  await page.getByPlaceholder("Search journals").fill("kadappurath");
  await page.waitForTimeout(500);
  check("search finds a word in the 11th line of a journal", (await page.locator("main li a[href*='/write/']").count()) === 1, "only the first 8 lines are searched");
  check("no page errors (deep search)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 6. typing right as ‹ is pressed: nothing lands half-way ──
{
  const a = new Date(2026, 10, 20, 9), b = new Date(2026, 10, 21, 9);
  const seed = [journal(50, a, "", [sb("title"), sb("dateline", line(a)), p("ഒന്നാം ദിവസം.")]), journal(51, b, "", [sb("title"), sb("dateline", line(b)), p("രണ്ടാം ദിവസം.")])];
  const { ctx, page, errors } = await open(seed);
  await page.goto(`${BASE}/write/?id=${uuid(51)}`);
  await page.waitForSelector(".ProseMirror");
  await page.waitForTimeout(800);
  await page.locator(".ProseMirror p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" abc", { delay: 5 });
  await page.locator("button[aria-label^='Previous journal']").click();
  await page.keyboard.type("XYZ", { delay: 0 });
  await page.waitForURL((u) => u.searchParams.get("id") === uuid(50), { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const docs = await stored(page);
  const A = JSON.stringify(docs.find((d) => d.id === uuid(50))?.content ?? "");
  const B = JSON.stringify(docs.find((d) => d.id === uuid(51))?.content ?? "");
  const shown = await page.locator(".ProseMirror").innerText();
  check("‹ after typing: the left journal keeps ' abc' (Manglish: അബ്ച്)", B.includes("abc") || B.includes("അബ്ച്"), B.slice(-120));
  check("keys pressed during ‹ never reach the next journal", !A.includes("XYZ") && !shown.includes("XYZ"), shown.slice(0, 80));
  console.log(`INFO keys pressed during ‹ ${B.includes("XYZ") ? "were saved in the journal being left" : "were dropped (editor read-only while saving)"}`);
  check("no page errors (typing during ‹)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
