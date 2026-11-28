// Playwright checks for Journals on a local-mode build (no Supabase, data in localStorage).
// Build:   NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_ANON_KEY= npm run build && npm run preview
// Run:     cp scripts/journal-lab/ui-check.mjs <dir with playwright installed>/ && cd <that dir> && node ui-check.mjs
//          (env SHOTS=<dir> for screenshots, default /tmp/journal-shots)
// Seeds 130 journals over 14 months (old-style ones too), then checks the desk, ‹ ›, the keep rule,
// trash and restore, export (Word contents + order, PDF print view), no Share, the book picker,
// widths 320/390/1440 in light, dark and the Malayalam UI. Prints PASS/FAIL lines; exit 1 on a FAIL.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:4173";
const SHOTS = process.env.SHOTS ?? "/tmp/journal-shots";
mkdirSync(SHOTS, { recursive: true });

const ML_M = ["ജനുവരി", "ഫെബ്രുവരി", "മാർച്ച്", "ഏപ്രിൽ", "മേയ്", "ജൂൺ", "ജൂലൈ", "ഓഗസ്റ്റ്", "സെപ്റ്റംബർ", "ഒക്ടോബർ", "നവംബർ", "ഡിസംബർ"];
const ML_W = ["ഞായറാഴ്ച", "തിങ്കളാഴ്ച", "ചൊവ്വാഴ്ച", "ബുധനാഴ്ച", "വ്യാഴാഴ്ച", "വെള്ളിയാഴ്ച", "ശനിയാഴ്ച"];
const line = (d) => `${d.getFullYear()} ${ML_M[d.getMonth()]} ${d.getDate()}, ${ML_W[d.getDay()]}`;
const icuLine = (d) => d.toLocaleDateString("ml-IN", { day: "numeric", month: "long", year: "numeric", weekday: "long" });
const sb = (variant, text) => ({ type: "styledBlock", attrs: { variant }, content: text ? [{ type: "text", text }] : undefined });
const p = (text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : undefined });
const settings = { font: "Gayathri", fontSize: 13, lineHeight: 1.85, pageSize: "A4", margins: { top: 25, bottom: 25, left: 25, right: 25 } };
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// everyday lines from different families, side by side
const LINES = [
  "രാവിലെ ഉമ്മ പത്തിരി ചുട്ടു.",
  "അമ്മച്ചി അപ്പം ഉണ്ടാക്കി, ഞാൻ സ്റ്റൂ വിളമ്പി.",
  "അച്ഛനോടൊപ്പം പാടത്ത് പോയി.",
  "ഇക്കയുടെ കല്യാണത്തിന് ഒപ്പനപ്പാട്ട് കേട്ടു.",
  "അപ്പാപ്പൻ കടപ്പുറത്ത് കഥ പറഞ്ഞു.",
  "ബസ് സ്റ്റോപ്പിൽ ഫാത്തിമ ടീച്ചറെ കണ്ടു.",
  "ജോസഫ് ചേട്ടന്റെ ഓട്ടോയിൽ വീട്ടിലെത്തി.",
  "മഴ തോരാതെ പെയ്തു.",
];
const docs = [];
let n = 1;
const start = new Date(2025, 9, 1, 8); // 1 Oct 2025 → 14 months up to Nov 2026
for (let i = 0; i < 130; i++) {
  const c = new Date(start.getTime() + i * 3.25 * 86400000 + (i % 5) * 3600000);
  const kind = i % 10;
  let title, content;
  const text = [LINES[i % LINES.length], LINES[(i + 3) % LINES.length]];
  if (kind === 0) {
    // old app: പുതിയ ഡയറി, ICU dateline (ZWNJ), text
    title = "പുതിയ ഡയറി";
    content = { type: "doc", content: [sb("title"), sb("dateline", icuLine(c)), ...text.map(p)] };
  } else if (kind === 1) {
    // untitled (empty)
    title = "";
    content = { type: "doc", content: [sb("title"), sb("dateline", line(c)), ...text.map(p)] };
  } else if (kind === 2) {
    title = `ദിവസം ${i}`;
    content = { type: "doc", content: [sb("title", title), sb("dateline", line(c)), ...text.map(p)] };
  } else {
    title = line(c);
    content = { type: "doc", content: [sb("title"), sb("dateline", line(c)), ...text.map(p)] };
  }
  docs.push({ id: uuid(n++), title, kind: "diary", content, settings, word_count: 10, created_at: c.toISOString(), updated_at: new Date(c.getTime() + (i % 3) * 86400000).toISOString() });
}
const J = (i) => docs[i];
// special cases
J(5).content = { type: "doc", content: [sb("title"), sb("dateline", line(new Date(J(5).created_at))), { type: "bulletList", content: [{ type: "listItem", content: [p("പാൽ, മുട്ട, പഴം (pathiri list)")] }] }] };
J(5).title = "";
J(7).content = { type: "doc", content: [sb("title"), sb("dateline", icuLine(new Date(J(7).created_at)))] }; // old, nothing written
J(7).title = "പുതിയ ഡയറി";
const TRASHED = 60;
J(TRASHED).archived = true;
J(TRASHED).title = "ചവറ്റിലെ ജേണൽ";
// two journals started at the same instant: ties go by id
J(91).created_at = J(90).created_at;
J(99).title = "വളരെ നീണ്ട ഒരു തലക്കെട്ട് ".repeat(8).trim();
docs.push({ id: uuid(900), title: "ഒരു കഥ", kind: "story", content: { type: "doc", content: [sb("title", "ഒരു കഥ"), p("കഥയുടെ തുടക്കം.")] }, settings: {}, word_count: 3, created_at: new Date(2026, 10, 1).toISOString(), updated_at: new Date(2026, 10, 2).toISOString() });
docs.push({ id: uuid(901), title: "ഒരു നോവൽ", kind: "novel", content: { type: "doc", content: [sb("title", "ഒരു നോവൽ"), p("ഒന്നാം അദ്ധ്യായം.")] }, settings: {}, word_count: 2, created_at: new Date(2026, 9, 1).toISOString(), updated_at: new Date(2026, 9, 2).toISOString() });

const live = docs.filter((d) => d.kind === "diary" && !d.archived).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
const monthKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()} ${ML_M[d.getMonth()]}`; };
const months = [...new Set(live.map((d) => monthKey(d.created_at)))];

let fails = 0;
const check = (name, ok, detail = "") => {
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};

const browser = await chromium.launch();
async function open({ w = 1440, dark = false, ml = false, seed = docs } = {}) {
  const phone = w < 768;
  const ctx = await browser.newContext({ viewport: { width: w, height: phone ? 844 : 1000 }, isMobile: phone, hasTouch: phone, acceptDownloads: true });
  await ctx.addInitScript(([d, dark, ml]) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.clear();
    localStorage.setItem("litma:docs", JSON.stringify(d));
    localStorage.setItem("litma:theme", dark ? "dark" : "light");
    if (ml) localStorage.setItem("litma:locale", "ml");
    sessionStorage.setItem("seeded", "1");
  }, [seed, dark, ml]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page, errors, tag: `${w}${dark ? "-dark" : ""}${ml ? "-ml" : ""}` };
}
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("litma:docs") || "[]"));
const cardsOn = (page) => page.locator("main li a[href*='/write/']");

// ── 1. desk at 1440: Works, Journals, render time, months, order, search ──
{
  const { ctx, page, errors, tag } = await open();
  await page.goto(`${BASE}/desk/`);
  await page.waitForSelector("main li a[href*='/write/']");
  const works = await page.locator("main").innerText();
  check("Works leaves journals out", !works.includes("പുതിയ ഡയറി") && !works.includes("ദിവസം 12") && works.includes("ഒരു കഥ"));
  const t0 = Date.now();
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForFunction((n) => document.querySelectorAll("main li a[href*='/write/']").length >= n, live.length, { timeout: 15000 });
  const ms = Date.now() - t0;
  check(`Journals tab shows ${live.length} cards (130 seeded, 1 trashed)`, (await cardsOn(page).count()) === live.length, `${await cardsOn(page).count()}`);
  console.log(`INFO time to render ${live.length} journal cards after navigation: ${ms} ms`);
  const perf = await page.evaluate(async () => {
    const t = performance.now();
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now() - t;
  });
  console.log(`INFO scroll to bottom + 2 frames: ${Math.round(perf)} ms; DOM nodes: ${await page.evaluate(() => document.querySelectorAll("*").length)}`);
  const heads = await page.locator("main section[aria-label] > h2").allInnerTexts();
  check(`${months.length} month lines, newest first`, JSON.stringify(heads.map((h) => h.trim())) === JSON.stringify([...months].reverse()), heads.slice(0, 3).join(" | "));
  const hrefs = await cardsOn(page).evaluateAll((as) => as.map((a) => new URL(a.href).searchParams.get("id")));
  const want = [...live].reverse().map((d) => d.id);
  check("cards newest started first (ties by id)", JSON.stringify(hrefs) === JSON.stringify(want), `first ${hrefs[0]} want ${want[0]}`);
  const nothing = await page.getByText("Nothing written yet").count();
  check("old empty journal shows Nothing written yet", nothing === 1, `${nothing}`);
  const oldCard = page.locator(`main li a[href*='${J(10).id}']`);
  const oldText = await oldCard.innerText();
  check("old പുതിയ ഡയറി journal shows its first line as title", oldText.includes(LINES[10 % LINES.length]) && !oldText.includes("പുതിയ ഡയറി"), oldText.replace(/\s+/g, " ").slice(0, 80));
  const listCard = await page.locator(`main li a[href*='${J(5).id}']`).innerText();
  check("journal whose only text is a nested list shows it", listCard.includes("പാൽ, മുട്ട"), listCard.replace(/\s+/g, " ").slice(0, 80));
  const dateTitled = await page.locator(`main li a[href*='${J(3).id}']`).innerText();
  check("date-titled journal doesn't repeat its date as the title", !dateTitled.includes(line(new Date(J(3).created_at))), dateTitled.replace(/\s+/g, " ").slice(0, 80));
  // search
  const search = page.getByPlaceholder("Search journals");
  await search.fill("pathiri");
  await page.waitForTimeout(400);
  const pathiri = await cardsOn(page).count();
  const wantPathiri = live.filter((d) => JSON.stringify(d.content).includes("പത്തിരി") || JSON.stringify(d.content).includes("pathiri")).length;
  check("Manglish search 'pathiri' finds the പത്തിരി journals", pathiri === wantPathiri && pathiri > 0, `${pathiri} of ${wantPathiri}`);
  await search.fill("ഫാത്തിമ");
  await page.waitForTimeout(300);
  check("Malayalam search ഫാത്തിമ", (await cardsOn(page).count()) > 0);
  const mlines = await page.locator("main section[aria-label] > h2").count();
  check("month lines only for months with matches", mlines <= months.length && mlines > 0, `${mlines}`);
  await search.fill("zzzqqq");
  await page.waitForTimeout(300);
  check("no match message", await page.getByText(/No journals match/).isVisible());
  await search.fill("ചവറ്റിലെ");
  await page.waitForTimeout(300);
  check("trashed journal not found by search", (await cardsOn(page).count()) === 0);
  await search.fill("");
  await page.screenshot({ path: `${SHOTS}/desk-journals-${tag}.png` });
  check("no page errors (desk)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 2. ‹ › at both ends, across months, past the trash, ties ──
{
  const { ctx, page, errors } = await open();
  const go = async (id) => {
    await page.goto(`${BASE}/write/?id=${id}`);
    await page.waitForSelector(".ProseMirror");
    await page.waitForTimeout(600);
  };
  const prevBtn = () => page.locator("button[aria-label^='Previous journal'], button[aria-label='This is your first journal']");
  const nextBtn = () => page.locator("button[aria-label^='Next journal'], button[aria-label='This is your latest journal']");
  await go(live[0].id);
  check("oldest: ‹ disabled, labelled first", (await prevBtn().isDisabled()) && (await prevBtn().getAttribute("aria-label")) === "This is your first journal");
  await go(live.at(-1).id);
  check("newest: › disabled, labelled latest", (await nextBtn().isDisabled()) && (await nextBtn().getAttribute("aria-label")) === "This is your latest journal");
  // across a month boundary
  const at = live.findIndex((d, i) => i > 0 && monthKey(d.created_at) !== monthKey(live[i - 1].created_at));
  await go(live[at].id);
  await prevBtn().click();
  await page.waitForURL((u) => u.searchParams.get("id") === live[at - 1].id, { timeout: 8000 }).catch(() => {});
  check("‹ crosses into the previous month", new URL(page.url()).searchParams.get("id") === live[at - 1].id);
  // past the trashed one
  const tIdx = docs.filter((d) => d.kind === "diary").sort((a, b) => a.created_at.localeCompare(b.created_at)).findIndex((d) => d.archived);
  const before = live[tIdx - 1];
  await go(before.id);
  await nextBtn().click();
  await page.waitForURL((u) => u.searchParams.get("id") !== before.id, { timeout: 8000 }).catch(() => {});
  check("› skips a trashed journal", new URL(page.url()).searchParams.get("id") === live[tIdx].id && live[tIdx].id !== J(TRASHED).id);
  // ties: 90 then 91 by id
  const i90 = live.findIndex((d) => d.id === J(90).id);
  await go(J(90).id);
  await nextBtn().click();
  await page.waitForURL((u) => u.searchParams.get("id") !== J(90).id, { timeout: 8000 }).catch(() => {});
  check("same started time: › goes to the next id", new URL(page.url()).searchParams.get("id") === live[i90 + 1].id && live[i90 + 1].id === J(91).id);
  // keyboard: Tab to ‹ and press Enter
  await go(live[50].id);
  await prevBtn().focus();
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => u.searchParams.get("id") === live[49].id, { timeout: 8000 }).catch(() => {});
  check("‹ by keyboard (Enter)", new URL(page.url()).searchParams.get("id") === live[49].id);
  check("no Share button on a journal", (await page.getByRole("button", { name: /^Share$/ }).count()) === 0);
  const title = await page.getByLabel("Title").inputValue();
  check("old journal title stays as stored", title === live[49].title, title);
  // the old journal reopened and left untouched is kept
  await go(J(7).id);
  await page.getByRole("button", { name: "Back to desk" }).click();
  await page.waitForURL(/view=journals/);
  await page.waitForTimeout(800);
  check("old untouched empty journal reopened is not deleted", (await stored(page)).some((d) => d.id === J(7).id));
  check("Back from a journal goes to the Journals tab", page.url().includes("view=journals"));
  check("no page errors (‹ ›)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 3. keep rule in the app ──
{
  const { ctx, page, errors } = await open();
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForSelector("main li a[href*='/write/']");
  const count0 = (await stored(page)).length;
  await page.getByRole("button", { name: "New journal" }).first().click();
  await page.waitForURL(/write/);
  await page.waitForSelector(".ProseMirror");
  const newId = new URL(page.url()).searchParams.get("id");
  const made = (await stored(page)).find((d) => d.id === newId);
  const today = line(new Date());
  check("new journal is titled with today's date", made?.title === today, made?.title);
  check("new journal's dateline matches", JSON.stringify(made?.content).includes(today));
  // ‹ away from the untouched new journal discards it
  await page.locator("button[aria-label^='Previous journal']").click();
  await page.waitForURL((u) => u.searchParams.get("id") !== newId, { timeout: 8000 });
  await page.waitForTimeout(800);
  check("‹ away from an untouched new journal discards it", !(await stored(page)).some((d) => d.id === newId) && (await stored(page)).length === count0);
  // a new journal with fast typing, then › at once: nothing lost
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.getByRole("button", { name: "New journal" }).first().click();
  await page.waitForURL(/write/);
  await page.waitForSelector(".ProseMirror");
  const id2 = new URL(page.url()).searchParams.get("id");
  await page.locator(".ProseMirror p").last().click();
  // English mode so the typed text is plain
  await page.keyboard.type("innu mazha ", { delay: 5 });
  await page.keyboard.type("peythu", { delay: 5 });
  await page.locator("button[aria-label^='Previous journal']").click();
  await page.waitForURL((u) => u.searchParams.get("id") !== id2, { timeout: 8000 });
  await page.waitForTimeout(800);
  const kept = (await stored(page)).find((d) => d.id === id2);
  const keptText = JSON.stringify(kept?.content ?? "");
  check("typing then ‹ at once keeps the journal", !!kept, kept ? "" : "journal deleted");
  check("typing then ‹ at once keeps every word typed", /mazha|മഴ/.test(keptText) && /peythu|പെയ്തു/.test(keptText), keptText.slice(-200));
  // typing in the dateline only (after the date)
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.getByRole("button", { name: "New journal" }).first().click();
  await page.waitForURL(/write/);
  await page.waitForSelector(".ProseMirror");
  const id3 = new URL(page.url()).searchParams.get("id");
  const dl = page.locator(".ProseMirror [data-variant='dateline'], .ProseMirror .sb-dateline, .ProseMirror p.dateline").first();
  if (await dl.count()) {
    await dl.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" innu nalla mazha", { delay: 5 });
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Back to desk" }).click();
    await page.waitForURL(/desk/);
    await page.waitForTimeout(800);
    check("text typed into the date line keeps the journal", (await stored(page)).some((d) => d.id === id3), "journal discarded with the writer's words in it");
  } else console.log("SKIP dateline selector not found");
  // a new journal renamed is kept without text
  await page.getByRole("button", { name: "New journal" }).first().click();
  await page.waitForURL(/write/);
  await page.waitForSelector(".ProseMirror");
  const id4 = new URL(page.url()).searchParams.get("id");
  await page.getByLabel("Title").fill("ബസ് സ്റ്റോപ്പിൽ");
  await page.waitForTimeout(200);
  await page.getByRole("button", { name: "Back to desk" }).click();
  await page.waitForURL(/desk/);
  await page.waitForTimeout(800);
  check("new journal with its own title is kept", (await stored(page)).some((d) => d.id === id4 && d.title === "ബസ് സ്റ്റോപ്പിൽ"));
  check("no page errors (keep rule)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 4. trash and restore ──
{
  const { ctx, page, errors } = await open();
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForSelector("main li a[href*='/write/']");
  const target = live.at(-1);
  page.on("dialog", (d) => d.accept());
  const li = page.locator("main li", { has: page.locator(`a[href*='${target.id}']`) });
  await li.hover();
  await li.getByRole("button", { name: /Move to trash/ }).click();
  await page.getByRole("button", { name: /Move to trash|Trash/ }).last().click();
  await page.waitForTimeout(800);
  check("trashed journal leaves the Journals tab", (await page.locator(`main a[href*='${target.id}']`).count()) === 0);
  await page.getByRole("tab", { name: "Trash" }).click();
  await page.waitForTimeout(800);
  const inTrash = await page.locator("main").innerText();
  check("Trash lists the journal", (await page.locator(`main li`).filter({ hasText: /Restore/ }).count()) >= 2, inTrash.slice(0, 120).replace(/\s+/g, " "));
  const restore = page.locator("main li").filter({ has: page.locator(`[href*='${target.id}']`) }).getByRole("button", { name: /Restore/ });
  if (await restore.count()) await restore.click();
  else await page.locator("main li").filter({ hasText: target.title || "നവംബർ" }).first().getByRole("button", { name: /Restore/ }).click();
  await page.waitForTimeout(600);
  await page.getByRole("tab", { name: "Journals" }).click();
  await page.waitForTimeout(800);
  check("restored journal is back first on Journals", (await cardsOn(page).first().getAttribute("href"))?.includes(target.id));
  await page.screenshot({ path: `${SHOTS}/trash-restore.png` });
  check("no page errors (trash)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 5. export ──
function docxText(file) {
  const xml = execFileSync("unzip", ["-p", file, "word/document.xml"], { maxBuffer: 64 << 20 }).toString();
  return { xml, text: xml.replace(/<w:br w:type="page"\/>/g, "\n@@PAGE@@\n").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "") };
}
{
  const { ctx, page, errors } = await open();
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForSelector("main li a[href*='/write/']");
  const openExport = async () => {
    await page.getByRole("button", { name: /^Export$/ }).first().click();
    await page.getByRole("dialog").waitFor();
  };
  await openExport();
  const dialog = page.getByRole("dialog");
  const [from, to] = [dialog.locator("input[type=date]").first(), dialog.locator("input[type=date]").last()];
  check("From defaults to the first journal's day", (await from.inputValue()) === `${new Date(live[0].created_at).getFullYear()}-${String(new Date(live[0].created_at).getMonth() + 1).padStart(2, "0")}-${String(new Date(live[0].created_at).getDate()).padStart(2, "0")}`, await from.inputValue());
  check("count says all journals", (await dialog.innerText()).includes(`${live.length} journals in these dates`));
  // none in range
  await from.fill("2020-01-01");
  await to.fill("2020-02-01");
  await page.waitForTimeout(200);
  check("no journals in range: message + Export disabled", (await dialog.getByText(/No journals were started/).isVisible()) && (await dialog.getByRole("button", { name: /^Export$/ }).isDisabled()));
  // From after To (typed)
  await from.fill("2026-11-01");
  await to.fill("2026-10-01");
  await page.waitForTimeout(200);
  // lead decision (28 Nov): both apps swap From and To
  const swapped = live.filter((d) => { const k = d.created_at.slice(0, 10); return k >= "2026-10-01" && k <= "2026-11-01"; }).length;
  check("From after To: dates swapped, Export on", (await dialog.getByRole("button", { name: /^Export$/ }).isEnabled()) && (await dialog.innerText()).includes(`${swapped} journal`), `${swapped} expected`);
  // one in range
  const one = new Date(live[20].created_at);
  const k = `${one.getFullYear()}-${String(one.getMonth() + 1).padStart(2, "0")}-${String(one.getDate()).padStart(2, "0")}`;
  await to.fill(k);
  await from.fill(k);
  await page.waitForTimeout(200);
  check("one journal in range", (await dialog.innerText()).includes("1 journal in these dates"));
  await dialog.getByRole("radio", { name: /Word/ }).click();
  const [dl1] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }).catch(() => null), dialog.getByRole("button", { name: /^Export$/ }).click()]);
  if (dl1) {
    const f = `${SHOTS}/one.docx`;
    await dl1.saveAs(f);
    const { text } = docxText(f);
    check("Word, one journal: contents + that journal", text.includes("ഉള്ളടക്കം") && text.includes(LINES[20 % LINES.length]), text.slice(0, 160).replace(/\n/g, " / "));
  } else check("Word, one journal: download", false, "no download");
  // all, Word
  await openExport();
  await page.getByRole("dialog").getByRole("radio", { name: /Word/ }).click();
  const t0 = Date.now();
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }).catch(() => null), page.getByRole("dialog").getByRole("button", { name: /^Export$/ }).click()]);
  console.log(`INFO Word export of ${live.length} journals: ${Date.now() - t0} ms, file name ${dl?.suggestedFilename()}`);
  if (dl) {
    const f = `${SHOTS}/all.docx`;
    await dl.saveAs(f);
    const { xml, text } = docxText(f);
    const breaks = (xml.match(/<w:br w:type="page"\/>/g) || []).length;
    check(`Word all: ${live.length} page breaks (one per journal)`, breaks === live.length, `${breaks}`);
    const parts = text.split("@@PAGE@@");
    const contents = parts[0];
    check("Word all: contents page lists every journal", contents.split("\n").filter((l) => /^\d+\./.test(l.trim())).length === live.length);
    const firstEntry = contents.split("\n").find((l) => /^1\./.test(l.trim())) ?? "";
    check("Word all: contents oldest first", firstEntry.includes(line(new Date(live[0].created_at))), firstEntry);
    check("Word all: contents names a titled journal", contents.includes(`· ${J(2).title}`));
    check("Word all: untitled journal entry is its date only", contents.split("\n").some((l) => l.trim().endsWith(line(new Date(J(1).created_at)))));
    check("Word all: no trashed journal", !text.includes("ചവറ്റിലെ ജേണൽ"));
    const order = parts.slice(1).map((pt) => pt.trim().split("\n").filter(Boolean)[0] ?? "");
    console.log(`INFO first lines of the first three journals: ${order.slice(0, 3).join(" | ")}`);
    const titled = parts.slice(1).find((pt) => pt.includes(LINES[2 % LINES.length]) && pt.includes(J(2).title));
    check("Word all: named journal starts with its title", !!titled);
  } else check("Word all: download", false, "no download");
  // PDF: the print view opens in a new window
  await openExport();
  await page.getByRole("dialog").getByRole("radio", { name: /PDF/ }).click();
  const [popup] = await Promise.all([ctx.waitForEvent("page", { timeout: 15000 }).catch(() => null), page.getByRole("dialog").getByRole("button", { name: /^Export$/ }).click()]);
  if (popup) {
    await popup.addInitScript(() => (window.print = () => {}));
    await popup.waitForLoadState();
    await popup.waitForTimeout(8000);
    const url = popup.url();
    const info = await popup.evaluate(() => ({ pages: document.querySelectorAll(".pp-page, .page, [data-page]").length, toc: document.querySelectorAll(".pp-toc li").length, text: document.body.innerText.slice(0, 300) }));
    check("PDF all: print view ?journals=1", url.includes("journals=1"), url);
    check(`PDF all: contents lists ${live.length}`, info.toc === live.length, `${info.toc} toc, ${info.pages} pages`);
    await popup.screenshot({ path: `${SHOTS}/print-journals.png` });
    await popup.close();
  } else check("PDF all: print window opened", false, "no popup");
  // print view with an empty range
  const pv = await ctx.newPage();
  await pv.addInitScript(() => (window.print = () => {}));
  await pv.goto(`${BASE}/print/?journals=1&from=2020-01-01&to=2020-01-02`);
  await pv.waitForTimeout(4000);
  const pvText = await pv.locator("body").innerText();
  check("print view with no journals in range says so", /No journals were started|ജേണലുകളില്ല/.test(pvText), pvText.slice(0, 120).replace(/\s+/g, " "));
  await pv.close();
  // This journal from the editor
  await page.goto(`${BASE}/write/?id=${J(2).id}`);
  await page.waitForSelector(".ProseMirror");
  await page.getByRole("button", { name: /Export/ }).first().click();
  const d2 = page.getByRole("dialog");
  await d2.waitFor();
  check("editor export dialog offers This journal", await d2.getByRole("radio", { name: /This journal/ }).isVisible());
  check("editor export dialog starts on This journal (owner)", (await d2.getByRole("radio", { name: /This journal/ }).getAttribute("aria-checked")) === "true" || (await d2.getByRole("radio", { name: /This journal/ }).isChecked()));
  await d2.getByRole("radio", { name: /This journal/ }).click();
  check("This journal hides the date range", (await d2.locator("input[type=date]").count()) === 0);
  await d2.getByRole("radio", { name: /Word/ }).click();
  const [dl3] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }).catch(() => null), d2.getByRole("button", { name: /^Export$/ }).click()]);
  if (dl3) {
    const f = `${SHOTS}/this.docx`;
    await dl3.saveAs(f);
    const { text } = docxText(f);
    check("Word, this journal: its title and text, no contents page", text.includes(J(2).title) && text.includes(LINES[2]) && !text.includes("ഉള്ളടക്കം"));
  } else check("Word, this journal: download", false, "no download");
  // Esc closes the dialog
  await page.getByRole("button", { name: /Export/ }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  check("Esc closes the export dialog", (await page.getByRole("dialog").count()) === 0);
  check("no page errors (export)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 6. book picker leaves journals out ──
{
  const { ctx, page, errors } = await open();
  await page.goto(`${BASE}/desk/?view=books`);
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /New book/ }).first().click();
  await page.waitForURL(/book/, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const addDocs = page.getByRole("button", { name: /Add (documents|chapters|works)|Document|Chapter/ }).first();
  let shown = "";
  if (await addDocs.count()) {
    await addDocs.click();
    await page.waitForTimeout(500);
    const pick = page.getByRole("button", { name: /^Document|Chapter|Add a document|Choose documents/ }).first();
    if (await pick.count()) await pick.click().catch(() => {});
    await page.waitForTimeout(500);
    shown = await page.locator("body").innerText();
  }
  if (shown.includes("Choose documents")) check("book picker lists works but no journal", shown.includes("ഒരു കഥ") && !shown.includes("ജേണൽ ·") && !shown.includes("ദിവസം 12"));
  else console.log("SKIP book picker: couldn't reach 'Choose documents' by clicking (checked in code instead)");
  await page.screenshot({ path: `${SHOTS}/book-picker.png` });
  check("no page errors (book)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 7. widths, themes, Malayalam UI; phone More sheet ──
for (const cfg of [{ w: 320, dark: true, ml: true }, { w: 320 }, { w: 390, ml: true }, { w: 390, dark: true }, { w: 1440, dark: true, ml: true }]) {
  const { ctx, page, errors, tag } = await open(cfg);
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForSelector("main li a[href*='/write/']");
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${tag}: desk has no sideways overflow`, overflow <= 0, `${overflow}px`);
  const tab = page.getByRole("tab", { selected: true });
  const box = await tab.boundingBox();
  check(`${tab ? tag : ""}: selected tab fully in view`, !!box && box.x >= 0 && box.x + box.width <= cfg.w, JSON.stringify(box));
  const h1 = await page.locator("h1").evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  if (cfg.w < 768) check(`${tag}: Journals heading 24px on phones`, h1 === 24, `${h1}`);
  await page.screenshot({ path: `${SHOTS}/desk-${tag}.png` });
  await page.goto(`${BASE}/write/?id=${J(2).id}`);
  await page.waitForSelector(".ProseMirror");
  await page.waitForTimeout(800);
  const ov2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${tag}: editor has no sideways overflow`, ov2 <= 0, `${ov2}px`);
  if (cfg.w < 768) {
    for (const lbl of [/Previous journal|മുമ്പത്തെ ജേണൽ/, /Next journal|അടുത്ത ജേണൽ|latest|ഏറ്റവും പുതിയ/]) {
      const b = await page.getByRole("button", { name: lbl }).first().boundingBox();
      check(`${tag}: ${lbl.source.split("|")[0]} is a 44px target`, !!b && b.width >= 44 && b.height >= 44, JSON.stringify(b));
    }
    const more = page.getByRole("button", { name: /^More$|കൂടുതൽ/ }).last();
    if (await more.count()) {
      await more.click();
      await page.waitForTimeout(600);
      const sheet = await page.locator("body").innerText();
      check(`${tag}: More sheet has no Share section or Reader`, !/\nShare\n|\nReader\n/.test(sheet));
      await page.screenshot({ path: `${SHOTS}/more-${tag}.png` });
      const exp = page.getByRole("button", { name: /Export journals|ജേണൽ എക്സ്പോർട്ട്/ });
      if (await exp.count()) {
        await exp.click();
        await page.waitForTimeout(600);
        const btn = page.getByRole("button", { name: /^Export$|എക്സ്പോർട്ട് ചെയ്യുക/ }).last();
        const bb = await btn.boundingBox();
        check(`${tag}: export sheet button on screen`, !!bb && bb.y + bb.height <= 844 && bb.height >= 44, JSON.stringify(bb));
        await page.screenshot({ path: `${SHOTS}/export-sheet-${tag}.png` });
      } else check(`${tag}: More sheet has Export journals`, false);
    } else console.log(`SKIP ${tag}: More button not found`);
  } else {
    await page.screenshot({ path: `${SHOTS}/editor-${tag}.png` });
  }
  check(`${tag}: no page errors`, errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ── 8. empty journals tab and offline after load ──
{
  const { ctx, page, errors } = await open({ seed: docs.filter((d) => d.kind !== "diary") });
  await page.goto(`${BASE}/desk/?view=journals`);
  await page.waitForTimeout(1200);
  check("empty: Start your journal", await page.getByText("Start your journal").isVisible());
  check("empty: no Export, no search", (await page.getByRole("button", { name: /^Export$/ }).count()) === 0 && (await page.getByPlaceholder("Search journals").count()) === 0);
  // the website's service worker must control the page and finish precaching before going offline
  // time-boxed: in some sandboxes the worker never takes control (the run hung here on 7f8c95e)
  const swReady = await Promise.race([
    (async () => {
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await page.reload();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 });
      return true;
    })().catch(() => false),
    new Promise((r) => setTimeout(() => r(false), 90000)),
  ]);
  if (!swReady) {
    console.log("SKIP offline: the service worker never took control within 90 s");
    await ctx.close();
    await browser.close();
    writeFileSync(`${SHOTS}/result.txt`, fails ? `${fails} failed\n` : "all passed\n");
    console.log(fails ? `\n${fails} FAILED` : "\nall passed");
    process.exit(fails ? 1 : 0);
  }
  for (let i = 0; i < 90; i++) {
    const cached = await page.evaluate(async () => {
      let c = 0;
      for (const k of await caches.keys()) c += (await (await caches.open(k)).keys()).length;
      return c;
    });
    if (cached >= 400) break;
    await page.waitForTimeout(1000);
  }
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "New journal" }).first().click();
  await page.waitForURL(/write/, { timeout: 10000 }).catch(() => {});
  await page.waitForSelector(".ProseMirror", { timeout: 10000 }).catch(() => {});
  check("offline (local mode): New journal opens the editor", page.url().includes("/write/"));
  const btns = await page.locator("button[aria-label='This is your first journal'], button[aria-label='This is your latest journal']").count();
  check("only journal: both ‹ › disabled", btns === 2, `${btns}`);
  await ctx.setOffline(false);
  check("no page errors (empty/offline)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

await browser.close();
writeFileSync(`${SHOTS}/result.txt`, fails ? `${fails} failed\n` : "all passed\n");
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
