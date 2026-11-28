// Tester's edge cases for the shared journal helpers (packages/shared/src/forms.ts), beside
// journal-check.ts (the dev's contract cases). Run in several zones:
//   for z in Asia/Kolkata UTC America/Los_Angeles Pacific/Kiritimati; do TZ=$z node --experimental-transform-types scripts/journal-lab/journal-edge.ts; done
// Cases marked KNOWN are failures reported to web-dev in docs/work/journals.md (Tests); they are
// counted separately so the script shows them without hiding new failures.
import {
  todayLine,
  journalDay,
  shortDate,
  monthLine,
  journalTitle,
  isUntitledJournal,
  keepOnClose,
  starterContent,
  isDateLine,
  journalPreview,
  sameDay,
  hasWriting,
} from "../../packages/shared/src/forms.ts";

let fails = 0;
let known = 0;
const eq = (name: string, got: unknown, want: unknown, knownBug?: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) knownBug ? known++ : fails++;
  const tag = ok ? "ok   " : knownBug ? "KNOWN" : "FAIL ";
  console.log(`${tag} ${name}: ${JSON.stringify(got)}${ok ? "" : ` (want ${JSON.stringify(want)})${knownBug ? ` [${knownBug}]` : ""}`}`);
};
console.log(`TZ=${process.env.TZ ?? "(system)"}`);

// ── dates: midnight, year end, leap day, every month and weekday ──
eq("midnight is the same day", todayLine(new Date(2026, 10, 28, 0, 0, 0)), "2026 നവംബർ 28, ശനിയാഴ്ച");
eq("23:59:59.999 is the same day", todayLine(new Date(2026, 10, 28, 23, 59, 59, 999)), "2026 നവംബർ 28, ശനിയാഴ്ച");
eq("sameDay midnight / last ms", sameDay(new Date(2026, 10, 28, 0, 0), new Date(2026, 10, 28, 23, 59, 59, 999)), true);
eq("sameDay across midnight", sameDay(new Date(2026, 10, 28, 23, 59), new Date(2026, 10, 29, 0, 0)), false);
eq("31 Dec", todayLine(new Date(2026, 11, 31)), "2026 ഡിസംബർ 31, വ്യാഴാഴ്ച");
eq("leap day 2028", todayLine(new Date(2028, 1, 29)), "2028 ഫെബ്രുവരി 29, ചൊവ്വാഴ്ച");
eq("leap day block", journalDay(new Date(2028, 1, 29)), { day: 29, month: "ഫെബ്രു", weekday: "ചൊവ്വ" });
eq("shortDate: last year seen on 1 Jan", shortDate(new Date(2026, 11, 31, 23, 0), new Date(2027, 0, 1, 0, 5)), "31 ഡിസം 2026");
eq("shortDate: next year (clock wrong)", shortDate(new Date(2027, 0, 1), new Date(2026, 11, 31)), "1 ജനു 2027");
eq("monthLine across the year", [monthLine(new Date(2026, 11, 31)), monthLine(new Date(2027, 0, 1))], ["2026 ഡിസംബർ", "2027 ജനുവരി"]);
const months = Array.from({ length: 12 }, (_, m) => monthLine(new Date(2026, m, 15)).split(" ")[1]);
eq("all months, no ZWNJ/ZWJ", months.some((m) => /[‌‍]/.test(m)), false);
eq("every weekday (Sun 29 Nov .. Sat 5 Dec)", Array.from({ length: 7 }, (_, i) => journalDay(new Date(2026, 10, 29 + i)).weekday), ["ഞായർ", "തിങ്കൾ", "ചൊവ്വ", "ബുധൻ", "വ്യാഴം", "വെള്ളി", "ശനി"]);
eq("ISO string input = Date input", todayLine(new Date(2026, 10, 28, 9).toISOString()), todayLine(new Date(2026, 10, 28, 9)));
eq("epoch ms input", todayLine(new Date(2026, 10, 28, 9).getTime()), "2026 നവംബർ 28, ശനിയാഴ്ച");

// a Supabase created_at for 01:30 in Kerala on 28 Nov is 20:00 UTC on 27 Nov: the day is the device's
const ist0130 = "2026-11-27T20:00:00+00:00";
const tz = process.env.TZ ?? "";
if (tz === "Asia/Kolkata") {
  eq("IST: 01:30 created_at is the 28th", todayLine(ist0130), "2026 നവംബർ 28, ശനിയാഴ്ച");
  eq("IST: its date title is untitled", isUntitledJournal("2026 നവംബർ 28, ശനിയാഴ്ച", ist0130), true);
}
if (tz === "UTC") {
  eq("UTC: the same journal reads the 27th", todayLine(ist0130), "2026 നവംബർ 27, വെള്ളിയാഴ്ച");
  // the writer's IST title no longer matches: the same journal counts as named on a UTC device (or the Edge server)
  eq("UTC: IST date title counts as named", isUntitledJournal("2026 നവംബർ 28, ശനിയാഴ്ച", ist0130), false);
}

// ── isUntitledJournal: forms of the date and old titles ──
const c = new Date(2026, 10, 28, 9, 30).toISOString();
eq("old ICU title (ZWNJ in weekday)", isUntitledJournal("2026 നവംബർ 28, ശനിയാഴ്‌ച", c), true);
eq("ICU October title (ZWNJ in month)", isUntitledJournal("2026 ഒക്‌ടോബർ 4, ഞായറാഴ്‌ച", new Date(2026, 9, 4, 8).toISOString()), true);
eq("ZWJ stray", isUntitledJournal("2026 നവം‍ബർ 28, ശനിയാഴ്ച", c), true);
eq("NBSP between parts", isUntitledJournal("2026 നവംബർ 28, ശനിയാഴ്ച", c), true);
eq("double spaces", isUntitledJournal("2026  നവംബർ 28,  ശനിയാഴ്ച", c), true);
eq("short date with ZWNJ", isUntitledJournal("28 നവം‌", c), true);
eq("പുതിയ ഡയറി padded", isUntitledJournal("  പുതിയ ഡയറി ", c), true);
eq("പുതിയ ജേണൽ with ZWNJ", isUntitledJournal("പുതിയ ജേ‌ണൽ", c), true);
eq("the date plus a word is named", isUntitledJournal("2026 നവംബർ 28, ശനിയാഴ്ച: മഴ", c), false);
eq("date without the weekday is named", isUntitledJournal("2026 നവംബർ 28", c), false);
eq("English title is named", isUntitledJournal("Rainy Saturday", c), false);
eq("Manglish title is named", isUntitledJournal("mazha", c), false);
eq("digits only is named", isUntitledJournal("28", c), false);
eq("bad createdAt string", isUntitledJournal("2026 നവംബർ 28, ശനിയാഴ്ച", "not a date"), false);
eq("createdAt 0 (epoch) is a real date", isUntitledJournal(todayLine(0), 0), true);
eq("a non-journal default isn't a journal default", isUntitledJournal("പുതിയ ചെറുകഥ", c), false);

// ── isDateLine: never take the writer's own first line for a date ──
eq("dateline: new", isDateLine(todayLine(new Date(2026, 10, 28))), true);
eq("dateline: ICU old web", isDateLine("2026 നവംബർ 28, ശനിയാഴ്‌ച"), true);
eq("dateline: old chillu (ZWJ) month", isDateLine("2026 നവംബര്‍ 28, ശനിയാഴ്ച"), false, "info only: no app writes these");
eq("prose: 'In January 2025 I started work'", isDateLine("2025 ജനുവരിയിൽ ഞാൻ ജോലി തുടങ്ങി."), false);
eq("prose: 'Married in May 1998.'", isDateLine("1998 മേയ് മാസം ഇക്കയുടെ കല്യാണം."), false);
eq("prose: 'The 2018 August flood'", isDateLine("2018 ഓഗസ്റ്റിലെ വെള്ളപ്പൊക്കം"), false);
eq("prose: long sentence with a date", isDateLine("1998-ൽ ഇക്കയുടെ കല്യാണം നവംബർ മാസത്തിലായിരുന്നു, വീട്ടിൽ എല്ലാവരും ഉണ്ടായിരുന്നു"), false);
eq("empty line", isDateLine(""), false);

// ── journalPreview: old journals, odd lines ──
const created = new Date(2026, 10, 28, 9, 30).toISOString();
eq(
  "old പുതിയ ഡയറി journal: title block empty, ICU dateline, text",
  journalPreview("പുതിയ ഡയറി", created, ["2026 നവംബർ 3, ചൊവ്വാഴ്‌ച", "അപ്പാപ്പൻ കടപ്പുറത്ത് നടക്കാൻ പോയി.", "തിരകൾ വലുതായിരുന്നു."]),
  { heading: "അപ്പാപ്പൻ കടപ്പുറത്ത് നടക്കാൻ പോയി.", body: "തിരകൾ വലുതായിരുന്നു." }
);
eq(
  "old journal whose title block repeats പുതിയ ഡയറി",
  journalPreview("പുതിയ ഡയറി", created, ["പുതിയ ഡയറി", "2026 നവംബർ 3, ചൊവ്വാഴ്‌ച", "ഫാത്തിമ ടീച്ചർ ബസ് സ്റ്റോപ്പിൽ."]),
  { heading: "ഫാത്തിമ ടീച്ചർ ബസ് സ്റ്റോപ്പിൽ.", body: "" }
);
eq(
  "untitled: several New entry datelines in between",
  journalPreview(journalTitle(new Date(2026, 10, 28)), created, ["2026 നവംബർ 28, ശനിയാഴ്ച", "ഒന്ന്.", "2026 നവംബർ 29, ഞായറാഴ്ച", "രണ്ട്."]),
  { heading: "ഒന്ന്.", body: "രണ്ട്." }
);
eq("untitled, only datelines", journalPreview("", created, ["2026 നവംബർ 28, ശനിയാഴ്ച", "2026 നവംബർ 29, ഞായറാഴ്ച"]), { heading: null, body: "" });
eq("untitled, whitespace lines", journalPreview("", created, ["   ", "\t", "ജോസഫ് ചേട്ടൻ വന്നു."]), { heading: "ജോസഫ് ചേട്ടൻ വന്നു.", body: "" });
eq(
  "untitled whose first line mentions a month and year",
  journalPreview("", created, ["2025 ജനുവരിയിൽ ഞാൻ ജോലി തുടങ്ങി.", "ഇന്ന് ഒരു വർഷം."]),
  { heading: "2025 ജനുവരിയിൽ ഞാൻ ജോലി തുടങ്ങി.", body: "ഇന്ന് ഒരു വർഷം." }
);
eq(
  "mixed Malayalam and English, numbers",
  journalPreview("Trip 2026", created, ["Trip 2026", "Kochi metro-യിൽ 3 stations."]),
  { heading: "Trip 2026", body: "Kochi metro-യിൽ 3 stations." }
);
eq("named with ZWNJ in title vs plain title block", journalPreview("ഒക്‌ടോബർ മഴ", created, ["ഒക്ടോബർ മഴ", "ഇടവപ്പാതി."]), { heading: "ഒക്ടോബർ മഴ", body: "ഇടവപ്പാതി." });
const long = "മ".repeat(5000);
eq("very long first line is kept whole (cards clamp it)", journalPreview("", created, [long]).heading?.length, 5000);

// ── keep rule ──
const day = new Date(2026, 10, 28, 9, 30);
const dc = day.toISOString();
const starter = starterContent("diary");
const withBlocks = (...blocks: unknown[]) => ({ type: "doc", content: [...(starter.content ?? []), ...blocks] });
const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
eq("keep: empty content null", keepOnClose({ title: journalTitle(day), kind: "diary", content: null, createdAt: dc }), false);
eq("keep: empty title, no text", keepOnClose({ title: "", kind: "diary", content: starter, createdAt: dc }), false);
eq("keep: ICU title, no text", keepOnClose({ title: "2026 നവംബർ 28, ശനിയാഴ്‌ച", kind: "diary", content: starter, createdAt: dc }), false);
eq("keep: short date title, no text", keepOnClose({ title: "28 നവം", kind: "diary", content: starter, createdAt: dc }), false);
eq("keep: another day's date as title (writer chose it)", keepOnClose({ title: "2026 നവംബർ 27, വെള്ളിയാഴ്ച", kind: "diary", content: starter, createdAt: dc }), true);
eq("keep: whitespace-only paragraph", keepOnClose({ title: journalTitle(day), kind: "diary", content: withBlocks(para("   ")), createdAt: dc }), false);
eq(
  "keep: text only in a nested list",
  keepOnClose({ title: journalTitle(day), kind: "diary", content: withBlocks({ type: "bulletList", content: [{ type: "listItem", content: [para("പാൽ, മുട്ട")] }] }), createdAt: dc }),
  true
);
eq("keep: text only in a blockquote", keepOnClose({ title: journalTitle(day), kind: "diary", content: withBlocks({ type: "blockquote", content: [para("ഉമ്മ പറഞ്ഞത്")] }), createdAt: dc }), true);
eq("keep: text in the title block on the page", keepOnClose({ title: journalTitle(day), kind: "diary", content: { type: "doc", content: [{ type: "styledBlock", attrs: { variant: "title" }, content: [{ type: "text", text: "കല്യാണം" }] }] }, createdAt: dc }), true);
eq("keep: a second New entry dateline only", keepOnClose({ title: journalTitle(day), kind: "diary", content: withBlocks({ type: "styledBlock", attrs: { variant: "dateline" }, content: [{ type: "text", text: todayLine(new Date(2026, 10, 29)) }] }), createdAt: dc }), false);
eq(
  "keep: writer typed after the date, inside the dateline",
  keepOnClose({ title: journalTitle(day), kind: "diary", content: { type: "doc", content: [{ type: "styledBlock", attrs: { variant: "title" } }, { type: "styledBlock", attrs: { variant: "dateline" }, content: [{ type: "text", text: `${todayLine(day)} ഇന്ന് നല്ല മഴയായിരുന്നു` }] }] }, createdAt: dc }),
  true
);
eq(
  "keep: writer replaced the dateline with text",
  keepOnClose({ title: journalTitle(day), kind: "diary", content: { type: "doc", content: [{ type: "styledBlock", attrs: { variant: "title" } }, { type: "styledBlock", attrs: { variant: "dateline" }, content: [{ type: "text", text: "അച്ഛൻ പാടത്ത് പോയി" }] }] }, createdAt: dc }),
  true
);
eq("keep: date title without createdAt counts as named (callers must pass it)", keepOnClose({ title: journalTitle(day), kind: "diary", content: starter }), true);
eq("keep: Manglish typed but not converted", keepOnClose({ title: journalTitle(day), kind: "diary", content: withBlocks(para("innu mazha")), createdAt: dc }), true);
eq("keep: only a number", keepOnClose({ title: journalTitle(day), kind: "diary", content: withBlocks(para("42")), createdAt: dc }), true);
eq("keep: only punctuation", keepOnClose({ title: journalTitle(day), kind: "diary", content: withBlocks(para("…")), createdAt: dc }), true);
eq("hasWriting: stays false for the starter on another day (dateline text differs from today)", hasWriting({ type: "doc", content: [{ type: "styledBlock", attrs: { variant: "title" } }, { type: "styledBlock", attrs: { variant: "dateline" }, content: [{ type: "text", text: "2025 ജനുവരി 1, ബുധനാഴ്ച" }] }, { type: "paragraph" }] }, "diary"), false);
// other writing types are untouched
eq("keep: story with default title + text", keepOnClose({ title: "പുതിയ ചെറുകഥ", kind: "story", content: { type: "doc", content: [para("ഒരിടത്ത്")] } }), true);
eq("keep: story titled with a date is named", keepOnClose({ title: journalTitle(day), kind: "story", content: starterContent("story"), createdAt: dc }), true);

// ── re-check (round 2): the stricter isDateLine and date-line writing ──
eq("dateline: old CLDR form with a comma after the year", isDateLine("2026, നവംബർ 3, ചൊവ്വാഴ്‌ച"), true);
eq("dateline: no commas", isDateLine("2026 നവംബർ 28 ശനിയാഴ്ച"), true);
eq("dateline: extra spaces and NBSP", isDateLine("  2026  നവംബർ\u00a028,  ശനിയാഴ്ച  "), true);
eq("dateline: ZWNJ in the weekday and month", isDateLine("2026 ഒക്‌ടോബർ 4, ഞായറാഴ്‌ച"), true);
eq("dateline: shortDate", [isDateLine("28 നവം"), isDateLine("28 നവം 2025"), isDateLine(shortDate(new Date(2025, 0, 5), new Date(2026, 0, 1)))], [true, true, true]);
eq("dateline: space before the comma", isDateLine("2026 നവംബർ 28 , ശനിയാഴ്ച"), true, "info: kept as writing (safe direction), card shows it as the first line");
eq("dateline: older CLDR August spelling ആഗസ്റ്റ്", isDateLine("2019 ആഗസ്റ്റ് 15, വ്യാഴാഴ്ച"), true, "info: older browsers' ICU; kept as writing (safe direction)");
eq("dateline: day 0 / 99 still the shape", isDateLine("2026 നവംബർ 99, ശനിയാഴ്ച"), true);
eq("not a dateline: date plus place", isDateLine("2026 നവംബർ 28, ശനിയാഴ്ച, കോഴിക്കോട്"), false);
eq("not a dateline: shortDate plus a word", isDateLine("28 നവം രാവിലെ"), false);
eq("not a dateline: short month inside a word", isDateLine("28 നവംബറിൽ"), false);
eq("not a dateline: weekday alone", isDateLine("ശനിയാഴ്ച"), false);
eq("not a dateline: English date", isDateLine("28 November 2026, Saturday"), false);
const dl = (t: string) => ({ type: "doc", content: [{ type: "styledBlock", attrs: { variant: "title" } }, { type: "styledBlock", attrs: { variant: "dateline" }, content: [{ type: "text", text: t }] }, { type: "paragraph" }] });
eq("keep: place added to the date", keepOnClose({ title: journalTitle(day), kind: "diary", content: dl(`${todayLine(day)}, കോഴിക്കോട്`), createdAt: dc }), true);
eq("keep: date line corrected to yesterday only", keepOnClose({ title: journalTitle(day), kind: "diary", content: dl(todayLine(new Date(2026, 10, 27))), createdAt: dc }), false);
eq("keep: date line changed to a short date only", keepOnClose({ title: journalTitle(day), kind: "diary", content: dl("28 നവം"), createdAt: dc }), false);
eq("keep: old ICU date line only", keepOnClose({ title: journalTitle(day), kind: "diary", content: dl("2026 നവംബർ 28, ശനിയാഴ്‌ച"), createdAt: dc }), false);
eq("keep: date line emptied", keepOnClose({ title: journalTitle(day), kind: "diary", content: dl(""), createdAt: dc }), false);
eq("keep: a story's author line is still not writing", keepOnClose({ title: "പുതിയ ചെറുകഥ", kind: "story", content: { type: "doc", content: [{ type: "styledBlock", attrs: { variant: "title" } }, { type: "styledBlock", attrs: { variant: "author" }, content: [{ type: "text", text: "ഫാത്തിമ" }] }, { type: "paragraph" }] } }), false);
eq("preview: a date line with a place shows as the first line", journalPreview("", dc, [`${todayLine(day)}, കോഴിക്കോട്`, "ബസ് വൈകി."]), { heading: `${todayLine(day)}, കോഴിക്കോട്`, body: "ബസ് വൈകി." });

console.log(`\n${fails} failed, ${known} known (reported)`);
process.exit(fails ? 1 : 0);
