"use client";
/**
 * Spelling check in the browser: word lists from /dict/words, the common words, the writer's own
 * words (with the account) and the words they use in their other works, and the mlmorph engine on
 * the server (lib/spell-engine.ts) when it can be reached. Quiet by default: an unknown word is only
 * asked about when it is one small edit from a common word (shared spell.ts).
 */
import { recordSpellAct, type SpellAct } from "./spell-history";
import { BASE } from "./config";
import { loadIndex } from "./dictionary";
import { store } from "./store";
import { mlShardName } from "@litma/shared/dict";
import { createSpeller, type SpellIssue } from "@litma/shared/spell";
import { createCommonWords, learnWords, mergeMyWords, plainWord, type CommonWords } from "@litma/shared/spell-words";
import { spellEngine } from "./spell-engine";

const speller = createSpeller(
  (path) =>
    fetch(`${BASE}/dict/${path}.txt`)
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null),
  loadIndex,
  mlShardName
);

const LS_MINE = "litma:my-words";

/**
 * The common words (the top of /dict/manglish-words.txt, the same file the Manglish suggestions
 * use, so the browser and the service worker usually have it already): only a word one small edit
 * from one of them is asked about as a likely typo.
 */
let common: CommonWords | null = null;
let commonLoading: Promise<CommonWords | null> | null = null;
const commonWords = () => common;
function loadCommonWords(): Promise<CommonWords | null> {
  commonLoading ??= fetch(`${BASE}/dict/manglish-words.txt`)
    .then((r) => (r.ok ? r.text() : null))
    .then((t) => (t ? (common = createCommonWords(t.split("\n"))) : null))
    .catch(() => null)
    .then((c) => {
      if (!c) commonLoading = null; // try again next time
      return c;
    });
  return commonLoading;
}
const LS_PREFS = "litma:spell";
export const SPELL_EVENT = "litma:spell";

export interface SpellPrefs {
  /** marks shown in the editor */
  on: boolean;
  /** also mark words the dictionary doesn't have */
  unknown: boolean;
  /** spacing around punctuation */
  punct: boolean;
}

export function spellPrefs(): SpellPrefs {
  try {
    return { on: true, unknown: false, punct: true, ...JSON.parse(localStorage.getItem(LS_PREFS) ?? "{}") };
  } catch {
    return { on: true, unknown: false, punct: true };
  }
}
export function setSpellPrefs(p: Partial<SpellPrefs>) {
  try {
    localStorage.setItem(LS_PREFS, JSON.stringify({ ...spellPrefs(), ...p }));
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(SPELL_EVENT));
}

/**
 * The writer's own words ("Add to my words"): never marked again, on every device. Kept with the
 * account (profiles.preferences.myWords, at most MY_WORDS_MAX); local mode keeps them in this
 * browser. The list this device kept before (litma:my-words) is merged into the account once.
 */
let mine = readDevice();
let accountLoaded: Promise<void> | null = null;
function readDevice(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(LS_MINE) ?? "[]"));
  } catch {
    return new Set();
  }
}
function writeDevice(words: string[]) {
  try {
    localStorage.setItem(LS_MINE, JSON.stringify(words));
  } catch {
    /* storage blocked */
  }
}
const changed = () => window.dispatchEvent(new Event(SPELL_EVENT));

/** Load the account's words (once per visit) and merge the old device list into them. */
export function loadMyWords(): Promise<void> {
  if (!store.isCloud()) return Promise.resolve();
  accountLoaded ??= (async () => {
    const p = await store.getProfile().catch(() => null);
    if (!p) {
      accountLoaded = null; // signed out or offline with nothing kept: try again later
      return;
    }
    const account = Array.isArray(p.preferences?.myWords) ? (p.preferences.myWords as string[]) : [];
    const device = [...readDevice()];
    const merged = mergeMyWords(account, device);
    mine = new Set(merged);
    if (merged.length !== account.length) await store.updateProfile({ preferences: { ...(p.preferences ?? {}), myWords: merged } }).catch(() => {});
    writeDevice(merged); // this device's copy follows the account from now on
    changed();
  })();
  return accountLoaded;
}

/** Save a change to the writer's words: the latest account list with this word added or taken out. */
async function saveMine(word: string, add: boolean) {
  if (!store.isCloud()) return writeDevice([...mine]);
  await loadMyWords();
  const p = await store.getProfile().catch(() => null);
  if (!p) return writeDevice([...mine]);
  const account = Array.isArray(p.preferences?.myWords) ? (p.preferences.myWords as string[]) : [];
  const next = add ? mergeMyWords(account, [word]) : account.filter((w) => w !== word);
  mine = new Set(mergeMyWords(next));
  writeDevice([...mine]);
  await store.updateProfile({ preferences: { ...(p.preferences ?? {}), myWords: next } }).catch(() => {});
}

/** The writer's own words. */
export function myWords(): Set<string> {
  void loadMyWords();
  return mine;
}

/** Sent when a word is added, so the editor can confirm it with an Undo (SpellToast). */
export const MY_WORD_EVENT = "litma:my-word";

/** Add to my words: never marked again, on every device. Undoable with Ctrl/⌘+Z (`record`). */
export function addMyWord(raw: string, record = true) {
  const w = plainWord(raw);
  if (!w || mine.has(w)) return;
  mine = new Set(mergeMyWords([...mine], [w]));
  changed();
  void saveMine(w, true);
  let act: SpellAct | null = null;
  if (record) {
    act = { undo: () => removeMyWord(w), redo: () => addMyWord(w, false) };
    recordSpellAct(act);
  }
  window.dispatchEvent(new CustomEvent(MY_WORD_EVENT, { detail: { word: w, act } }));
}
export function removeMyWord(raw: string) {
  const w = plainWord(raw);
  if (!mine.has(w)) return;
  mine = new Set([...mine].filter((x) => x !== w));
  changed();
  void saveMine(w, false);
}

/**
 * Words accepted with "Ignore" before Nov 2026, kept with the work (`settings.spellIgnored`):
 * still read, so nothing a writer accepted is marked again. Nothing new is added to them.
 */
const ignored = new Set<string>();
/** The open work's earlier ignored words (empty when the work closes). */
export function setWorkIgnored(words: string[]) {
  ignored.clear();
  for (const w of words) ignored.add(w);
  changed();
}

/**
 * Words the writer uses in their other works (shared learnWords: in two works, or three times):
 * counted as known. Built from the text this device already keeps (store.writerTexts), per account
 * and per visit; nothing is sent anywhere.
 */
let learned = new Set<string>();
let learnedFor = "";
export async function learnFromWorks(openId: string | null) {
  const key = openId ?? "";
  if (learnedFor === key) return;
  learnedFor = key;
  const texts = await store.writerTexts().catch(() => []);
  if (learnedFor !== key) return;
  learned = learnWords(texts.filter((t) => t.id !== openId).map((t) => t.text));
  changed();
}
/** For tests and sign-out: forget the learned words. */
export function forgetLearned() {
  learned = new Set();
  learnedFor = "";
}

/** The open work's Story World names: the writer's own words, never marked as unknown. */
let storyWords = new Set<string>();
export function setStoryWords(words: string[]) {
  storyWords = new Set(words);
  window.dispatchEvent(new Event(SPELL_EVENT));
}

/** The check the editor runs on each text block. */
export function blockChecker(): (text: string) => Promise<SpellIssue[]> {
  const p = spellPrefs();
  const known = new Set([...myWords(), ...ignored, ...storyWords, ...learned]);
  // the common words decide what is a likely typo; until they have loaded only broken letters and
  // listed misspellings are marked, and the check runs again once they are there
  const common = commonWords();
  if (!common) void loadCommonWords().then((c) => c && changed());
  return async (text) =>
    (await speller.check(text, { unknown: p.unknown, mine: known, engine: spellEngine, punctuation: p.punct, common: common ?? undefined })).filter((i) => i.kind === "punct" || !known.has(plainWord(i.text)));
}
