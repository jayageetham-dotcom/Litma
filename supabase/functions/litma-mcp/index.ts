/**
 * Litma MCP server — Streamable HTTP transport, stateless JSON responses.
 *
 * Public URL:  https://getlitma.in/mcp   (PHP relay → this function)
 * Direct URL:  https://<ref>.supabase.co/functions/v1/litma-mcp
 *
 * Each writer connects their own AI assistant (any AI assistant that supports MCP (Claude, ChatGPT, Cursor, VS Code…))
 * with their own Litma token: "Authorization: Bearer litma_…" or "?key=litma_…".
 * Every tool is scoped to that writer's data. Deployed with verify_jwt = false.
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.118.0";
import { cors, json, preflight } from "../_shared/cors.ts";
import { recordUsage } from "../_shared/usage.ts";
import { textToNodes, toMarkdown, toPlainText, type JSONContent } from "../_shared/serialize.ts";
import { WRITING_GUIDES } from "../_shared/guides.ts";
import { FORM_NAMES, KINDS, defaultTitle, isDefaultTitle, isUntitledJournal, journalTitle, keepOnClose, todayLine, newSettings, starterContent, withAuthor, type DocKind } from "../_shared/forms.ts";
import { createDictionary, mlShardName } from "../_shared/dict.ts";
import { RHYME_KINDS, createRhymes, rhymeKey, type RhymeKind } from "../_shared/rhyme.ts";
import { createSpeller, type EngineVerdict, type SpellEngine } from "../_shared/spell.ts";
import { createCommonWords, type CommonWords } from "../_shared/spell-words.ts";
import { localDay, streak as streakOf, summarise, wordsThisWeek, type GoalPrefs } from "../_shared/goals.ts";
import { metrePattern } from "../_shared/manglish.ts";
import { checkStanza, ganaNames, patternOf, stanzas as splitStanzas } from "../_shared/metre.ts";
import { transliteratePhrase } from "../_shared/google.ts";
import { hit, ipKey, tooMany } from "../_shared/ratelimit.ts";

const PROTOCOL = "2025-06-18";
const SITE = (Deno.env.get("LITMA_SITE_URL") ?? "https://getlitma.in").replace(/\/$/, "");
/** the old address keeps serving the dictionary until getlitma.in is live (and redirects there afterwards) */
const LEGACY_SITE = "https://www.jayageetham.com/litma";
const db: SupabaseClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const dict = createDictionary((path) =>
  fetch(`${SITE}/dict/${path}.json`)
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .catch(() =>
      fetch(`${LEGACY_SITE}/dict/${path}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    )
);

/** Rhyme files and spelling word lists live beside the dictionary on the website. */
const siteFile = (path: string, as: "json" | "text") =>
  fetch(`${SITE}/dict/${path}`)
    .then((r) => (r.ok ? (as === "json" ? r.json() : r.text()) : Promise.reject()))
    .catch(() => null);
const rhymes = createRhymes((path) => siteFile(`${path}.json`, "json"));
const speller = createSpeller((path) => siteFile(`${path}.txt`, "text") as Promise<string | null>, () => dict.index(), mlShardName);

/** The common words (the top of the website's manglish-words.txt): what a likely typo is measured against. */
let commonWords: Promise<CommonWords | null> | null = null;
const loadCommon = () => {
  commonWords ??= (siteFile("manglish-words.txt", "text") as Promise<string | null>)
    .then((t) => (t ? createCommonWords(t.split("\n")) : null))
    .then((c) => {
      if (!c) commonWords = null; // try again on the next call
      return c;
    });
  return commonWords;
};

/** The mlmorph engine (litma-spell), called with the service key; null when it isn't deployed or fails. */
const spellEngine: SpellEngine = async (words) => {
  if (!words.length) return new Map();
  try {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/litma-spell`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}`, apikey: key },
      body: JSON.stringify({ words: words.slice(0, 1000) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const { verdicts } = (await r.json()) as { verdicts: Record<string, EngineVerdict> };
    return new Map(Object.entries(verdicts ?? {}));
  } catch {
    return null;
  }
};

type Json = Record<string, unknown>;

/** The work pinned to the top of the writer's desk (profiles.preferences.pinnedWork), if any. */
async function pinnedWork(u: string): Promise<string | null> {
  const { data } = await db.from("profiles").select("preferences").eq("id", u).maybeSingle();
  const id = (data?.preferences as Record<string, unknown> | null)?.pinnedWork;
  return typeof id === "string" && id ? id : null;
}
type Args = Record<string, any>; // deno-lint-ignore no-explicit-any
const formName = (k: string) => FORM_NAMES[k as DocKind] ?? FORM_NAMES.blank;
/** Writing type ids with their names, for tool descriptions: "novel (Novel), …, blank (Note)". */
const KIND_HELP = KINDS.map((k) => `${k} (${FORM_NAMES[k].en})`).join(", ");
const words = (t: string) => (t.match(/\S+/g) ?? []).length;
const uid = () => crypto.randomUUID().slice(0, 8);
const out = (t: string, isError = false) => ({ content: [{ type: "text", text: t }], isError });
const outJson = (v: unknown) => out(JSON.stringify(v, null, 2));
const S = (type: string, description: string, extra: Json = {}) => ({ type, description, ...extra });
const STORY_KINDS = ["character", "location", "item", "beat", "event", "note"];
const BOOK_ITEM_TYPES = ["half-title", "title", "copyright", "dedication", "epigraph", "toc", "text", "part", "document", "cover", "back-cover"];

async function ownDoc(userId: string, id: unknown, cols = "id,title,kind,content,settings,word_count,archived") {
  const { data } = await db.from("documents").select(cols).eq("user_id", userId).eq("id", String(id ?? "")).maybeSingle();
  return data as Json | null;
}
async function ownBook(userId: string, id: unknown) {
  const { data } = await db.from("books").select("*").eq("user_id", userId).eq("id", String(id ?? "")).maybeSingle();
  return data as Json | null;
}
async function saveContent(id: string, content: JSONContent, settings?: Json) {
  const plain = toPlainText(content);
  const patch: Json = { content, plain_text: plain.slice(0, 200000), word_count: words(plain) };
  if (settings) patch.settings = { ...settings, pristine: false };
  const { error } = await db.from("documents").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
  return words(plain);
}
const docLink = (id: string) => `${SITE}/write/?id=${id}`;
const bookLink = (id: string) => `${SITE}/book/?id=${id}`;

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  annotations?: Json;
  run: (a: Args, userId: string) => Promise<ReturnType<typeof out>>;
}

const RO = { readOnlyHint: true };
const DESTRUCTIVE = { destructiveHint: true };

/**
 * "Now" as a Date whose local fields are the writer's wall clock in `tz` (an IANA zone; Kerala time
 * when none or an unknown one is given), so journal dates match the writer's day, not the server's.
 */
function writerTime(at: Date | string, tz?: unknown): Date {
  const when = at instanceof Date ? at : new Date(at);
  const zone = typeof tz === "string" && tz ? tz : "Asia/Kolkata";
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(when).map((p) => [p.type, p.value]));
    return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  } catch {
    return zone === "Asia/Kolkata" ? when : writerTime(when, "Asia/Kolkata");
  }
}
const writerNow = (tz?: unknown) => writerTime(new Date(), tz);
/** The writer's local day of a stored time, "YYYY-MM-DD". */
const writerDay = (at: unknown, tz?: unknown) => {
  const d = writerTime(String(at), tz);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const TZ_PROP = S("string", "The writer's time zone (IANA, e.g. Asia/Kolkata, Asia/Dubai), for journal dates; Kerala time when left out");
const JOURNAL_PRIVATE = "Journals are private: they can't be shared by link or added to a book. Export them as PDF or Word in Litma instead.";

const TOOLS: Tool[] = [
  // ── Documents ──────────────────────────────────────────────────────────
  {
    name: "list_documents",
    title: "List documents",
    description: "List the writer's works (novels, stories, poems, screenplays, features…) and journals with id, title, writing type (സാഹിത്യരൂപം), words and last edit. Journals are marked [Journal] with the day they were started; they are private and can't be shared or added to books. The work the writer pinned to the top of the desk (the work in progress) comes first, marked PINNED. Set trash=true for deleted works.",
    inputSchema: { type: "object", properties: { kind: S("string", `Only this writing type (${KIND_HELP})`, { enum: KINDS }), trash: S("boolean", "List the trash instead"), limit: S("number", "Max results (default 50)"), timezone: TZ_PROP } },
    annotations: RO,
    async run(a, u) {
      let q = db.from("documents").select("id,title,kind,word_count,created_at,updated_at").eq("user_id", u).eq("archived", !!a.trash).order("updated_at", { ascending: false }).limit(Number(a.limit) || 50);
      if (a.kind) q = q.eq("kind", String(a.kind));
      const { data, error } = await q;
      if (error) return out(error.message, true);
      if (!data?.length) return out(a.trash ? "The trash is empty." : "No documents yet.");
      const pinned = a.trash ? null : await pinnedWork(u);
      const rows = [...data].sort((x, y) => Number(y.id === pinned) - Number(x.id === pinned));
      const type = (d: Json) => (d.kind === "diary" ? `[Journal, started ${writerDay(d.created_at, a.timezone)}]` : `[${formName(String(d.kind)).en}]`);
      return out(rows.map((d) => `- ${d.id === pinned ? "PINNED: " : ""}${d.title} ${type(d)} — ${d.word_count} words — updated ${d.updated_at} — id: ${d.id}`).join("\n"));
    },
  },
  {
    name: "search_documents",
    title: "Search documents",
    description: "Full-text search across the writer's works (Malayalam or English). Returns matches with a snippet.",
    inputSchema: { type: "object", properties: { query: S("string", "Words to find") }, required: ["query"] },
    annotations: RO,
    async run(a, u) {
      const qs = String(a.query ?? "").trim().replace(/[%,()*]/g, " ");
      if (!qs) return out("Provide a query.", true);
      const { data, error } = await db.from("documents").select("id,title,kind,plain_text").eq("user_id", u).eq("archived", false).or(`title.ilike.%${qs}%,plain_text.ilike.%${qs}%`).limit(20);
      if (error) return out(error.message, true);
      if (!data?.length) return out(`Nothing matches “${qs}”.`);
      return out(
        data
          .map((d) => {
            const pt = d.plain_text as string;
            const i = pt.indexOf(qs);
            const snip = i >= 0 ? pt.slice(Math.max(0, i - 80), i + 120).replace(/\s+/g, " ") : "";
            return `- ${d.title} [${d.kind}] id: ${d.id}${snip ? `\n  …${snip}…` : ""}`;
          })
          .join("\n")
      );
    },
  },
  {
    name: "read_document",
    title: "Read a document",
    description: "Read a work's full text. format 'markdown' (default) shows structure — titles, chapters, scenes, dialogue; 'text' is plain; 'json' is the raw editor document.",
    inputSchema: { type: "object", properties: { id: S("string", "Document id"), format: S("string", "Output format", { enum: ["markdown", "text", "json"] }) }, required: ["id"] },
    annotations: RO,
    async run(a, u) {
      const d = await ownDoc(u, a.id);
      if (!d) return out("Document not found.", true);
      const c = d.content as JSONContent;
      const fmt = String(a.format ?? "markdown");
      const st = d.settings as Json;
      const opts = { kind: String(d.kind), labels: st?.headingLabels === "en" || st?.headingLabels === "ml" ? (st.headingLabels as "en" | "ml") : undefined };
      const body = fmt === "json" ? JSON.stringify(c) : fmt === "text" ? toPlainText(c, opts) : toMarkdown(c, opts);
      const notes = st?.notes ? `\n\n---\nWriter's notes:\n${st.notes}` : "";
      const f = formName(String(d.kind));
      return out(`# ${d.title}\nWriting type (സാഹിത്യരൂപം): ${f.en} (${f.ml}) · ${d.word_count} words · edit: ${docLink(String(d.id))}\n\n${body}${notes}`);
    },
  },
  {
    name: "create_document",
    title: "Create a document",
    description:
      "Create a new work of a given writing type, optionally with starting text (parsed like append_to_document). Use blank (Note) for a plain note with no template. Use diary for a journal: leave the title out and it is named after today's date, as in the apps (journals are private, never shared).",
    inputSchema: {
      type: "object",
      properties: {
        title: S("string", "Title (a journal without one is named after today's date)"),
        kind: S("string", `Writing type (${KIND_HELP})`, { enum: KINDS }),
        text: S("string", "Optional starting text"),
        timezone: TZ_PROP,
      },
      required: ["kind"],
    },
    async run(a, u) {
      const kind = (KINDS.includes(a.kind) ? a.kind : "blank") as DocKind;
      const now = writerNow(a.timezone);
      const title = String(a.title || (kind === "diary" ? journalTitle(now) : defaultTitle(kind)));
      // an empty work starts with the writer's name on the author line, as in the apps
      const prof = a.text ? null : (await db.from("profiles").select("pen_name, display_name").eq("id", u).maybeSingle()).data as Json | null;
      // a journal is laid out as in the apps: the title block (empty unless named), the date line, then the text
      const content: JSONContent = a.text
        ? kind === "diary"
          ? {
              type: "doc",
              content: [
                { type: "styledBlock", attrs: { variant: "title" }, ...(a.title ? { content: [{ type: "text", text: title }] } : {}) },
                { type: "styledBlock", attrs: { variant: "dateline" }, content: [{ type: "text", text: todayLine(now) }] },
                ...textToNodes(String(a.text), kind),
              ],
            }
          : { type: "doc", content: [{ type: "styledBlock", attrs: { variant: "title" }, content: [{ type: "text", text: title }] }, ...textToNodes(String(a.text), kind)] }
        : kind === "diary"
          ? { type: "doc", content: [{ type: "styledBlock", attrs: { variant: "title" }, ...(a.title ? { content: [{ type: "text", text: title }] } : {}) }, { type: "styledBlock", attrs: { variant: "dateline" }, content: [{ type: "text", text: todayLine(now) }] }, { type: "paragraph" }] }
          : withAuthor(starterContent(kind) as JSONContent, String(prof?.pen_name || prof?.display_name || ""));
      const plain = toPlainText(content);
      const { data, error } = await db
        .from("documents")
        .insert({ user_id: u, title, kind, content, settings: { ...newSettings(kind), pristine: !keepOnClose({ title, kind, content, createdAt: now }) }, plain_text: plain, word_count: words(plain) })
        .select("id")
        .single();
      if (error) return out(error.message, true);
      return out(`Created “${title}” (${formName(kind).en}). id: ${data.id}\nOpen: ${docLink(data.id)}`);
    },
  },
  {
    name: "append_to_document",
    title: "Append text",
    description:
      "Add text to the end of a work. Parsed by writing type: '# ' title, '## ' chapter, '### ' subhead, blank-line paragraphs, '* * *' scene break; screenplay lines like 'Scene: Int./Beach' and 'പേര്: സംഭാഷണം'; drama '(stage direction)'. Call get_writing_guide first.",
    inputSchema: { type: "object", properties: { id: S("string", "Document id"), text: S("string", "Text to add") }, required: ["id", "text"] },
    async run(a, u) {
      const d = await ownDoc(u, a.id);
      if (!d) return out("Document not found.", true);
      const c = d.content as JSONContent;
      const nodes = textToNodes(String(a.text ?? ""), String(d.kind));
      const n = await saveContent(String(d.id), { ...c, content: [...(c.content ?? []), ...nodes] }, d.settings as Json);
      return out(`Appended ${nodes.length} block(s); now ${n} words. If it's open in Litma, reload to see it.`);
    },
  },
  {
    name: "replace_text",
    title: "Find and replace",
    description: "Replace exact text in a work (within paragraphs). Use for precise edits the writer asked for; prefer suggest_edit for proposals.",
    inputSchema: {
      type: "object",
      properties: { id: S("string", "Document id"), find: S("string", "Exact text to find"), replace: S("string", "Replacement"), all: S("boolean", "Replace every occurrence (default: first only)") },
      required: ["id", "find", "replace"],
    },
    async run(a, u) {
      const d = await ownDoc(u, a.id);
      if (!d) return out("Document not found.", true);
      const find = String(a.find);
      if (!find) return out("Nothing to find.", true);
      let count = 0;
      const walk = (n: JSONContent): JSONContent => {
        if (n.type === "text" && n.text && (a.all || count === 0) && n.text.includes(find)) {
          if (a.all) {
            count += n.text.split(find).length - 1;
            return { ...n, text: n.text.split(find).join(String(a.replace)) };
          }
          count = 1;
          return { ...n, text: n.text.replace(find, String(a.replace)) };
        }
        return n.content ? { ...n, content: n.content.map(walk) } : n;
      };
      const next = walk(d.content as JSONContent);
      if (!count) return out(`“${find}” wasn't found (text split across formatting can't be matched).`, true);
      await saveContent(String(d.id), next, d.settings as Json);
      return out(`Replaced ${count} occurrence(s).`);
    },
  },
  {
    name: "update_document",
    title: "Rename or restyle a document",
    description: "Change a work's title, page size, font, size, line spacing, margins, word goal or notes.",
    inputSchema: {
      type: "object",
      properties: {
        id: S("string", "Document id"),
        title: S("string", "New title"),
        pageSize: S("string", "Paper", { enum: ["A4", "A5", "Letter", "Legal"] }),
        font: S("string", "e.g. Noto Serif Malayalam, Manjari, Gayathri"),
        fontSize: S("number", "Points"),
        lineHeight: S("number", "e.g. 1.8"),
        margins: S("object", "mm: {top,bottom,left,right}"),
        goal: S("number", "Word goal"),
        notes: S("string", "Replace the writer's notes"),
        timezone: TZ_PROP,
      },
      required: ["id"],
    },
    async run(a, u) {
      const d = await ownDoc(u, a.id, "id,kind,settings,created_at");
      if (!d) return out("Document not found.", true);
      const st = { ...(d.settings as Json) };
      // a new work with its own title is kept (the keep rule, `keepOnClose`); a journal's date title doesn't count
      const named = (t: string) => (d.kind === "diary" ? !isUntitledJournal(t, writerTime(String(d.created_at), a.timezone)) : !isDefaultTitle(t, d.kind as DocKind));
      if (a.title && named(String(a.title))) delete st.pristine;
      for (const k of ["pageSize", "font", "fontSize", "lineHeight", "margins", "goal", "notes"]) if (a[k] !== undefined) st[k] = a[k];
      const patch: Json = { settings: st };
      if (a.title) patch.title = String(a.title);
      const { error } = await db.from("documents").update(patch).eq("id", String(d.id));
      return error ? out(error.message, true) : out("Updated.");
    },
  },
  {
    name: "pin_document",
    title: "Pin to the top of the desk",
    description:
      "Pin one work to the top of the writer's desk, so the work in progress is easy to find in every Litma app. Only one work can be pinned: pinning another moves the pin. Set unpin=true (without an id) to remove the pin.",
    inputSchema: { type: "object", properties: { id: S("string", "Document id to pin"), unpin: S("boolean", "Remove the pin") } },
    async run(a, u) {
      const { data: prof } = await db.from("profiles").select("preferences").eq("id", u).maybeSingle();
      const prefs = (prof?.preferences ?? {}) as Record<string, unknown>;
      if (a.unpin) {
        await db.from("profiles").upsert({ id: u, preferences: { ...prefs, pinnedWork: null } });
        return out("No work is pinned now.");
      }
      const d = await ownDoc(u, a.id, "id,title,archived");
      if (!d) return out("Document not found.", true);
      if (d.archived) return out("That work is in the trash. Restore it first.", true);
      await db.from("profiles").upsert({ id: u, preferences: { ...prefs, pinnedWork: String(d.id) } });
      return out(`Pinned “${d.title}” to the top of the desk.`);
    },
  },
  {
    name: "trash_document",
    title: "Move to trash / restore",
    description: "Move a work to the trash (restorable), or restore it with restore=true.",
    inputSchema: { type: "object", properties: { id: S("string", "Document id"), restore: S("boolean", "Restore from trash") }, required: ["id"] },
    annotations: DESTRUCTIVE,
    async run(a, u) {
      const d = await ownDoc(u, a.id, "id,title");
      if (!d) return out("Document not found.", true);
      await db.from("documents").update({ archived: !a.restore }).eq("id", String(d.id));
      return out(a.restore ? `Restored “${d.title}”.` : `Moved “${d.title}” to the trash.`);
    },
  },
  {
    name: "list_versions",
    title: "Version history",
    description: "List saved versions of a work.",
    inputSchema: { type: "object", properties: { id: S("string", "Document id") }, required: ["id"] },
    annotations: RO,
    async run(a, u) {
      const { data } = await db.from("document_versions").select("id,label,word_count,created_at").eq("user_id", u).eq("document_id", String(a.id)).order("created_at", { ascending: false }).limit(50);
      if (!data?.length) return out("No saved versions.");
      return out(data.map((v) => `- ${v.created_at}${v.label ? ` “${v.label}”` : ""} — ${v.word_count} words — version id: ${v.id}`).join("\n"));
    },
  },
  {
    name: "save_version",
    title: "Save a version",
    description: "Snapshot the current text as a named version (do this before large edits).",
    inputSchema: { type: "object", properties: { id: S("string", "Document id"), label: S("string", "Version name") }, required: ["id"] },
    async run(a, u) {
      const d = await ownDoc(u, a.id);
      if (!d) return out("Document not found.", true);
      const { error } = await db.from("document_versions").insert({ document_id: d.id, user_id: u, content: d.content, word_count: d.word_count, label: a.label ?? "Saved by assistant" });
      return error ? out(error.message, true) : out("Version saved.");
    },
  },
  {
    name: "restore_version",
    title: "Restore a version",
    description: "Replace a work's text with a saved version (the current text is saved as a version first).",
    inputSchema: { type: "object", properties: { id: S("string", "Document id"), version_id: S("string", "Version id from list_versions") }, required: ["id", "version_id"] },
    annotations: DESTRUCTIVE,
    async run(a, u) {
      const d = await ownDoc(u, a.id);
      if (!d) return out("Document not found.", true);
      const { data: v } = await db.from("document_versions").select("content").eq("user_id", u).eq("id", String(a.version_id)).maybeSingle();
      if (!v) return out("Version not found.", true);
      await db.from("document_versions").insert({ document_id: d.id, user_id: u, content: d.content, word_count: d.word_count, label: "Before restore (assistant)" });
      await saveContent(String(d.id), v.content as JSONContent, d.settings as Json);
      return out("Restored. The previous text was kept as a version.");
    },
  },

  // ── Inbox ──────────────────────────────────────────────────────────────
  {
    name: "suggest_edit",
    title: "Suggest an edit",
    description:
      "Send a suggestion to the writer's Litma inbox; they accept or dismiss it in the editor (it appears live). kind 'insert' adds text at the cursor, 'replace' swaps target_text for content, 'comment' is an editorial note. Prefer this for creative proposals.",
    inputSchema: {
      type: "object",
      properties: {
        id: S("string", "Document id"),
        content: S("string", "Suggested text (Malayalam Unicode) or the note"),
        kind: S("string", "Type", { enum: ["insert", "replace", "comment"] }),
        target_text: S("string", "Exact existing text to replace (kind='replace')"),
        note: S("string", "Why (shown to the writer)"),
        source: S("string", "Your name, e.g. 'Claude', 'ChatGPT'"),
      },
      required: ["id", "content"],
    },
    async run(a, u) {
      const d = await ownDoc(u, a.id, "id");
      if (!d) return out("Document not found.", true);
      const kind = ["insert", "replace", "comment"].includes(a.kind) ? a.kind : a.target_text ? "replace" : "insert";
      const { error } = await db.from("suggestions").insert({
        document_id: d.id,
        user_id: u,
        source: String(a.source ?? "Assistant").slice(0, 40),
        kind,
        content: String(a.content),
        target_text: a.target_text ? String(a.target_text) : null,
        note: a.note ? String(a.note) : null,
      });
      return error ? out(error.message, true) : out("Suggestion sent to the writer's inbox.");
    },
  },
  {
    name: "list_suggestions",
    title: "List inbox suggestions",
    description: "See suggestions for a work and whether the writer accepted or dismissed them.",
    inputSchema: { type: "object", properties: { id: S("string", "Document id") }, required: ["id"] },
    annotations: RO,
    async run(a, u) {
      const { data } = await db.from("suggestions").select("source,kind,content,status,created_at").eq("user_id", u).eq("document_id", String(a.id)).order("created_at", { ascending: false }).limit(50);
      if (!data?.length) return out("No suggestions.");
      return out(data.map((s) => `- [${s.status}] ${s.kind} from ${s.source}: ${String(s.content).slice(0, 160)}`).join("\n"));
    },
  },

  // ── Story World ───────────────────────────────────────────────────────
  {
    name: "list_story_items",
    title: "Story World: list",
    description: "Characters, locations, props/objects, plot beats, timeline events and notes for a work. Filter with kind.",
    inputSchema: { type: "object", properties: { id: S("string", "Document id"), kind: S("string", "Section", { enum: STORY_KINDS }) }, required: ["id"] },
    annotations: RO,
    async run(a, u) {
      let q = db.from("story_items").select("id,kind,name,summary,data").eq("user_id", u).eq("document_id", String(a.id)).order("kind").order("position");
      if (a.kind) q = q.eq("kind", String(a.kind));
      const { data, error } = await q;
      if (error) return out(error.message, true);
      if (!data?.length) return out("Story World is empty for this work.");
      return outJson(data);
    },
  },
  {
    name: "create_story_item",
    title: "Story World: add",
    description:
      "Add a character, location, item (prop/object), beat (plot card; data.group = act/chapter column, data.status, data.color), event (data.when/who/where) or note (data.link). Character data keys: role, age, gender, occupation, appearance, personality, backstory, goal, conflict, arc, relationships, voice. Location: setting (Int./Ext.), period, description, senses, significance.",
    inputSchema: {
      type: "object",
      properties: { id: S("string", "Document id"), kind: S("string", "Section", { enum: STORY_KINDS }), name: S("string", "Name/title"), summary: S("string", "One-line description"), data: S("object", "Extra fields (see description)") },
      required: ["id", "kind", "name"],
    },
    async run(a, u) {
      const d = await ownDoc(u, a.id, "id");
      if (!d) return out("Document not found.", true);
      if (!STORY_KINDS.includes(a.kind)) return out("Unknown kind.", true);
      const { data, error } = await db
        .from("story_items")
        .insert({ document_id: d.id, user_id: u, kind: a.kind, name: String(a.name), summary: String(a.summary ?? ""), data: a.data ?? {}, position: Date.now() % 1e9 })
        .select("id")
        .single();
      return error ? out(error.message, true) : out(`Added ${a.kind} “${a.name}”. id: ${data.id}`);
    },
  },
  {
    name: "update_story_item",
    title: "Story World: edit",
    description: "Change a Story World card's name, summary or fields (data is merged).",
    inputSchema: { type: "object", properties: { item_id: S("string", "Card id"), name: S("string", "Name"), summary: S("string", "Summary"), data: S("object", "Fields to set") }, required: ["item_id"] },
    async run(a, u) {
      const { data: it } = await db.from("story_items").select("id,data").eq("user_id", u).eq("id", String(a.item_id)).maybeSingle();
      if (!it) return out("Card not found.", true);
      const patch: Json = {};
      if (a.name !== undefined) patch.name = String(a.name);
      if (a.summary !== undefined) patch.summary = String(a.summary);
      if (a.data) patch.data = { ...(it.data as Json), ...a.data };
      const { error } = await db.from("story_items").update(patch).eq("id", it.id);
      return error ? out(error.message, true) : out("Updated.");
    },
  },
  {
    name: "delete_story_item",
    title: "Story World: delete",
    description: "Delete a Story World card.",
    inputSchema: { type: "object", properties: { item_id: S("string", "Card id") }, required: ["item_id"] },
    annotations: DESTRUCTIVE,
    async run(a, u) {
      const { error, count } = await db.from("story_items").delete({ count: "exact" }).eq("user_id", u).eq("id", String(a.item_id));
      return error ? out(error.message, true) : out(count ? "Deleted." : "Card not found.", !count);
    },
  },

  // ── Dictionary ────────────────────────────────────────────────────────
  {
    name: "dictionary_lookup",
    title: "Dictionary & thesaurus",
    description:
      "Look up a Malayalam or English word in Olam's open dictionaries: meanings (Malayalam–Malayalam, English–Malayalam), synonyms (പര്യായം), translations, and optionally opposites (വിപരീതം). Malayalam inflections are stemmed.",
    inputSchema: { type: "object", properties: { word: S("string", "Word (Malayalam or English)"), opposites: S("boolean", "Also find opposites (default true)") }, required: ["word"] },
    annotations: RO,
    async run(a) {
      const r = await dict.lookup(String(a.word ?? ""));
      if (!r.head) {
        const idx = await dict.index();
        return out(idx ? `“${a.word}” isn't in the dictionary.` : "Dictionary data isn't installed on the site yet.", !idx);
      }
      const opp = a.opposites === false ? [] : await dict.opposites(r);
      return outJson({ word: r.head, language: r.lang, meanings: r.meanings, synonyms: r.synonyms, translations: r.translations, opposites: opp });
    },
  },
  {
    name: "find_rhymes",
    title: "Rhymes (പ്രാസം)",
    description:
      "Malayalam words from the dictionary that rhyme with a word: ദ്വിതീയാക്ഷര പ്രാസം (kind 'second': same consonant in the second akshara), അന്ത്യപ്രാസം ('end': same last akshara) or ആദിപ്രാസം ('first': same first letter). Each word comes with its laghu (∪) / guru (–) pattern; best-known words first.",
    inputSchema: {
      type: "object",
      properties: {
        word: S("string", "A Malayalam word (script, not Manglish)"),
        kind: S("string", "Kind of rhyme (default second)", { enum: RHYME_KINDS }),
        same_metre: S("boolean", "Only words with the same laghu–guru pattern"),
        max: S("number", "How many (default 40, at most 100)"),
        offset: S("number", "Skip this many of the best rhymes, to get the next set (e.g. 40 after a first call with max 40). Default 0."),
      },
      required: ["word"],
    },
    annotations: RO,
    async run(a) {
      const word = String(a.word ?? "").trim();
      const kind = (RHYME_KINDS.includes(a.kind) ? a.kind : "second") as RhymeKind;
      if (!/[ഀ-ൿ]/.test(word)) return out("Give the word in Malayalam script (use transliterate for Manglish).", true);
      const key = rhymeKey(word, kind);
      if (!key) return out("This kind of rhyme needs a word of two aksharas or more.", true);
      const max = Math.min(100, Math.max(1, Number(a.max) || 40));
      const offset = Math.min(2500, Math.max(0, Math.floor(Number(a.offset) || 0)));
      const all = await rhymes.find(word, kind, { max: offset + max, sameMetre: !!a.same_metre });
      const list = all.slice(offset);
      return outJson({ word, metre: metrePattern(word), kind, key, offset, rhymes: list.map((r) => ({ word: r.word, metre: r.metre })), next_offset: list.length === max ? offset + max : null });
    },
  },
  {
    name: "check_metre",
    title: "Metre (വൃത്തം)",
    description:
      "The metre of Malayalam verse, stanza by stanza (blank lines between stanzas, one line of verse per line): the metre's name, how well it fits ('exact' for a Sanskrit metre every line follows, 'likely' for a Malayalam metre recognised from the aksharas in each line, 'close' when a few syllables or one line are off, 'none' for free verse, which needs no metre), and every line's syllables with laghu (∪) and guru (–), the ones that don't fit marked. A word-final ് may be counted as a short syllable or left out, whichever fits.",
    inputSchema: {
      type: "object",
      properties: { text: S("string", "The verse in Malayalam script (stanzas separated by a blank line)") },
      required: ["text"],
    },
    annotations: RO,
    async run(a) {
      const text = String(a.text ?? "");
      if (!/[ഀ-ൿ]/.test(text)) return out("Give the verse in Malayalam script (use transliterate for Manglish).", true);
      if (text.length > 20000) return out("That is too long: check up to 20,000 characters at a time.", true);
      const result = splitStanzas(text).slice(0, 100).map((lines) => {
        const r = checkStanza(lines);
        const m = r.metre;
        const rule = !m
          ? null
          : m.kind === "sama"
            ? `ganas ${ganaNames(m.ganas!)}, ${patternOf(m).length} aksharas a line`
            : m.kind === "ardhasama"
              ? `odd lines ${ganaNames(m.ganas!)}, even lines ${ganaNames(m.even!)}`
              : m.kind === "upajati"
                ? `lines of ${m.of!.join(" and ")}`
                : m.kind === "anushtup"
                  ? "eight aksharas a pada; the 5th laghu, the 6th guru, the 7th guru in odd padas and laghu in even ones"
                  : m.counts
                    ? `${m.counts[0].join("/")} and ${m.counts[1].join("/")} aksharas in each pair of lines`
                    : "eight ganas of two matras, 16 matras a line";
        return {
          metre: m ? { id: m.id, name: m.ml, latin: m.en, kind: m.kind, rule } : null,
          fit: r.fit,
          lines: r.lines.map((l) => ({
            text: l.text,
            aksharas: l.count,
            matras: l.matras,
            pattern: l.syllables.filter((x) => x.counted).map((x) => (x.weight === "G" ? "–" : "∪")).join(""),
            ...(l.expected !== undefined && l.expected !== l.count ? { needs_aksharas: l.expected } : {}),
            ...(l.syllables.some((x) => x.wrong)
              ? { off: l.syllables.filter((x) => x.wrong).map((x) => ({ syllable: x.text, needs: x.weight === "L" ? "guru" : "laghu" })) }
              : {}),
          })),
        };
      });
      return outJson({ stanzas: result });
    },
  },
  {
    name: "check_spelling",
    title: "Check Malayalam spelling",
    description:
      "Check Malayalam spelling with Litma's engine (a Malayalam morphology, so inflected and joined words are understood): letters typed in an old or broken way (ന്‍ for ൻ, a colon for ഃ), common misspellings, likely typos (kind 'suspect': an unknown word one letter from a common word, with that word first), and spacing around punctuation ('punct'), each with fixes. Names, dialect words and joined words are not marked, nor the writer's own words. Optionally list other words nobody knows: these are questions, not errors (names, dialect and community words are often missing). For grammar, read the text yourself.",
    inputSchema: { type: "object", properties: { text: S("string", "Malayalam text"), unknown: S("boolean", "Also list words not in the dictionary (default false)") }, required: ["text"] },
    annotations: RO,
    async run(a, u) {
      const text = String(a.text ?? "").slice(0, 20000);
      // the writer's own words ("Add to my words", kept with the account) are never marked
      const { data: prof } = await db.from("profiles").select("preferences").eq("id", u).maybeSingle();
      const own = (prof?.preferences as Json | null)?.myWords;
      const mine = new Set(Array.isArray(own) ? own.filter((w): w is string => typeof w === "string") : []);
      const issues = await speller.check(text, { unknown: !!a.unknown, engine: spellEngine, punctuation: true, mine, common: (await loadCommon()) ?? undefined });
      return outJson({ issues: issues.map(({ text: t, kind, fix, from }) => ({ text: t, kind, fix, at: from })) });
    },
  },
  {
    name: "transliterate",
    title: "Manglish → Malayalam",
    description: "Convert Manglish (romanised Malayalam, e.g. 'ente naadu') into Malayalam script using Google Input Tools, with an offline fallback.",
    inputSchema: { type: "object", properties: { text: S("string", "Manglish text") }, required: ["text"] },
    annotations: RO,
    async run(a) {
      return out(await transliteratePhrase(String(a.text ?? "")));
    },
  },
  {
    name: "get_writing_guide",
    title: "Writing guide",
    description: "Formatting conventions for a Litma writing type (e.g. the Malayalam screenplay layout). Read before writing text into a work.",
    inputSchema: { type: "object", properties: { kind: S("string", "Writing type", { enum: KINDS }) }, required: ["kind"] },
    annotations: RO,
    async run(a) {
      return out(WRITING_GUIDES[String(a.kind)] ?? WRITING_GUIDES.blank);
    },
  },

  // ── Books ─────────────────────────────────────────────────────────────
  {
    name: "list_books",
    title: "List books",
    description: "The writer's books (collections of works with covers, front matter and a contents page).",
    inputSchema: { type: "object", properties: {} },
    annotations: RO,
    async run(_a, u) {
      const { data } = await db.from("books").select("id,title,author,structure,updated_at").eq("user_id", u).order("updated_at", { ascending: false });
      if (!data?.length) return out("No books yet.");
      return out(data.map((b) => `- ${b.title}${b.author ? ` — ${b.author}` : ""} — ${(b.structure as Json[]).filter((i) => i.type === "document").length} chapters — id: ${b.id}`).join("\n"));
    },
  },
  {
    name: "get_book",
    title: "Get a book",
    description: "A book's details, settings, cover and ordered contents (item ids, types, chapter document ids and titles).",
    inputSchema: { type: "object", properties: { book_id: S("string", "Book id") }, required: ["book_id"] },
    annotations: RO,
    async run(a, u) {
      const b = await ownBook(u, a.book_id);
      if (!b) return out("Book not found.", true);
      const items = b.structure as Json[];
      const ids = items.filter((i) => i.type === "document").map((i) => i.documentId as string);
      const { data: docs } = ids.length ? await db.from("documents").select("id,title,kind,word_count").eq("user_id", u).in("id", ids) : { data: [] };
      const byId = new Map((docs ?? []).map((d) => [d.id, d]));
      return outJson({
        id: b.id,
        title: b.title,
        subtitle: b.subtitle,
        author: b.author,
        settings: b.settings,
        cover: b.cover,
        contents: items.map((i) => ({ item_id: i.id, type: i.type, title: i.title ?? (i.type === "document" ? byId.get(i.documentId as string)?.title : undefined), documentId: i.documentId, words: i.type === "document" ? byId.get(i.documentId as string)?.word_count : undefined })),
        edit: bookLink(String(b.id)),
      });
    },
  },
  {
    name: "create_book",
    title: "Create a book",
    description: "Create a book with standard front matter (covers, half-title, title, copyright, contents) and optional chapters from documents (in order).",
    inputSchema: {
      type: "object",
      properties: { title: S("string", "Book title"), subtitle: S("string", "Subtitle"), author: S("string", "Author / pen name"), document_ids: S("array", "Documents to add as chapters, in order", { items: { type: "string" } }) },
      required: ["title"],
    },
    async run(a, u) {
      const chapters: Json[] = [];
      for (const id of (a.document_ids as string[]) ?? []) if (await ownDoc(u, id, "id")) chapters.push({ id: uid(), type: "document", documentId: id, showTitle: true });
      const structure = [
        { id: uid(), type: "cover" },
        { id: uid(), type: "half-title" },
        { id: uid(), type: "title" },
        { id: uid(), type: "copyright" },
        { id: uid(), type: "toc", title: "ഉള്ളടക്കം" },
        ...chapters,
        { id: uid(), type: "back-cover" },
      ];
      const { data, error } = await db
        .from("books")
        .insert({ user_id: u, title: String(a.title), subtitle: a.subtitle ?? null, author: a.author ?? null, structure, settings: { pageSize: "A4", chaptersOnRight: true, runningHead: true }, cover: { template: "kasavu" } })
        .select("id")
        .single();
      return error ? out(error.message, true) : out(`Created book “${a.title}” with ${chapters.length} chapter(s). id: ${data.id}\nOpen: ${bookLink(data.id)}`);
    },
  },
  {
    name: "update_book",
    title: "Edit book details, layout or cover",
    description:
      "Change title, subtitle, author; settings (pageSize A4/A5/Letter, font, fontSize, lineHeight, margins {top,bottom,inner,outer}, chaptersOnRight, runningHead, publisher, isbn, edition, year); cover (template kasavu|solid|photo|type|minimal, bg, fg, accent colours, font, titleScale, blurb, authorBio, price). Objects are merged.",
    inputSchema: {
      type: "object",
      properties: { book_id: S("string", "Book id"), title: S("string", "Title"), subtitle: S("string", "Subtitle"), author: S("string", "Author"), settings: S("object", "Layout & publishing fields"), cover: S("object", "Cover fields") },
      required: ["book_id"],
    },
    async run(a, u) {
      const b = await ownBook(u, a.book_id);
      if (!b) return out("Book not found.", true);
      const patch: Json = {};
      for (const k of ["title", "subtitle", "author"]) if (a[k] !== undefined) patch[k] = a[k];
      if (a.settings) patch.settings = { ...(b.settings as Json), ...a.settings };
      if (a.cover) patch.cover = { ...(b.cover as Json), ...a.cover };
      const { error } = await db.from("books").update(patch).eq("id", String(b.id));
      return error ? out(error.message, true) : out("Book updated.");
    },
  },
  {
    name: "add_to_book",
    title: "Add to a book",
    description:
      "Add an item: type 'document' (document_id) as a chapter, 'part' (title), 'text' page (title + text: preface, introduction, acknowledgements, about the author…), 'dedication'/'epigraph'/'copyright' (text), or 'toc'/'title'/'half-title'/'cover'/'back-cover'. Inserted before the back cover unless position (0-based) is given.",
    inputSchema: {
      type: "object",
      properties: {
        book_id: S("string", "Book id"),
        type: S("string", "Item type", { enum: BOOK_ITEM_TYPES }),
        document_id: S("string", "For type=document"),
        title: S("string", "Heading / chapter title override"),
        text: S("string", "Text for text/dedication/epigraph/copyright pages"),
        position: S("number", "0-based index in the contents"),
      },
      required: ["book_id", "type"],
    },
    async run(a, u) {
      const b = await ownBook(u, a.book_id);
      if (!b) return out("Book not found.", true);
      if (!BOOK_ITEM_TYPES.includes(a.type)) return out("Unknown item type.", true);
      if (a.type === "document") {
        const d = await ownDoc(u, a.document_id, "id,kind");
        if (!d) return out("Document not found.", true);
        if (d.kind === "diary") return out(JOURNAL_PRIVATE, true);
      }
      const item: Json = { id: uid(), type: a.type };
      if (a.document_id) item.documentId = String(a.document_id);
      if (a.title) item.title = String(a.title);
      if (a.type === "document") item.showTitle = true;
      if (a.text) item.content = { type: "doc", content: textToNodes(String(a.text), "blank") };
      const items = [...(b.structure as Json[])];
      const back = items.findIndex((i) => i.type === "back-cover");
      const at = typeof a.position === "number" ? Math.max(0, Math.min(items.length, a.position)) : back < 0 ? items.length : back;
      items.splice(at, 0, item);
      await db.from("books").update({ structure: items }).eq("id", String(b.id));
      return out(`Added ${a.type} at position ${at}. item id: ${item.id}`);
    },
  },
  {
    name: "remove_from_book",
    title: "Remove from a book",
    description: "Remove an item from a book's contents (documents themselves are not deleted).",
    inputSchema: { type: "object", properties: { book_id: S("string", "Book id"), item_id: S("string", "Item id from get_book") }, required: ["book_id", "item_id"] },
    async run(a, u) {
      const b = await ownBook(u, a.book_id);
      if (!b) return out("Book not found.", true);
      const items = (b.structure as Json[]).filter((i) => i.id !== a.item_id);
      if (items.length === (b.structure as Json[]).length) return out("Item not found.", true);
      await db.from("books").update({ structure: items }).eq("id", String(b.id));
      return out("Removed.");
    },
  },
  {
    name: "reorder_book",
    title: "Reorder a book",
    description: "Set the order of a book's contents by listing item ids (from get_book). Items you leave out keep their relative order at the end.",
    inputSchema: { type: "object", properties: { book_id: S("string", "Book id"), item_ids: S("array", "Item ids in the new order", { items: { type: "string" } }) }, required: ["book_id", "item_ids"] },
    async run(a, u) {
      const b = await ownBook(u, a.book_id);
      if (!b) return out("Book not found.", true);
      const items = b.structure as Json[];
      const order = (a.item_ids as string[]) ?? [];
      const picked = order.map((id) => items.find((i) => i.id === id)).filter(Boolean) as Json[];
      const rest = items.filter((i) => !order.includes(i.id as string));
      await db.from("books").update({ structure: [...picked, ...rest] }).eq("id", String(b.id));
      return out("Reordered.");
    },
  },
  {
    name: "export_pdf",
    title: "Export as PDF",
    description: "Get the link that lays out a book or a single work as print-ready A4 pages and opens the Save-as-PDF dialog (the writer opens it while signed in to Litma).",
    inputSchema: { type: "object", properties: { book_id: S("string", "Book id"), document_id: S("string", "Or a single document id") } },
    annotations: RO,
    async run(a, u) {
      if (a.book_id) {
        const b = await ownBook(u, a.book_id);
        return b ? out(`Open to export “${b.title}” as PDF:\n${SITE}/print/?book=${b.id}&auto=1`) : out("Book not found.", true);
      }
      const d = await ownDoc(u, a.document_id, "id,title");
      return d ? out(`Open to export “${d.title}” as PDF:\n${SITE}/print/?doc=${d.id}&auto=1`) : out("Give a book_id or document_id.", true);
    },
  },

  // ── Writer ────────────────────────────────────────────────────────────
  {
    name: "get_profile",
    title: "Writer profile",
    description: "The writer's name, pen name, bio, location, daily goal and preferences.",
    inputSchema: { type: "object", properties: {} },
    annotations: RO,
    async run(_a, u) {
      const { data } = await db.from("profiles").select("display_name,pen_name,username,bio,location,website,daily_goal,preferences").eq("id", u).maybeSingle();
      return outJson(data ?? {});
    },
  },
  {
    name: "writing_stats",
    title: "Writing stats",
    description:
      "The writer's goals and writing statistics: words today and this week against their goals, streak (with their rest days), words and minutes per day for the last 90 days (Litma keeps no more), the hour they write most, and totals per writing type.",
    inputSchema: { type: "object", properties: {} },
    annotations: RO,
    async run(_a, u) {
      const { data: days } = await db.from("writing_days").select("day,words,minutes,hours").eq("user_id", u).order("day", { ascending: false }).limit(95);
      const { data: docs } = await db.from("documents").select("kind,word_count").eq("user_id", u).eq("archived", false);
      const { data: prof } = await db.from("profiles").select("daily_goal,preferences").eq("id", u).maybeSingle();
      const rows = (days ?? []) as { day: string; words: number; minutes?: number; hours?: number[] }[];
      const goals = ((prof?.preferences as Record<string, unknown> | null)?.goals ?? {}) as GoalPrefs;
      // days are the writer's own calendar days; the server's may be behind theirs
      const today = rows[0] && rows[0].day > localDay() ? rows[0].day : localDay();
      const s = streakOf(rows, today, goals.restDays ?? 0, goals.bestStreak ?? 0);
      const perWritingType: Record<string, { works: number; words: number }> = {};
      for (const x of docs ?? []) {
        const f = (perWritingType[x.kind] ??= { works: 0, words: 0 });
        f.works++;
        f.words += x.word_count;
      }
      const sum = summarise(rows, 90, today);
      return outJson({
        today: rows.find((d) => d.day === today)?.words ?? 0,
        dailyGoal: prof?.daily_goal ?? 0,
        thisWeek: wordsThisWeek(rows, today),
        weeklyGoal: goals.weekly ?? 0,
        streak: s.current,
        bestStreak: s.best,
        restDaysPerWeek: goals.restDays ?? 0,
        last90Days: { words: sum.words, minutes: sum.minutes, writingDays: sum.writingDays, wordsPerWritingDay: sum.perWritingDay, mostWordsAtHour: sum.bestHour },
        days: rows.map(({ day, words, minutes }) => ({ day, words, minutes: minutes ?? 0 })),
        perWritingType,
      });
    },
  },
];

const byName = new Map(TOOLS.map((t) => [t.name, t]));
const ok = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const fail = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function authenticate(req: Request): Promise<string | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "") || new URL(req.url).searchParams.get("key") || "";
  if (!token.startsWith("litma_")) return null;
  const { data } = await db.from("mcp_tokens").select("id,user_id").eq("token_hash", await sha256(token)).maybeSingle();
  if (!data) return null;
  db.from("mcp_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id).then(() => {});
  return data.user_id as string;
}

async function handle(msg: Json, userId: string | null) {
  const { id, method, params } = msg as { id?: unknown; method: string; params?: Json };
  switch (method) {
    case "initialize":
      return ok(id, {
        protocolVersion: (params?.protocolVersion as string) || PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "litma", title: "Litma · Malayalam writing desk", version: "0.3.0" },
        instructions:
          "Litma holds one writer's Malayalam literary work: documents (novels, stories, poems, screenplays, plays, features…), Story World notes, books and a dictionary. Read before changing anything. Write Malayalam in Unicode script, never Manglish (use transliterate if the writer types Manglish). Prefer suggest_edit for creative proposals; use direct edits only when asked, and save_version before large changes. Call get_writing_guide before writing for a writing type.",
      });
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS.map(({ run: _r, ...t }) => t) });
    case "tools/call": {
      if (!userId) return ok(id, out("Not authorised. Create a token in Litma → Settings → MCP and send it as a Bearer token.", true));
      const tool = byName.get(String(params?.name));
      if (!tool) return ok(id, out(`Unknown tool: ${params?.name}`, true));
      recordUsage(db, userId, "mcp_call", tool.name);
      try {
        return ok(id, await tool.run((params?.arguments as Args) ?? {}, userId));
      } catch (e) {
        return ok(id, out(e instanceof Error ? e.message : "Tool failed", true));
      }
    }
    case "resources/list":
      return ok(id, { resources: [] });
    case "prompts/list":
      return ok(id, { prompts: [] });
    default:
      if (id === undefined) return null;
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method === "GET") return new Response("Litma MCP endpoint. POST JSON-RPC here.", { status: 405, headers: { ...cors, Allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: cors });

  let body: Json | Json[];
  try {
    body = await req.json();
  } catch {
    return json(fail(null, -32700, "Parse error"), 400);
  }
  const msgs = Array.isArray(body) ? body : [body];
  if (msgs.length > 20) return json(fail(null, -32600, "Too many messages in one batch"), 400);
  // every caller's address gets a fair share; a wrong token is counted on its own, tighter limit,
  // so nobody can guess tokens or hammer the token lookup
  const ip = await ipKey(req);
  const busy = hit("mcp-ip", ip, 300, 60);
  if (busy) return tooMany(busy);
  const userId = await authenticate(req);
  const sent = (req.headers.get("authorization") ?? "") !== "" || new URL(req.url).searchParams.has("key");
  if (!userId && sent) {
    const wait = hit("mcp-badtoken", ip, 20, 600);
    if (wait) return tooMany(wait);
  }
  if (userId) {
    const calls = msgs.filter((m) => m.method === "tools/call").length;
    for (let i = 0; i < calls; i++) {
      const wait = hit("mcp-user", userId, 600, 600);
      if (wait) return tooMany(wait);
    }
  }
  if (msgs.some((m) => m.method === "tools/call") && !userId) {
    return json(fail((msgs[0] as Json).id ?? null, -32001, "Unauthorized: missing or invalid Litma token"), 401, { "WWW-Authenticate": 'Bearer realm="litma"' });
  }
  const results = (await Promise.all(msgs.map((m) => handle(m, userId)))).filter(Boolean);
  if (!results.length) return new Response(null, { status: 202, headers: cors });
  return json(Array.isArray(body) ? results : results[0], 200, { "Mcp-Protocol-Version": PROTOCOL });
});
