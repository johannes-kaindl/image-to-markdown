// vendored from code-kit@0.145.0, src/ts/pure/critic-review.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Review the CriticMarkup of a note: read the marks and comment threads, decide each change, comment, reply, resolve, show them as cards, and collect what is still open for the next
 *  round of a model.
 *
 *  Origin: diachronic `src/core/review.ts` and `src/core/review-vm.ts` (moved into obsidian-kit in wave 42, then lifted here as the review core of obsidian-kit
 *  `critic-review-panel`, design "Runde A", K-C). Diachronic keeps a metadata block in the note (who proposed what, when, in which round); every other plugin writes plain marks.
 *  What differs between the two is behind {@link ReviewStore}:
 *
 *  - {@link plainReviewStore} (the default): the head is the frontmatter, everything else is the body, and **nothing besides the marks goes into the note**. There is no place for a
 *    state, so "resolve" removes the comments of a thread (and unwraps the highlight they hang on) and there is no "reopen"; the state of the note before that is the caller's
 *    snapshot or the editor's undo.
 *  - A store with entries (Diachronic's metadata block): decisions and "resolved" are kept as entry states, nothing is removed from the text but the decided mark.
 *
 *  What is fixed here, and why:
 *
 *  1. **A decision applies only to the place the person saw.** `decide` takes the raw text of the mark (`expectedRaw`), `addComment` on a span and the thread actions take the raw
 *     text of the span (`expect`); anything else is `stale` and nothing changes. Identifiers of marks without an entry are positions and age.
 *  2. **No nesting.** A comment on a selection that touches a mark goes behind it. A comment never lands in code.
 *  3. **Only marks the text holds.** An entry whose mark is gone is reported (`orphans`), never dropped silently.
 *
 *  Offsets of marks are offsets in the body; add `bodyStart` for offsets in the whole text. Pure: no I/O, no clock. */

import { clipContext } from "./clip-context";
import { buildComment, buildHighlight, codeSpans, parseCritic, resolveMarks, type CriticMark } from "./critic-markup";
import { locateQuote, quoteAt, type TextQuote } from "./text-anchor";
import { diffWords, wordDiffSegments, type DiffSegment } from "./word-diff";

export type ReviewEntryKind = "insertion" | "deletion" | "substitution" | "comment";
export type ReviewEntryState = "open" | "accepted" | "rejected" | "resolved";

/** What a store with metadata knows about a mark. */
export interface ReviewEntry {
  id: string;
  kind: ReviewEntryKind;
  author: string;
  /** ISO 8601 in UTC with `Z`. */
  time: string;
  round: number;
  state: ReviewEntryState;
  quote: TextQuote;
  thread?: string;
}

export interface ReviewParts {
  /** Before the body (frontmatter); never read for marks. */
  head: string;
  body: string;
  entries: ReviewEntry[];
  /** Behind the body (and behind the metadata block, if the store keeps one). */
  tail: string;
}

export type ReviewStoreError = "zone-broken" | "zone-unreadable";
export type ReviewSplit = { ok: true; parts: ReviewParts } | { ok: false; reason: ReviewStoreError };

export interface ReviewStore {
  split(text: string): ReviewSplit;
  /** The whole note again. A store without entries ignores `entries`. */
  join(parts: ReviewParts): string;
  /** `false`: the note holds nothing but the text and its marks. */
  keepsEntries: boolean;
}

/** Where the frontmatter ends: a first line that is exactly `---` (a BOM in front of it belongs to it) up to the first line that is exactly `---`. The rule Obsidian's
 *  `getFrontMatterInfo` follows (measured 1.15.1 in obsidian-kit `locateFrontmatter`), plus the BOM, so that no mark is ever read into or written into something that looks like YAML. */
export function frontmatterEnd(text: string): number {
  const first = /^\uFEFF?---\r?\n/.exec(text);
  if (!first) return 0;
  let pos = first[0].length;
  for (;;) {
    const nl = text.indexOf("\n", pos);
    const lineEnd = nl === -1 ? text.length : nl;
    const line = text.slice(pos, text.charAt(lineEnd - 1) === "\r" && lineEnd > pos ? lineEnd - 1 : lineEnd);
    if (line === "---") return nl === -1 ? text.length : nl + 1;
    if (nl === -1) return 0;
    pos = nl + 1;
  }
}

export const plainReviewStore: ReviewStore = {
  split(text) {
    const at = frontmatterEnd(text);
    return { ok: true, parts: { head: text.slice(0, at), body: text.slice(at), entries: [], tail: "" } };
  },
  join: (parts) => parts.head + parts.body + parts.tail,
  keepsEntries: false,
};

/** A change mark in the text with its entry (`null`: no metadata). */
export interface ReviewMark { entryId: string | null; mark: CriticMark; entry: ReviewEntry | null }
export interface ReviewThread {
  id: string;
  anchor: CriticMark | null;
  comments: Array<{ entry: ReviewEntry | null; mark: CriticMark }>;
  resolved: boolean;
}
export interface ReviewModel {
  /** Where the body starts in the whole text. */
  bodyStart: number;
  marks: ReviewMark[];
  threads: ReviewThread[];
  /** Open or resolved entries without a mark. */
  orphans: ReviewEntry[];
}

export type ReviewRefusal = "stale" | "not-found" | "terminator" | "in-code" | ReviewStoreError;
export type ReviewEdit = { ok: true; text: string } | { ok: false; reason: ReviewRefusal };

/** Where a card points: offsets in the body, the raw text there, and whether a metadata entry stands behind it. */
export interface ReviewPlace { raw: string; start: number; end: number; entry: boolean }

export interface ReviewCommentInput {
  author: string;
  time: string;
  round: number;
  body: string;
  newId: () => string;
  /** The raw text the caller saw at the span (comment on a selection) or the thread (reply); anything else is `stale`. */
  expect?: string;
}

export interface ReviewResolveInput {
  time: string;
  round: number;
  newId: () => string;
  unknownAuthor: string;
  /** The raw text of the thread the caller saw; anything else is `stale`. */
  expect?: string;
}

/* ── Cards ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** A segment of the excerpt on a card; `author` is a colour slot. */
export interface ReviewCardSegment { kind: "same" | "ins" | "del"; text: string; author?: number }
export interface ReviewChangeCard {
  kind: "change";
  id: string;
  author: string;
  when: string;
  changeKind: "insertion" | "deletion" | "substitution";
  segments: ReviewCardSegment[];
  stale?: boolean;
  authorSlot?: number;
}
export interface ReviewCommentCard {
  kind: "comment";
  id: string;
  anchorText: string | null;
  thread: Array<{ author: string; when: string; text: string }>;
  resolved: boolean;
}
/** The shape of obsidian-kit `review-list` items. */
export type ReviewCard = ReviewChangeCard | ReviewCommentCard;

export interface ReviewCardOptions {
  /** Characters of context on each side of the change on a card. */
  radius: number;
  /** Display text of a time (local, relative); not called for marks without an entry. */
  when: (iso: string) => string;
  colorByAuthor: boolean;
  /** Colour slot 0–5 per author name. */
  slotOf: (author: string) => number;
  /** Name shown for marks without an entry and without a `Name: ` prefix in the comment. */
  unknownAuthor: string;
}

/* ── Feedback for the next round ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface NoteFeedbackItem {
  /** The change the thread hangs on, if it is one. */
  change: { kind: "insertion" | "deletion" | "substitution"; before: string; after: string } | null;
  /** The highlighted passage the thread hangs on, if it is one. */
  quote: string | null;
  comments: Array<{ author: string; text: string }>;
}

export type NoteFeedbackResult =
  | { ok: true; items: NoteFeedbackItem[]; base: string; proposal: string }
  | { ok: false; reason: ReviewStoreError };

export interface NoteFeedbackLabels {
  heading: string;
  insertion: (text: string) => string;
  deletion: (text: string) => string;
  substitution: (before: string, after: string) => string;
  highlight: (text: string) => string;
  /** A comment without anchor. */
  note: string;
}

const oneLine = (text: string): string => text.replace(/\r?\n/g, " / ");

/** The open comments as a text block for the next instruction to the model, one line per thread; `""` without items. */
export function formatNoteFeedback(items: readonly NoteFeedbackItem[], labels: NoteFeedbackLabels): string {
  if (items.length === 0) return "";
  const lines = items.map((it) => {
    const at = it.change
      ? it.change.kind === "insertion" ? labels.insertion(oneLine(it.change.after))
        : it.change.kind === "deletion" ? labels.deletion(oneLine(it.change.before))
          : labels.substitution(oneLine(it.change.before), oneLine(it.change.after))
      : it.quote !== null ? labels.highlight(oneLine(it.quote)) : labels.note;
    return `- ${at}: ${it.comments.map((c) => `${c.author}: ${oneLine(c.text)}`).join(" | ")}`;
  });
  return `${labels.heading}\n${lines.join("\n")}`;
}

/* ── Internals ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Identifier of a mark without an entry: its position in the body. */
const FOREIGN = "foreign:";
const foreignId = (start: number): string => `${FOREIGN}${start}`;
export const isForeignReviewId = (id: string): boolean => id.startsWith(FOREIGN);

type ChangeKind = "insertion" | "deletion" | "substitution";
const isChangeKind = (k: string): k is ChangeKind => k === "insertion" || k === "deletion" || k === "substitution";
const isChange = (m: CriticMark): boolean => isChangeKind(m.kind);
const rawOf = (body: string, m: CriticMark): string => body.slice(m.start, m.end);
const NAME_PREFIX = /^([^:\n]{1,40}): /;

export function reviewAuthorOf(entry: ReviewEntry | null, text: string, unknown: string): string {
  if (entry) return entry.author;
  return NAME_PREFIX.exec(text)?.[1] ?? unknown;
}

/** The comment text without the leading name (it stands in the meta line). */
function bodyOf(entry: ReviewEntry | null, text: string): string {
  const name = entry ? entry.author : NAME_PREFIX.exec(text)?.[1];
  return name !== undefined && text.startsWith(`${name}: `) ? text.slice(name.length + 2) : text;
}

/** Colour slot 0–5 of an author: the place among the participants, else a stable value from the name. */
export function reviewAuthorSlot(author: string, participants: readonly string[] = []): number {
  const i = participants.indexOf(author);
  if (i >= 0) return i % 6;
  let h = 0;
  for (const ch of author) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return h % 6;
}

interface Analysis {
  marks: CriticMark[];
  /** Mark index → entry. */
  paired: Map<number, ReviewEntry>;
  orphans: ReviewEntry[];
}

function analyse(parts: ReviewParts): Analysis {
  const marks = parseCritic(parts.body, { skipFrontmatter: false }).marks;
  const paired = new Map<number, ReviewEntry>();
  const orphans: ReviewEntry[] = [];
  const pending: ReviewEntry[] = [];
  for (const e of parts.entries) {
    if (e.state !== "open" && e.state !== "resolved") continue;
    const r = locateQuote(parts.body, e.quote);
    if (r.kind === "found") {
      const i = marks.findIndex((m) => m.start === r.start && m.end === r.end);
      if (i >= 0 && !paired.has(i)) paired.set(i, e);
      else orphans.push(e);
    } else if (r.kind === "ambiguous") pending.push(e);
    else orphans.push(e);
  }
  // Two equal marks with equal context cannot be told apart by the quote: assign in order, guess nothing.
  for (const e of pending) {
    const i = marks.findIndex((m, k) => !paired.has(k) && rawOf(parts.body, m) === e.quote.exact);
    if (i >= 0) paired.set(i, e);
    else orphans.push(e);
  }
  return { marks, paired, orphans };
}

/** Threads from the marks: a comment belongs to the mark it touches and to the comments that follow it without a gap. */
function buildThreads(a: Analysis): ReviewThread[] {
  const out: ReviewThread[] = [];
  let cur: ReviewThread | null = null;
  let prevEnd = -1;
  a.marks.forEach((m, i) => {
    if (m.kind === "comment") {
      const entry = a.paired.get(i) ?? null;
      if (!cur || m.start !== prevEnd) cur = { id: "", anchor: null, comments: [], resolved: false };
      if (cur.comments.length === 0) out.push(cur);
      cur.comments.push({ entry, mark: m });
    } else {
      cur = { id: "", anchor: m, comments: [], resolved: false };
    }
    prevEnd = m.end;
  });
  const threads = out.filter((t) => t.comments.length > 0);
  for (const t of threads) {
    const first = t.comments[0];
    t.id = first?.entry ? (first.entry.thread ?? first.entry.id) : foreignId(first?.mark.start ?? 0);
    t.resolved = t.comments.every((c) => c.entry !== null && c.entry.state === "resolved");
  }
  return threads;
}

/** Body span of a thread: from the anchor it touches (or the first comment) to the last comment. */
function threadSpan(t: ReviewThread): { start: number; end: number } {
  const head = t.comments[0]?.mark;
  const first = t.anchor && head && t.anchor.end === head.start ? t.anchor : head;
  const last = t.comments[t.comments.length - 1]?.mark;
  return { start: first?.start ?? 0, end: last?.end ?? 0 };
}

interface Edit { from: number; to: number; insert: string }

/** The comments that follow mark `i` without a gap. */
function followers(a: Analysis, i: number): number[] {
  const out: number[] = [];
  let end = a.marks[i]?.end ?? -1;
  for (let k = i + 1; k < a.marks.length; k++) {
    const m = a.marks[k];
    if (!m || m.kind !== "comment" || m.start !== end) break;
    out.push(k);
    end = m.end;
  }
  return out;
}

function remainingText(m: CriticMark, decision: "accept" | "reject"): string {
  const accept = decision === "accept";
  if (m.kind === "insertion") return accept ? m.text : "";
  if (m.kind === "deletion") return accept ? "" : m.text;
  return accept ? (m.replacement ?? "") : m.text;
}

const anchorText = (m: CriticMark | null): string | null => (m === null ? null : m.kind === "substitution" ? `${m.text} → ${m.replacement ?? ""}` : m.text);

/** Removes comments and unwraps highlights (marks in a body: frontmatter is not special). */
function stripBodyComments(body: string): string {
  let out = "";
  let pos = 0;
  for (const m of parseCritic(body, { skipFrontmatter: false }).marks) {
    if (m.kind !== "comment" && m.kind !== "highlight") continue;
    out += body.slice(pos, m.start) + (m.kind === "highlight" ? m.text : "");
    pos = m.end;
  }
  return out + body.slice(pos);
}

/** An open change mark with its place in the whole text (the offsets of `ReviewMark.mark` count from the body). */
export interface OpenChangeMark { start: number; end: number; raw: string; mark: ReviewMark }

/** The open changes of `model` with their places in `text`, in the order of `model.marks`. `text` is the note `model` was read from. */
export function openChangeMarks(model: ReviewModel, text: string): OpenChangeMark[] {
  return model.marks.map((mark) => {
    const start = model.bodyStart + mark.mark.start;
    const end = model.bodyStart + mark.mark.end;
    return { start, end, raw: text.slice(start, end), mark };
  });
}

/** The context of a card shows what foreign marks do, not their characters: read as accepted, without comments. */
function plainContext(text: string): string {
  return stripBodyComments(resolveMarks(text, parseCritic(text, { skipFrontmatter: false }).marks, "accept"));
}

interface ChangeText { kind: ChangeKind; text: string; replacement?: string | undefined }

function coreSegments(mark: ChangeText, slot: number | undefined): ReviewCardSegment[] {
  const withSlot = (s: ReviewCardSegment): ReviewCardSegment => (slot === undefined || s.kind === "same" ? s : { ...s, author: slot });
  if (mark.kind === "insertion") return [withSlot({ kind: "ins", text: mark.text })];
  if (mark.kind === "deletion") return [withSlot({ kind: "del", text: mark.text })];
  const next = mark.replacement ?? "";
  return wordDiffSegments(mark.text, next, diffWords(mark.text, next).changes).map((s: DiffSegment) => withSlot({ kind: s.kind, text: s.text }));
}

/* ── The review of one store ──────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface CriticReview {
  readonly store: ReviewStore;
  readReview(text: string): ReviewModel | { error: ReviewStoreError };
  /** Accept or reject one change. Applied only if the place still holds exactly `expectedRaw`, else `stale`. */
  decide(text: string, id: string, expectedRaw: string, decision: "accept" | "reject"): ReviewEdit;
  /** All open changes at once (back to front); comments stay. */
  decideAll(text: string, decision: "accept" | "reject"): ReviewEdit;
  /** A comment on a change card (`{ entryId }`, behind the mark or its thread) or on a span of the whole text (`{==span==}{>>Name: text<<}`; behind the last mark it touches). */
  addComment(text: string, at: { start: number; end: number } | { entryId: string }, input: ReviewCommentInput): ReviewEdit;
  /** A reply behind the last comment; a resolved thread is open again. */
  reply(text: string, threadId: string, input: ReviewCommentInput): ReviewEdit;
  /** Resolve and reopen. With a store without entries "resolve" removes the comments of the thread and "reopen" is `not-found`. */
  setResolved(text: string, threadId: string, resolved: boolean, input?: ReviewResolveInput): ReviewEdit;
  /** The note as cards: in text order (a change before its thread), entries without a mark at the end. `text` is the note `model` was read from. */
  toReviewCards(model: ReviewModel, text: string, opts: ReviewCardOptions): ReviewCard[];
  /** Per card id the place it points at. */
  places(model: ReviewModel, text: string): Map<string, ReviewPlace>;
  /** What is still open for the next round: the open comment threads, the note with every open change rejected (`base`) and with every one accepted (`proposal`), both without comments. */
  feedbackFromNote(text: string, opts?: { unknownAuthor?: string }): NoteFeedbackResult;
}

export function criticReview(store: ReviewStore = plainReviewStore): CriticReview {
  /** Applies a change of the body and keeps the entries up to date: quotes of the other marks are taken from the new text, `updates` sets states, `fresh` adds entries. */
  function rewrite(parts: ReviewParts, a: Analysis, edit: Edit, updates: Map<string, ReviewEntryState>, fresh: (newBody: string) => ReviewEntry[] = () => []): string {
    const body = parts.body.slice(0, edit.from) + edit.insert + parts.body.slice(edit.to);
    const delta = edit.insert.length - (edit.to - edit.from);
    const refreshed = new Map<string, { start: number; end: number }>();
    a.paired.forEach((e, i) => {
      const m = a.marks[i];
      if (!m) return;
      if (m.end <= edit.from) refreshed.set(e.id, { start: m.start, end: m.end });
      else if (m.start >= edit.to) refreshed.set(e.id, { start: m.start + delta, end: m.end + delta });
    });
    const entries = parts.entries.map((e) => {
      const span = refreshed.get(e.id);
      const state = updates.get(e.id);
      let next = e;
      if (span && state === undefined) next = { ...e, quote: quoteAt(body, span.start, span.end) };
      if (state !== undefined) next = { ...next, state };
      return next;
    });
    return store.join({ ...parts, body, entries: [...entries, ...fresh(body)] });
  }

  function decideAt(parts: ReviewParts, a: Analysis, i: number, decision: "accept" | "reject"): string {
    const m = a.marks[i];
    if (!m) return store.join(parts);
    const rest = remainingText(m, decision);
    let insert = rest;
    // A comment behind the mark stays anchored on the remaining text; without text it stays without an anchor.
    if (rest !== "" && followers(a, i).length > 0) {
      const h = buildHighlight(rest);
      if (h.ok) insert = h.text;
    }
    const entry = a.paired.get(i);
    const updates = new Map<string, ReviewEntryState>();
    if (entry) updates.set(entry.id, decision === "accept" ? "accepted" : "rejected");
    return rewrite(parts, a, { from: m.start, to: m.end, insert }, updates);
  }

  function commentEntry(input: ReviewCommentInput, id: string, thread: string, newBody: string, start: number, end: number): ReviewEntry {
    return { id, kind: "comment", author: input.author, time: input.time, round: input.round, state: "open", quote: quoteAt(newBody, start, end), thread };
  }

  function readReview(text: string): ReviewModel | { error: ReviewStoreError } {
    const s = store.split(text);
    if (!s.ok) return { error: s.reason };
    const a = analyse(s.parts);
    const marks: ReviewMark[] = [];
    a.marks.forEach((m, i) => {
      if (!isChange(m)) return;
      const entry = a.paired.get(i) ?? null;
      marks.push({ entryId: entry ? entry.id : foreignId(m.start), mark: m, entry });
    });
    return { bodyStart: s.parts.head.length, marks, threads: buildThreads(a), orphans: a.orphans };
  }

  function decide(text: string, id: string, expectedRaw: string, decision: "accept" | "reject"): ReviewEdit {
    const s = store.split(text);
    if (!s.ok) return s;
    const { parts } = s;
    const a = analyse(parts);
    let idx: number;
    if (isForeignReviewId(id)) {
      const at = Number(id.slice(FOREIGN.length));
      const same = a.marks.map((m, k) => ({ m, k })).filter(({ m, k }) => isChange(m) && !a.paired.has(k) && rawOf(parts.body, m) === expectedRaw);
      idx = (same.find(({ m }) => m.start === at) ?? (same.length === 1 ? same[0] : undefined))?.k ?? -1;
      if (idx < 0) return { ok: false, reason: "stale" };
    } else {
      if (!parts.entries.some((e) => e.id === id)) return { ok: false, reason: "not-found" };
      idx = [...a.paired].find(([, e]) => e.id === id)?.[0] ?? -1;
      if (idx < 0) return { ok: false, reason: "stale" };
    }
    const m = a.marks[idx];
    if (!m || !isChange(m)) return { ok: false, reason: "not-found" };
    if (rawOf(parts.body, m) !== expectedRaw) return { ok: false, reason: "stale" };
    return { ok: true, text: decideAt(parts, a, idx, decision) };
  }

  function decideAll(text: string, decision: "accept" | "reject"): ReviewEdit {
    let cur = text;
    // One mark at a time, from the end: the places before it stay, and the quotes of the entries are taken anew each time.
    for (;;) {
      const s = store.split(cur);
      if (!s.ok) return s;
      const a = analyse(s.parts);
      let last = -1;
      a.marks.forEach((m, k) => { if (isChange(m)) last = k; });
      if (last < 0) return { ok: true, text: cur };
      cur = decideAt(s.parts, a, last, decision);
    }
  }

  /** Without entries there are no quotes to keep: all changes in one pass (a note with thousands of marks must not be parsed once per mark). */
  function decideAllPlain(text: string, decision: "accept" | "reject"): ReviewEdit {
    const s = store.split(text);
    if (!s.ok) return s;
    const { parts } = s;
    const a = analyse(parts);
    let out = "";
    let pos = 0;
    a.marks.forEach((m, i) => {
      if (!isChange(m)) return;
      const rest = remainingText(m, decision);
      let insert = rest;
      if (rest !== "" && a.marks[i + 1]?.kind === "comment" && a.marks[i + 1]?.start === m.end) {
        const h = buildHighlight(rest);
        if (h.ok) insert = h.text;
      }
      out += parts.body.slice(pos, m.start) + insert;
      pos = m.end;
    });
    if (pos === 0 && !a.marks.some(isChange)) return { ok: true, text };
    return { ok: true, text: store.join({ ...parts, body: out + parts.body.slice(pos) }) };
  }

  function addComment(text: string, at: { start: number; end: number } | { entryId: string }, input: ReviewCommentInput): ReviewEdit {
    const s = store.split(text);
    if (!s.ok) return s;
    const { parts } = s;
    const a = analyse(parts);
    const c = buildComment(`${input.author}: ${input.body}`);
    if (!c.ok) return { ok: false, reason: "terminator" };
    const id = input.newId();

    const behind = (i: number): ReviewEdit => {
      const chain = followers(a, i);
      const last = chain.length > 0 ? a.marks[chain[chain.length - 1] ?? i] : a.marks[i];
      const first = chain[0] !== undefined ? a.paired.get(chain[0]) : undefined;
      const pos = last?.end ?? 0;
      const threadId = first ? (first.thread ?? first.id) : id;
      return { ok: true, text: rewrite(parts, a, { from: pos, to: pos, insert: c.text }, new Map(), (nb) => [commentEntry(input, id, threadId, nb, pos, pos + c.text.length)]) };
    };

    if ("entryId" in at) {
      const i = [...a.paired].find(([, e]) => e.id === at.entryId)?.[0] ?? -1;
      if (i < 0) return { ok: false, reason: "not-found" };
      return behind(i);
    }

    const from = at.start - parts.head.length;
    const to = at.end - parts.head.length;
    if (from < 0 || to > parts.body.length || from > to) return { ok: false, reason: "not-found" };
    if (input.expect !== undefined && parts.body.slice(from, to) !== input.expect) return { ok: false, reason: "stale" };
    const code = codeSpans(parts.body);
    if ([...code.fenced, ...code.inline].some(([x, y]) => (from === to ? x < from && from < y : x < to && y > from))) return { ok: false, reason: "in-code" };

    const touched = a.marks.map((m, k) => ({ m, k })).filter(({ m }) => (from === to ? m.start < from && from < m.end : m.start < to && m.end > from));
    if (touched.length > 0) return behind(touched[touched.length - 1]?.k ?? 0);
    if (from === to) {
      return { ok: true, text: rewrite(parts, a, { from, to, insert: c.text }, new Map(), (nb) => [commentEntry(input, id, id, nb, from, from + c.text.length)]) };
    }
    const h = buildHighlight(parts.body.slice(from, to));
    if (!h.ok) return { ok: false, reason: "terminator" };
    return { ok: true, text: rewrite(parts, a, { from, to, insert: h.text + c.text }, new Map(), (nb) => [commentEntry(input, id, id, nb, from + h.text.length, from + h.text.length + c.text.length)]) };
  }

  function findThread(parts: ReviewParts, a: Analysis, threadId: string, expect: string | undefined): ReviewThread | ReviewRefusal {
    const threads = buildThreads(a);
    const holds = (t: ReviewThread): boolean => { const sp = threadSpan(t); return parts.body.slice(sp.start, sp.end) === expect; };
    const thread = threads.find((t) => t.id === threadId);
    if (expect === undefined) return thread ?? "not-found";
    if (thread && holds(thread)) return thread;
    // A position identifier ages: the thread elsewhere is the one only if it stands there exactly once.
    if (isForeignReviewId(threadId)) {
      const same = threads.filter((t) => isForeignReviewId(t.id) && holds(t));
      return same.length === 1 && same[0] ? same[0] : "stale";
    }
    return thread ? "stale" : "not-found";
  }

  function reply(text: string, threadId: string, input: ReviewCommentInput): ReviewEdit {
    const s = store.split(text);
    if (!s.ok) return s;
    const { parts } = s;
    const a = analyse(parts);
    const thread = findThread(parts, a, threadId, input.expect);
    if (typeof thread === "string") return { ok: false, reason: thread };
    const last = thread.comments[thread.comments.length - 1];
    if (!last) return { ok: false, reason: "not-found" };
    const c = buildComment(`${input.author}: ${input.body}`);
    if (!c.ok) return { ok: false, reason: "terminator" };
    const id = input.newId();
    const pos = last.mark.end;
    const updates = new Map<string, ReviewEntryState>();
    for (const k of thread.comments) if (k.entry && k.entry.state === "resolved") updates.set(k.entry.id, "open");
    return { ok: true, text: rewrite(parts, a, { from: pos, to: pos, insert: c.text }, updates, (nb) => [commentEntry(input, id, thread.id, nb, pos, pos + c.text.length)]) };
  }

  function setResolved(text: string, threadId: string, resolved: boolean, input?: ReviewResolveInput): ReviewEdit {
    const s = store.split(text);
    if (!s.ok) return s;
    const { parts } = s;
    const a = analyse(parts);
    const thread = findThread(parts, a, threadId, input?.expect);
    if (typeof thread === "string") return { ok: false, reason: thread };

    if (!store.keepsEntries) {
      const first = thread.comments[0]?.mark;
      const last = thread.comments[thread.comments.length - 1]?.mark;
      if (!resolved || !first || !last) return { ok: false, reason: "not-found" };
      const highlight = thread.anchor?.kind === "highlight" && thread.anchor.end === first.start ? thread.anchor : null;
      const edit = { from: highlight ? highlight.start : first.start, to: last.end, insert: highlight ? highlight.text : "" };
      return { ok: true, text: rewrite(parts, a, edit, new Map()) };
    }

    const want: ReviewEntryState = resolved ? "resolved" : "open";
    const ids = new Set(thread.comments.flatMap((c) => (c.entry ? [c.entry.id] : [])));
    const bare = input && resolved ? thread.comments.filter((c) => c.entry === null) : [];
    if (ids.size === 0 && bare.length === 0) return { ok: false, reason: "not-found" };
    const entries = parts.entries.map((e) => (ids.has(e.id) ? { ...e, state: want } : e));
    if (input) {
      const fresh = bare.map((c) => ({ id: input.newId(), mark: c.mark }));
      // The identifier of a foreign thread is its position and ages; the new entries carry a fixed one (the first new entry's).
      const tid = isForeignReviewId(thread.id) ? fresh[0]?.id ?? thread.id : thread.id;
      for (const f of fresh) {
        entries.push({ id: f.id, kind: "comment", author: reviewAuthorOf(null, f.mark.text, input.unknownAuthor), time: input.time, round: input.round, state: "resolved", quote: quoteAt(parts.body, f.mark.start, f.mark.end), thread: tid });
      }
    }
    return { ok: true, text: store.join({ ...parts, entries }) };
  }

  function toReviewCards(model: ReviewModel, text: string, opts: ReviewCardOptions): ReviewCard[] {
    const s = store.split(text);
    if (!s.ok) return [];
    const body = s.parts.body;
    const keyed: Array<{ pos: number; order: number; item: ReviewCard }> = [];

    for (const rm of model.marks) {
      const m = rm.mark;
      if (!isChangeKind(m.kind)) continue;
      const lineStart = m.start === 0 ? 0 : body.lastIndexOf("\n", m.start - 1) + 1;
      const nl = body.indexOf("\n", m.end);
      const line = body.slice(lineStart, nl < 0 ? body.length : nl);
      // Read first (foreign marks as their effect, comments gone), then clip: a clip first would cut a mark in two and put its raw syntax on the card.
      const lead = plainContext(line.slice(0, m.start - lineStart));
      const lag = plainContext(line.slice(m.end - lineStart));
      const ctx = clipContext(`${lead}${lag}`, lead.length, lead.length, opts.radius);
      const author = rm.entry ? rm.entry.author : opts.unknownAuthor;
      const slot = opts.colorByAuthor ? opts.slotOf(author) : undefined;
      const item: ReviewChangeCard = {
        kind: "change",
        id: rm.entryId ?? "",
        author,
        when: rm.entry ? opts.when(rm.entry.time) : "",
        changeKind: m.kind,
        segments: [{ kind: "same", text: ctx.lead }, ...coreSegments({ kind: m.kind, text: m.text, replacement: m.replacement }, slot), { kind: "same", text: ctx.lag }],
      };
      if (slot !== undefined) item.authorSlot = slot;
      keyed.push({ pos: m.start, order: 0, item });
    }

    for (const t of model.threads) {
      const item: ReviewCommentCard = {
        kind: "comment",
        id: t.id,
        anchorText: anchorText(t.anchor),
        thread: t.comments.map((c) => ({
          author: reviewAuthorOf(c.entry, c.mark.text, opts.unknownAuthor),
          when: c.entry ? opts.when(c.entry.time) : "",
          text: bodyOf(c.entry, c.mark.text),
        })),
        resolved: t.resolved,
      };
      keyed.push({ pos: t.anchor?.start ?? t.comments[0]?.mark.start ?? 0, order: 1, item });
    }
    keyed.sort((x, y) => x.pos - y.pos || x.order - y.order);
    const items = keyed.map((k) => k.item);

    for (const e of model.orphans) {
      if (e.kind === "comment") {
        const raw = parseCritic(e.quote.exact, { skipFrontmatter: false }).marks[0];
        const t = raw?.kind === "comment" ? raw.text : e.quote.exact;
        items.push({ kind: "comment", id: e.thread ?? e.id, anchorText: null, thread: [{ author: e.author, when: opts.when(e.time), text: bodyOf(e, t) }], resolved: e.state === "resolved" });
        continue;
      }
      const mark = parseCritic(e.quote.exact, { skipFrontmatter: false }).marks[0];
      const slot = opts.colorByAuthor ? opts.slotOf(e.author) : undefined;
      const segments: ReviewCardSegment[] = mark && isChangeKind(mark.kind)
        ? coreSegments({ kind: mark.kind, text: mark.text, replacement: mark.replacement }, slot)
        : [{ kind: "same", text: e.quote.exact }];
      const item: ReviewChangeCard = { kind: "change", id: e.id, author: e.author, when: opts.when(e.time), changeKind: e.kind, segments, stale: true };
      if (slot !== undefined) item.authorSlot = slot;
      items.push(item);
    }
    return items;
  }

  function places(model: ReviewModel, text: string): Map<string, ReviewPlace> {
    const out = new Map<string, ReviewPlace>();
    const s = store.split(text);
    const body = s.ok ? s.parts.body : "";
    for (const rm of model.marks) {
      if (rm.entryId) out.set(rm.entryId, { raw: body.slice(rm.mark.start, rm.mark.end), start: rm.mark.start, end: rm.mark.end, entry: rm.entry !== null });
    }
    for (const t of model.threads) {
      const sp = threadSpan(t);
      out.set(t.id, { raw: body.slice(sp.start, sp.end), start: sp.start, end: sp.end, entry: !isForeignReviewId(t.id) });
    }
    return out;
  }

  function feedbackFromNote(text: string, opts: { unknownAuthor?: string } = {}): NoteFeedbackResult {
    const s = store.split(text);
    if (!s.ok) return s;
    const { parts } = s;
    const a = analyse(parts);
    const unknown = opts.unknownAuthor ?? "?";
    const items = buildThreads(a).filter((t) => !t.resolved).map((t): NoteFeedbackItem => {
      const m = t.anchor;
      const change = m && isChangeKind(m.kind)
        ? { kind: m.kind, before: m.kind === "insertion" ? "" : m.text, after: m.kind === "insertion" ? m.text : m.kind === "deletion" ? "" : (m.replacement ?? "") }
        : null;
      return {
        change,
        quote: m?.kind === "highlight" ? m.text : null,
        comments: t.comments.map((c) => ({ author: reviewAuthorOf(c.entry, c.mark.text, unknown), text: bodyOf(c.entry, c.mark.text) })),
      };
    });
    for (const e of a.orphans) {
      if (e.kind !== "comment" || e.state !== "open") continue;
      const raw = parseCritic(e.quote.exact, { skipFrontmatter: false }).marks[0];
      items.push({ change: null, quote: null, comments: [{ author: e.author, text: bodyOf(e, raw?.kind === "comment" ? raw.text : e.quote.exact) }] });
    }
    const view = (decision: "accept" | "reject"): string => parts.head + stripBodyComments(resolveMarks(parts.body, a.marks, decision)) + parts.tail;
    return { ok: true, items, base: view("reject"), proposal: view("accept") };
  }

  return { store, readReview, decide, decideAll: store.keepsEntries ? decideAll : decideAllPlain, addComment, reply, setResolved, toReviewCards, places, feedbackFromNote };
}
