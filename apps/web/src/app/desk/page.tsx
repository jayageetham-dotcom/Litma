"use client";
import { matchesSearch, searchRank } from "@litma/shared/search";
import { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowDownUp, BookPlus, Copy, Download, FileUp, Library, PenLine, Pin, PinOff, Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useScreen } from "@/lib/useLayout";
import { CoverFront, presetPatch } from "@/components/book/Cover";
import { DEFAULT_STRUCTURE } from "@/lib/book-structure";
import { AppHeader } from "@/components/AppHeader";
import { MobileNav } from "@/components/MobileNav";
import { useConfirm } from "@/components/ui/Confirm";
import { Select } from "@/components/ui/Select";
import { TemplatePreview } from "@/components/TemplatePreview";
import { RequireAuth } from "@/lib/auth";
import { store } from "@/lib/store";
import { useWriting } from "@/lib/goals";
import { usePinned } from "@/lib/pin";
import { PICKER_TEMPLATES, templateFor } from "@/lib/templates";
import type { Book, DocKind, LitmaDoc } from "@/lib/types";
import { useT } from "@/i18n/react";
import { useModalFocus } from "@/lib/useModalFocus";
import type { MessageKey, Params } from "@litma/i18n";
import { DesktopDownload } from "@/components/landing/DesktopDownload";
import { kindDot } from "@/lib/tints";
import { Tooltip } from "@/components/ui/Tooltip";
import { DeskSkeleton, BooksSkeleton, InkLoader, JournalsSkeleton } from "@/components/ui/Skeleton";
import { CalendarBlock, JournalList, byStartedNewest } from "@/components/journals/Journals";
import { JournalExport } from "@/components/editor/JournalExport";

function timeAgo(iso: string, t: (k: MessageKey, p?: Params) => string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return t("common.justNow");
  if (s < 3600) return t("common.minAgo", { n: Math.floor(s / 60) });
  if (s < 86400) return t("common.hoursAgo", { n: Math.floor(s / 3600) });
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function Desk() {
  const router = useRouter();
  const t = useT();
  // the view lives in the URL so the phone tab bar (and the back button) can switch it
  const params = useSearchParams();
  const pv = params.get("view");
  const view: "works" | "books" | "journals" | "trash" = pv === "books" || pv === "trash" || pv === "journals" ? pv : "works";
  const setView = (v: typeof view) => router.replace(v === "works" ? "/desk/" : `/desk/?view=${v}`);
  const [books, setBooks] = useState<Book[] | null>(null);
  // the list remembers which tab it was loaded for: right after a tab switch the old tab's list (and its
  // search) must never show under the new tab, so the skeleton shows until the new list is in
  const [loaded, setLoaded] = useState<{ view: typeof view; docs: LitmaDoc[] | null }>({ view, docs: null });
  const docs = loaded.view === view ? loaded.docs : null;
  const setDocs = (d: LitmaDoc[] | null) => setLoaded({ view, docs: d });
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<DocKind | "all">("all");
  const [sort, setSort] = useState<"updated" | "title" | "words">("updated");
  const [choosing, setChoosing] = useState(false);
  const [importing, setImporting] = useState<File | null>(null);
  const [creating, setCreating] = useState<DocKind | null>(null);
  const [exporting, setExporting] = useState(false);
  const writing = useWriting();
  // one work kept at the top of the desk (the work in progress)
  const [pinned, setPinned] = usePinned();
  const today = writing.goals ? { words: writing.today, streak: writing.streak.current } : null;
  const fileRef = useRef<HTMLInputElement>(null);
  const phone = useScreen() === "phone";
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async () => {
    try {
      if (view === "works" || view === "journals") await store.discardPristine(30).catch(() => 0);
      if (view === "books") {
        setBooks(await store.listBooks());
        setDocs([]);
        return;
      }
      const list = await store.listDocs({ trash: view === "trash" });
      // journals have their own tab: Works leaves them out, Journals shows only them (Trash keeps both)
      setDocs(view === "works" ? list.filter((d) => d.kind !== "diary") : view === "journals" ? list.filter((d) => d.kind === "diary").sort(byStartedNewest) : list);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("desk.loadError"));
      setDocs([]);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    setDocs(null);
    setQ("");
    load();
  }, [load]);

  // phones: the tab row scrolls sideways; keep the chosen tab fully in view
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view]);

  async function newJournal() {
    setCreating("diary");
    try {
      const d = await store.createDoc("diary");
      router.push(`/write/?id=${d.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("desk.createError"));
      setCreating(null);
    }
  }

  async function trashJournal(d: LitmaDoc) {
    if (!(await ask({ title: t("desk.trashWork.title", { title: d.title }), body: t("desk.trashWork.body"), confirm: t("desk.trashWork.confirm"), danger: true }))) return;
    await store.trashDoc(d.id);
    load();
  }

  async function create(kind: DocKind) {
    setCreating(kind);
    try {
      if (importing) {
        const text = await importing.text();
        const title = importing.name.replace(/\.(txt|md|markdown)$/i, "");
        const d = await store.importText(kind, title, text);
        router.push(`/write/?id=${d.id}`);
      } else {
        const d = await store.createDoc(kind);
        router.push(`/write/?id=${d.id}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("desk.createError"));
      setCreating(null);
    }
  }

  const shown = useMemo(() => {
    const ranked = (docs ?? [])
      .filter((d) => filter === "all" || d.kind === filter)
      .map((d) => ({ d, r: searchRank(`${d.title} ${d.excerpt ?? ""}`, q) }))
      .filter((x) => x.r > 0);
    // while searching: as typed first, then by sound, then near misses (each in the chosen order)
    if (q.trim()) ranked.sort((a, b) => b.r - a.r);
    const list = ranked.map((x) => x.d);
    const rank = new Map(ranked.map((x) => [x.d, q.trim() ? x.r : 0]));
    const byRank = (a: (typeof list)[number], b: (typeof list)[number]) => (rank.get(b) ?? 0) - (rank.get(a) ?? 0);
    if (sort === "title") list.sort((a, b) => byRank(a, b) || a.title.localeCompare(b.title, "ml"));
    if (sort === "words") list.sort((a, b) => byRank(a, b) || b.word_count - a.word_count);
    // the pinned work always comes first (not in the trash)
    const at = view === "works" && pinned ? list.findIndex((d) => d.id === pinned) : -1;
    if (at > 0) list.unshift(...list.splice(at, 1));
    return list;
  }, [docs, q, filter, sort, pinned, view]);
  // the whole text is searched; the list follows the box a moment later, so typing stays quick
  const jq = useDeferredValue(q);
  const journalsShown = useMemo(
    () => (view === "journals" && docs ? docs.filter((d) => matchesSearch(`${d.title} ${d.text ?? (d.lines ?? []).join(" ")}`, jq)) : []),
    [docs, jq, view]
  );
  const totalWords = (docs ?? []).reduce((n, d) => n + (d.word_count || 0), 0);
  const kindsUsed = Array.from(new Set((docs ?? []).map((d) => d.kind)));
  async function newBook() {
    const prof = await store.getProfile().catch(() => null);
    const b = await store.createBook({ title: "പുതിയ പുസ്തകം", author: prof?.pen_name || prof?.display_name || null, structure: DEFAULT_STRUCTURE(), settings: { pageSize: "A4", chaptersOnRight: true, runningHead: true }, cover: presetPatch("classic") });
    router.push(`/book/?id=${b.id}`);
  }
  const closeChooser = () => {
    setChoosing(false);
    setImporting(null);
  };
  // the picker is a modal dialog: focus moves in, Tab stays in, Esc closes it (audit, 26 Nov)
  const chooserBox = useRef<HTMLDivElement>(null);
  useModalFocus(choosing, chooserBox, closeChooser);

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 pb-28 sm:px-5 md:pb-20">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-6 pt-8 sm:pt-12">
          <div>
            <h1
              className="text-[1.9rem] font-bold leading-tight sm:text-[2.5rem]"
              style={{ fontFamily: "'Anek Malayalam'" }}
            >
              {view === "works" ? t("desk.title") : view === "books" ? t("books.title") : view === "journals" ? t("journals.title") : t("trash.title")}
            </h1>
            <p className="mt-3 max-w-2xl text-[1.05rem] leading-relaxed text-muted">
              {view === "books" ? t("books.description") : view === "trash" ? t("trash.description") : view === "journals" ? t("journals.description") : t("desk.description")}
            </p>
            {view === "journals" && (!docs || docs.length > 0) && (
              <p className="mt-4 flex min-h-7 flex-wrap items-center gap-x-2.5 text-sm text-muted" aria-live="polite">
                {docs ? (
                  docs.length > 0 && (
                    <>
                      <span className="font-medium text-ink">{t("journals.count", { count: docs.length })}</span>
                      <span aria-hidden>·</span>
                      <span>{t("common.words", { count: totalWords })}</span>
                    </>
                  )
                ) : (
                  <span className="skeleton h-4 w-48 rounded" aria-label={t("common.loading")} />
                )}
              </p>
            )}
            {view === "works" && (
              <p className="mt-4 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-2 text-sm text-muted" aria-live="polite">
                {docs ? (
                  <>
                    <span className="font-medium text-ink">{t("common.works", { count: docs.length })}</span>
                    <span aria-hidden>·</span>
                    <Tooltip label={t("desk.wordsHint")} className="rounded underline decoration-dotted decoration-line-strong underline-offset-4 hover:text-ink">
                      {t("common.words", { count: totalWords })}
                    </Tooltip>
                    {today && today.words > 0 && (
                      <Tooltip label={t("desk.todayHint")} className="ml-1 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">
                        {t("desk.today", { n: today.words })}
                      </Tooltip>
                    )}
                    {today && today.streak > 1 && (
                      <Link href="/goals/" title={t("desk.streakHint", { n: today.streak })} className="rounded-full bg-highlight-soft px-2.5 py-1 text-xs font-medium text-highlight hover:underline">
                        {t("desk.streak", { n: today.streak })}
                      </Link>
                    )}
                  </>
                ) : (
                  <span className="skeleton h-4 w-48 rounded" aria-label={t("common.loading")} />
                )}
              </p>
            )}
          </div>
          {/* phones hide these buttons (the floating button and the tab row have them), so the empty row
              mustn't leave a gap above the tabs (owner, 5 Dec: uneven gaps); Trash keeps its button */}
          <div className={`flex flex-wrap gap-2.5 ${view === "trash" ? "" : "max-md:hidden"}`}>
            {view === "journals" ? (
              docs &&
              docs.length > 0 && (
                <>
                  <button className="btn btn-outline max-md:!hidden" onClick={() => setExporting(true)}>
                    <Download size={16} /> {t("journals.export")}
                  </button>
                  <button className="btn btn-primary !px-4 !py-2.5 max-md:!hidden" onClick={newJournal} disabled={!!creating}>
                    <Plus size={18} /> {t("journals.new")}
                  </button>
                </>
              )
            ) : view === "books" ? (
              <button className="btn btn-primary !px-4 !py-2.5 max-md:!hidden" onClick={newBook}>
                <BookPlus size={18} /> {t("desk.newBook")}
              </button>
            ) : view === "works" ? (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".txt,.md,.markdown,text/plain,text/markdown"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) {
                      setImporting(f);
                      setChoosing(true);
                    }
                  }}
                />
                <button className="btn btn-outline max-md:!hidden" onClick={() => fileRef.current?.click()} title={t("desk.importTitle")}>
                  <FileUp size={16} /> {t("desk.import")}
                </button>
                <button className="btn btn-primary !px-4 !py-2.5 max-md:!hidden" onClick={() => setChoosing(true)}>
                  <Plus size={18} /> {t("desk.newWork")}
                </button>
              </>
            ) : (
              docs &&
              docs.length > 0 && (
                <button
                  className="btn btn-outline hover:!border-danger hover:!text-danger max-md:min-h-11"
                  onClick={async () => {
                    if (
                      !(await ask({
                        title: t("trash.emptyConfirm.title"),
                        body: t("trash.emptyConfirm.body", { works: t("common.works", { count: docs.length }) }),
                        confirm: t("trash.emptyConfirm.confirm"),
                        danger: true,
                      }))
                    )
                      return;
                    await store.emptyTrash();
                    load();
                  }}
                >
                  <Trash2 size={16} /> {t("trash.emptyButton")}
                </button>
              )
            )}
          </div>
        </div>

        {!store.isCloud() && (
          <p className="mt-8 rounded-lg border border-highlight/40 bg-highlight-soft px-4 py-3 text-sm">{t("desk.localMode")}</p>
        )}
        {error && <p className="mt-6 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}

        <div className="mt-8 flex flex-wrap items-center gap-3 border-b border-line pb-4 sm:mt-10">
          {/* phones: three text tabs share the row and Trash is a 44 px bin icon, so nothing scrolls or is cut (owner, 29 Nov) */}
          <div ref={tabsRef} className="grid w-full grid-cols-[1fr_1fr_1fr_auto] gap-1 rounded-full bg-subtle p-1 text-sm max-[359px]:text-[13px] sm:flex sm:w-auto sm:bg-transparent sm:p-0" role="tablist">
            {(
              [
                ["works", t("desk.tabs.works")],
                ["books", t("desk.tabs.books")],
                ["journals", t("desk.tabs.journals")],
                ["trash", t("desk.tabs.trash")],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                aria-label={v === "trash" ? l : undefined}
                title={v === "trash" ? l : undefined}
                onClick={() => setView(v)}
                className={`min-w-0 whitespace-nowrap rounded-full py-1.5 max-md:min-h-11 sm:px-3.5 ${v === "trash" ? "grid place-items-center max-sm:size-11 max-sm:px-0" : "px-1.5 min-[360px]:px-2"} ${view === v ? "bg-primary font-semibold text-primary-ink" : "text-muted hover:bg-subtle hover:text-ink"}`}
              >
                {v === "trash" ? (
                  <>
                    <Trash2 size={18} aria-hidden className="sm:hidden" />
                    <span className="max-sm:hidden">{l}</span>
                  </>
                ) : (
                  l
                )}
              </button>
            ))}
          </div>
          {view === "journals" && docs && docs.length > 0 && (
            <>
              {/* phones: search and Export share one row */}
              <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
                {docs.length > 3 && (
                  <label className="relative min-w-0 flex-1 sm:flex-none">
                    <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                    <input className="field !py-1.5 !pl-9 max-md:min-h-11 sm:!w-56" placeholder={phone ? t("common.search") : t("journals.search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("journals.search")} data-private />
                  </label>
                )}
                <button className="btn btn-outline ml-auto min-h-11 shrink-0 md:!hidden" onClick={() => setExporting(true)}>
                  <Download size={16} /> {t("journals.export")}
                </button>
              </div>
            </>
          )}
          {view !== "books" && view !== "journals" && docs && docs.length > 0 && (
            <>
              {/* phones: search and sort share one row */}
              <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
              <label className="relative min-w-0 flex-1 sm:flex-none">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input className="field !py-1.5 !pl-9 max-md:min-h-11 sm:!w-56" placeholder={phone ? t("common.search") : t("desk.search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("desk.search")} />
              </label>
              <Select
                size="sm"
                className="shrink-0 max-md:min-h-11 sm:w-auto sm:min-w-36"
                aria-label={t("desk.sort.label")}
                value={sort}
                // phones: an icon and a short word, so the label is never cut
                display={
                  phone ? (
                    <span className="flex items-center gap-1.5">
                      <ArrowDownUp size={14} aria-hidden className="shrink-0 text-muted" />
                      {t(`desk.sort.short.${sort}`)}
                    </span>
                  ) : undefined
                }
                onChange={(v) => setSort(v as typeof sort)}
                options={[
                  { value: "updated", label: t("desk.sort.updated") },
                  { value: "title", label: t("desk.sort.title") },
                  { value: "words", label: t("desk.sort.words") },
                ]}
              />
              </div>
            </>
          )}
        </div>
        {view === "works" && kindsUsed.length > 1 && (
          <div className="scrollbar-none -mx-4 mt-5 flex gap-1.5 overflow-x-auto px-4 text-sm sm:mx-0 sm:flex-wrap sm:px-0">
            {(["all", ...kindsUsed] as (DocKind | "all")[]).map((k) => (
              <button key={k} onClick={() => setFilter(k)} className={`shrink-0 rounded-full px-3.5 py-1.5 ${filter === k ? "bg-accent text-accent-ink" : "text-muted hover:bg-subtle"}`}>
                {k === "all" ? t("desk.all") : templateFor(k).ml}
              </button>
            ))}
          </div>
        )}

        {docs && docs.length === 0 && view === "works" && !choosing && (
          <section className="mt-12">
            <EmptyState icon={<PenLine size={22} />} tint="bg-tint-violet/15 text-tint-violet" title={t("desk.firstWork")} body={t("desk.firstWorkHint")} />
            <Chooser onPick={create} creating={creating} />
          </section>
        )}
        {docs && docs.length === 0 && view === "trash" && <EmptyState className="mt-12" icon={<Trash2 size={22} />} tint="bg-tint-coral/15 text-tint-coral" title={t("trash.empty")} />}
        {!docs && view === "journals" && <JournalsSkeleton />}
        {!docs && view !== "books" && view !== "journals" && <DeskSkeleton />}
        {view === "journals" && docs && docs.length === 0 && (
          <section className="mt-12 flex flex-col items-center text-center md:items-start md:text-left">
            {/* the same centred empty state as the other tabs on phones, with today's calendar as its tile */}
            <CalendarBlock date={new Date()} dashed />
            <h2 className="mt-5 text-xl font-semibold">{t("journals.empty.title")}</h2>
            <p className="mt-1 max-w-md text-muted">{t("journals.empty.body")}</p>
            <button className="btn btn-primary mt-6 !px-4 !py-2.5" onClick={newJournal} disabled={!!creating}>
              {creating ? <span className="ink-spinner" aria-hidden /> : <Plus size={18} />} {t("journals.new")}
            </button>
          </section>
        )}
        {view === "journals" && docs && docs.length > 0 && (
          <>
            {/* only once the search has settled (jq is a step behind q), so no stale "no match" flashes */}
            {jq.trim() && jq === q && journalsShown.length === 0 && <p className="mt-10 text-muted">{t("journals.noMatch", { q: jq })}</p>}
            <JournalList docs={journalsShown} onTrash={trashJournal} />
          </>
        )}
        {view === "books" && !books && <BooksSkeleton />}

        {view === "books" && books && (
          <ul className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-7 sm:mt-10 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] sm:gap-x-6 sm:gap-y-8">
            {books.length === 0 && (
              <li className="col-span-full">
                <EmptyState
                  icon={<Library size={22} />}
                  tint="bg-tint-sky/15 text-tint-sky"
                  title={t("books.emptyTitle")}
                  body={t("books.emptyHint")}
                  action={
                    <button className="btn btn-primary !px-4 !py-2.5 max-md:!hidden" onClick={newBook}>
                      <BookPlus size={18} /> {t("desk.newBook")}
                    </button>
                  }
                />
              </li>
            )}
            {books.map((b) => (
              <li key={b.id} className="group">
                <Link href={`/book/?id=${b.id}`} className="block overflow-hidden rounded-sm transition-transform group-hover:-translate-y-1" style={{ width: 150, height: 150 * (297 / 210), boxShadow: "var(--sheet-shadow)" }}>
                  <div style={{ transform: `scale(${150 / 793.7})`, transformOrigin: "top left" }}>
                    <CoverFront book={b} w={210} h={297} />
                  </div>
                </Link>
                <div className="mt-2 flex items-start justify-between gap-2 px-0.5">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{b.title}</div>
                    <div className="text-xs text-muted">{t("common.chapters", { count: b.structure.filter((i) => i.type === "document").length })} · {timeAgo(b.updated_at, t)}</div>
                  </div>
                  <button
                    className="rounded p-1 text-muted hover:text-danger [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                    aria-label={`Delete ${b.title}`}
                    onClick={async () => {
                      if (!(await ask({ title: t("books.delete.title", { title: b.title }), body: t("books.delete.body"), confirm: t("books.delete.confirm"), danger: true }))) return;
                      await store.deleteBook(b.id);
                      load();
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* phones: one full-width card a row, its actions inside the card's bottom row (44 px each) */}
        {view !== "journals" && (
        <ul className="mt-8 grid grid-cols-1 gap-y-3 sm:mt-10 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))] sm:gap-x-6 sm:gap-y-10">
          {shown.map((d) => {
            const tpl = templateFor(d.kind);
            const isPinned = view === "works" && d.id === pinned;
            const card = (
              <>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-highlight">
                  <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${kindDot(d.kind)}`} />
                  {tpl.ml}
                  {isPinned && (
                    <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                      <Pin size={11} aria-hidden /> {t("desk.pin.pinned")}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 line-clamp-2 text-base font-bold leading-snug sm:mt-2 sm:text-lg">{d.title}</div>
                <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-muted sm:mt-3 sm:line-clamp-5 sm:text-sm" style={{ fontFamily: "'Noto Serif Malayalam'" }}>
                  {d.excerpt || "—"}
                </p>
              </>
            );
            return (
              <li key={d.id} className="group relative">
                {view === "works" ? (
                  <Link href={`/write/?id=${d.id}`} className={`block overflow-hidden rounded-2xl border bg-surface p-4 pb-14 transition-[box-shadow,transform,border-color] hover:-translate-y-0.5 hover:border-transparent hover:shadow-[var(--pop-shadow)] sm:aspect-[210/200] sm:p-5 ${isPinned ? "border-accent/60 shadow-[0_0_0_1px_var(--accent-soft)]" : "border-line"}`}>
                    {card}
                  </Link>
                ) : (
                  <div className="block overflow-hidden rounded-2xl border border-line bg-surface p-4 pb-14 opacity-70 sm:aspect-[210/200] sm:p-5">
                    {card}
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 px-4 pb-1 text-xs text-muted sm:static sm:mt-2 sm:flex-wrap sm:justify-between sm:gap-y-1 sm:px-1 sm:pb-0">
                  {/* phones: words over time, so neither is cut beside the buttons */}
                  <span className="min-w-0 flex-1 leading-tight sm:flex-none sm:truncate">
                    <span className="block truncate sm:inline">{t("common.words", { count: d.word_count })}</span>
                    <span className="max-sm:hidden"> · </span>
                    <span className="block truncate sm:inline">{timeAgo(d.updated_at, t)}</span>
                  </span>
                  <span className={`flex shrink-0 gap-1 ${view === "works" ? "transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0" : ""}`}>
                    {view === "works" ? (
                      <>
                        <button
                          className={`grid place-items-center rounded p-1 max-sm:size-11 hover:bg-subtle ${isPinned ? "text-accent" : ""}`}
                          title={isPinned ? t("desk.pin.unpin") : t("desk.pin.pin")}
                          aria-label={`${isPinned ? t("desk.pin.unpin") : t("desk.pin.pin")}: ${d.title}`}
                          aria-pressed={isPinned}
                          data-track={isPinned ? "Unpin" : "Pin to the top"}
                          onClick={() => setPinned(isPinned ? null : d.id)}
                        >
                          {isPinned ? <PinOff size={14} className="max-sm:size-4" /> : <Pin size={14} className="max-sm:size-4" />}
                        </button>
                        <button
                          className="grid place-items-center rounded p-1 max-sm:size-11 hover:bg-subtle"
                          title={t("common.duplicate")}
                          aria-label={`${t("common.duplicate")}: ${d.title}`}
                          onClick={async () => {
                            await store.duplicateDoc(d.id);
                            load();
                          }}
                        >
                          <Copy size={14} className="max-sm:size-4" />
                        </button>
                        <button
                          className="grid place-items-center rounded p-1 max-sm:size-11 hover:bg-subtle hover:text-danger"
                          title={t("desk.moveToTrash")}
                          aria-label={`${t("desk.moveToTrash")}: ${d.title}`}
                          onClick={async () => {
                            if (
                              !(await ask({
                                title: t("desk.trashWork.title", { title: d.title }),
                                body: t("desk.trashWork.body"),
                                confirm: t("desk.trashWork.confirm"),
                                danger: true,
                              }))
                            )
                              return;
                            await store.trashDoc(d.id);
                            load();
                          }}
                        >
                          <Trash2 size={14} className="max-sm:size-4" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-subtle hover:text-ink max-sm:min-h-11"
                          onClick={async () => {
                            await store.restoreDoc(d.id);
                            load();
                          }}
                        >
                          <RotateCcw size={13} /> {t("common.restore")}
                        </button>
                        <button
                          className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-subtle hover:text-danger max-sm:min-h-11"
                          onClick={async () => {
                            if (!(await ask({ title: t("trash.deleteForever.title", { title: d.title }), body: t("trash.deleteForever.body"), confirm: t("trash.deleteForever.confirm"), danger: true }))) return;
                            await store.deleteDoc(d.id);
                            load();
                          }}
                        >
                          <Trash2 size={13} /> {t("common.delete")}
                        </button>
                      </>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        )}
        {view === "works" && docs && <DesktopDownload variant="card" />}
      </main>

      {/* Phone: floating action button, like a native app */}
      {view === "journals" && docs && docs.length > 0 && (
        <button
          className="btn btn-primary fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-40 !rounded-full !px-5 !py-3.5 shadow-xl md:!hidden"
          onClick={newJournal}
          disabled={!!creating}
        >
          <Plus size={20} /> {t("journals.new")}
        </button>
      )}
      {exporting && <JournalExport onClose={() => setExporting(false)} />}
      {(view === "works" || view === "books") && !choosing && (
        <button
          className="btn btn-primary fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-40 !rounded-full !px-5 !py-3.5 shadow-xl md:!hidden"
          onClick={view === "books" ? newBook : () => setChoosing(true)}
        >
          {view === "books" ? <BookPlus size={20} /> : <Plus size={20} />} {view === "books" ? t("desk.newBook") : t("desk.newWork")}
        </button>
      )}
      <MobileNav />
      {confirmDialog}

      {choosing && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto scrim sm:items-start sm:p-4 sm:pt-12" role="dialog" aria-modal="true" aria-label={importing ? t("desk.importAs", { name: importing.name }) : t("desk.chooserTitle")} onClick={closeChooser}>
          <div ref={chooserBox} className="max-h-[92dvh] w-full max-w-5xl overflow-y-auto rounded-t-2xl dialog p-4 pb-8 sm:max-h-none sm:rounded-xl sm:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-line sm:hidden" aria-hidden />
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold sm:text-xl">{importing ? t("desk.importAs", { name: importing.name }) : t("desk.chooserTitle")}</h2>
              <button className="btn btn-ghost !p-2" onClick={closeChooser} aria-label={t("common.close")}>
                <X size={18} />
              </button>
            </div>
            {importing && <p className="mt-1 text-sm text-muted">{t("desk.importHint")}</p>}
            <Chooser onPick={create} creating={creating} />
            {/* phones: Import lives here instead of its own row on the desk */}
            {!importing && (
              <button className="btn btn-outline mt-6 min-h-11 w-full justify-center md:!hidden" onClick={() => fileRef.current?.click()}>
                <FileUp size={16} /> {t("desk.importTitle")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** The desk's empty state, the same on every tab: a soft icon tile, a heading, a line and an action (centred on phones). */
function EmptyState({ icon, tint, title, body, action, className = "" }: { icon: React.ReactNode; tint: string; title: string; body?: string; action?: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col items-center text-center md:items-start md:text-left ${className}`}>
      <span aria-hidden className={`grid size-12 place-items-center rounded-2xl ${tint}`}>
        {icon}
      </span>
      <h2 className="mt-4 text-xl font-semibold">{title}</h2>
      {body && <p className="mt-1 max-w-md text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

function Chooser({ onPick, creating }: { onPick: (k: DocKind) => void; creating: DocKind | null }) {
  const tr = useT();
  return (
    <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:gap-x-5 sm:gap-y-7">
      {PICKER_TEMPLATES.map((t) => (
        <button key={t.kind} onClick={() => onPick(t.kind)} disabled={!!creating} className="group flex flex-col items-start self-start text-left" title={tr(`types.${t.kind}.blurb`)}>
          <div className="transition-transform group-hover:-translate-y-1 group-focus-visible:-translate-y-1">
            <TemplatePreview kind={t.kind} width={140} />
          </div>
          <div className="mt-2.5 font-semibold">
            {t.ml} <span className="text-sm font-normal text-muted">{t.en}</span>
          </div>
          <p className="mt-0.5 text-xs leading-snug text-muted">{creating === t.kind ? <span className="inline-flex items-center gap-1.5 text-accent"><span className="ink-spinner" aria-hidden />{tr("desk.opening")}</span> : tr(`types.${t.kind}.blurb`)}</p>
        </button>
      ))}
    </div>
  );
}

export default function DeskPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<InkLoader label="loading.desk" />}>
        <Desk />
      </Suspense>
    </RequireAuth>
  );
}
