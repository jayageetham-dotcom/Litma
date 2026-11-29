"use client";
import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { BookOpenText, CornerDownLeft } from "lucide-react";
import { store } from "@/lib/store";
import { tabsFor, type StoryItem } from "@/lib/story";
import { collectCharacters } from "@/extensions/screenplay";
import type { DocSettings, LitmaDoc } from "@/lib/types";
import { useT } from "@/i18n/react";

const ml = { fontFamily: "'Noto Sans Malayalam'" } as const;

/** Side-panel view of the Story World: quick insert of names, plus document notes. */
export function StoryPanel({ editor, doc, settings, onChange, onOpen, refresh = 0 }: { editor: Editor; doc: LitmaDoc; settings: DocSettings; onChange: (p: Partial<DocSettings>) => void; onOpen: () => void; refresh?: number }) {
  const tr = useT();
  const [items, setItems] = useState<StoryItem[]>([]);
  useEffect(() => {
    store.listStory(doc.id).then(setItems).catch(() => {});
  }, [doc.id, refresh]);
  const tabs = tabsFor(doc.kind).filter((t) => t.kind === "character" || t.kind === "location" || t.kind === "item");
  const detected = doc.kind === "screenplay" || doc.kind === "drama" ? collectCharacters(editor.state.doc) : [];
  const known = new Set(items.filter((i) => i.kind === "character").map((i) => i.name));
  const insert = (name: string) => editor.chain().focus().insertContent(name).run();

  return (
    <div className="space-y-5">
      <button className="btn btn-primary w-full justify-center !py-2 !text-sm" onClick={onOpen}>
        <BookOpenText size={15} /> {tr("story.panel.open")}
      </button>
      {tabs.map((t) => {
        const list = items.filter((i) => i.kind === t.kind && i.name);
        const extra = t.kind === "character" ? detected.filter((d) => !known.has(d)) : [];
        return (
          <section key={t.kind}>
            <h4 className="mb-1.5 text-xs font-semibold text-highlight">
              {t.ml} · {t.label}
            </h4>
            {list.length + extra.length === 0 ? (
              <p className="text-xs text-muted">{tr("story.panel.none")}</p>
            ) : (
              <ul className="space-y-0.5">
                {list.map((i) => (
                  <li key={i.id} className="group flex items-center justify-between rounded px-2 py-1 hover:bg-subtle">
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium" style={ml}>
                        {i.name}
                      </span>
                      {i.summary && (
                        <span className="block truncate text-xs text-muted" style={ml}>
                          {i.summary}
                        </span>
                      )}
                    </span>
                    <button className="grid size-9 place-items-center rounded text-muted hover:text-accent [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100" onClick={() => insert(i.name)} title={tr("story.panel.insert")} aria-label={`${tr("story.panel.insert")}: ${i.name}`}>
                      <CornerDownLeft size={13} />
                    </button>
                  </li>
                ))}
                {extra.map((n) => (
                  <li key={n} className="group flex items-center justify-between rounded px-2 py-1 hover:bg-subtle">
                    <span className="truncate text-[14px] text-muted" style={ml}>
                      {n} <span className="text-[11px]">({tr("story.panel.inScript")})</span>
                    </span>
                    <button
                      className="text-xs text-accent opacity-0 group-hover:opacity-100"
                      onClick={async () => {
                        const it = await store.saveStory({ document_id: doc.id, kind: "character", name: n });
                        setItems((x) => [...x, it]);
                      }}
                    >
                      {tr("app.books.add")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <section>
        <h4 className="mb-1.5 text-xs font-semibold text-highlight">{tr("story.panel.notes")}</h4>
        <textarea className="field min-h-36 !text-[14px] leading-relaxed" placeholder={tr("story.panel.notesHint")} value={settings.notes ?? ""} onChange={(e) => onChange({ notes: e.target.value })} style={ml} />
      </section>
    </div>
  );
}
