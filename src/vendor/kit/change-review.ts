// vendored from code-kit@0.131.1, src/ts/pure/change-review.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Review a proposed text before it is written: split the difference into sections, let each section (or each word change in it) be
 *  accepted, rejected or commented, build the resulting text and the feedback for the next round.
 *
 *  Origin: born here for the change review of obsidian-kit (`change-review`, wave 42, design "Runde A", K-B). Built on `diff.ts`
 *  (`diffLines`, `groupHunks`) and `word-diff.ts` (`diffWords`, `applyWordChanges`), which until then had no
 *  consumer for a part acceptance. The default "everything accepted" and the rule that only rejected or commented changes go back to
 *  the model are taken from svg-studio (`src/core/session.ts` `feedbackOf`), not its code.
 *
 *  What is fixed here, and why:
 *
 *  1. **A section is a block of changed lines** (a hunk of `diff.ts`). A Markdown paragraph is one line, so a section with two or
 *     more word changes can be split and decided word by word (`splitSection`), up to `maxWords` changes; a rewrite with hundreds of
 *     word changes stays one section.
 *  2. **Decisions are never lost.** Splitting a section copies its verdict to the words unless words were decided since the section
 *     was last decided; merging brings the section verdict back and keeps the word decisions and every comment.
 *  3. **All accepted is the proposal verbatim, all rejected the old text verbatim** (line ends, BOM, everything). A mixed result keeps
 *     the BOM of the old text and the line end of every old line it keeps, also in a text that mixes `\r\n` and `\n`; a new line takes
 *     the one of the line it replaces, an inserted one that of the line before it. The comparison itself ignores `\r\n` against `\n`
 *     and a leading BOM.
 *  4. **Cost caps.** Equal leading and trailing lines are trimmed first; if the changed middle would need more than `maxLineCells`
 *     cells of the line comparison, it becomes one section and `exact` is false. The word comparisons of all sections share
 *     `maxWordCells`: a section that no longer fits is shown as one change and cannot be split (a rewrite of dozens of long
 *     paragraphs would otherwise take about a second).
 *
 *  Pure: no I/O, no clock. */

import { clipContext } from "./clip-context";
import type { ProposalScope } from "./critic-proposal";
import { diffLines, groupHunks, type DiffLine } from "./diff";
import { capText } from "./text-clip";
import { detectEol } from "./text-window";
import { applyWordChanges, diffWords, tokenizeWords, wordDiffSegments, type DiffSegment, type WordChange, type WordToken } from "./word-diff";

export type ChangeKind = "insertion" | "deletion" | "substitution";
export type ChangeVerdict = "accepted" | "rejected";

/** A section, or one word change in a split section. */
export interface ChangeRef { section: number; word?: number }

export interface ChangeSection {
  kind: ChangeKind;
  /** The removed lines, joined with `\n` (`""` for an insertion). */
  before: string;
  /** The added lines, joined with `\n` (`""` for a deletion). */
  after: string;
  removed: number;
  added: number;
  /** 1-based line of the old text in which the section starts. */
  line: number;
  /** The unchanged line before and after the section, `""` if there is none (or it is empty). */
  contextBefore: string;
  contextAfter: string;
  /** Word changes inside `before` → `after`; empty unless the section is a substitution. */
  words: WordChange[];
  /** May be decided word by word. */
  splittable: boolean;
}

export interface ChangeSet {
  /** The old and the proposed text exactly as given. */
  before: string;
  after: string;
  /** The line diff behind the sections (on `\n`, without BOM). */
  diff: DiffLine[];
  sections: ChangeSection[];
  /** `false`: too large for a line comparison, the changed middle is one section. */
  exact: boolean;
}

export interface CompareTextsOptions {
  /** Above `changed old lines × changed new lines` the middle is one section. Default 4 000 000. */
  maxLineCells?: number;
  /** A section with more word changes than this cannot be split. Default 40. */
  maxWords?: number;
  /** The word comparisons of all sections together may need this many cells (tokens × tokens after the shared start and end);
   *  a section beyond that is one change and cannot be split. Default 16 000 000. */
  maxWordCells?: number;
}

export interface WordDecision { verdict: ChangeVerdict; comment: string }
export interface SectionDecision {
  verdict: ChangeVerdict;
  comment: string;
  split: boolean;
  /** One per word change of a splittable section, else empty. */
  words: WordDecision[];
  /** A word was decided since the section was last decided as a whole: splitting keeps the words as they are. */
  touched: boolean;
}
export interface ChangeDecisions { sections: SectionDecision[] }

export interface ChangeUnitComment {
  /** `unit`: written on this card. `section`: written on the whole section, shown on its first word card. `word`: written on a word change, shown on the merged section card. */
  scope: "unit" | "section" | "word";
  text: string;
}

/** What a list of cards shows: one unit per section, or one per word change of a split section. */
export interface ChangeUnit {
  /** `s<section>` or `s<section>.w<word>`. */
  id: string;
  ref: ChangeRef;
  kind: ChangeKind;
  line: number;
  verdict: ChangeVerdict;
  /** The comment a new comment on this unit replaces. */
  comment: string;
  /** Every comment shown on this unit. */
  comments: ChangeUnitComment[];
  /** Context and change, in reading order. An added or removed empty line shows as `↵`. */
  segments: DiffSegment[];
  splittable: boolean;
  split: boolean;
}

export interface ChangeFeedback {
  /** `partial`: a comment on a split section whose words were decided differently. */
  verdict: ChangeVerdict | "partial";
  /** The old text of the unit (`""` for an insertion). */
  before: string;
  /** The proposed text of the unit (`""` for a deletion). */
  after: string;
  comment?: string;
}

const DEFAULT_MAX_LINE_CELLS = 4_000_000;
const DEFAULT_MAX_WORDS = 40;
const DEFAULT_MAX_WORD_CELLS = 16_000_000;
// The cap of `diffWords` for one comparison; above it nothing is computed, so nothing is charged to the budget.
const WORD_CELLS_ONE = 4_000_000;
const DEFAULT_CONTEXT = 40;
const DEFAULT_QUOTE = 200;
const BOM = "\uFEFF";
// A line both sides share, put in front of the changed middle: `diffLines` reads an empty string as no line at all, an empty line alone would vanish.
const PAD = "\u0000\n";

const plain = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n/g, "\n");
const toLines = (text: string): string[] => (text === "" ? [] : text.split("\n"));
const del = (text: string): DiffLine => ({ kind: "del", text });
const add = (text: string): DiffLine => ({ kind: "add", text });
const ctx = (text: string): DiffLine => ({ kind: "ctx", text });

function lineDiff(a: string[], b: string[], maxCells: number): { diff: DiffLine[]; exact: boolean } {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const midA = a.slice(pre, a.length - suf);
  const midB = b.slice(pre, b.length - suf);
  let mid: DiffLine[];
  let exact = true;
  if (midA.length === 0 || midB.length === 0) mid = [...midA.map(del), ...midB.map(add)];
  else if (midA.length * midB.length <= maxCells) mid = diffLines(PAD + midA.join("\n"), PAD + midB.join("\n")).slice(1);
  else {
    mid = [...midA.map(del), ...midB.map(add)];
    exact = false;
  }
  return { diff: [...a.slice(0, pre).map(ctx), ...mid, ...a.slice(a.length - suf).map(ctx)], exact };
}

/** The cells `diffWords` fills for these two texts: it compares what is left after the shared leading and trailing tokens. */
function wordCells(oldText: string, newText: string): number {
  const a: WordToken[] = tokenizeWords(oldText);
  const b: WordToken[] = tokenizeWords(newText);
  const min = Math.min(a.length, b.length);
  let pre = 0;
  while (pre < min && a[pre]?.text === b[pre]?.text) pre++;
  let suf = 0;
  while (suf < min - pre && a[a.length - 1 - suf]?.text === b[b.length - 1 - suf]?.text) suf++;
  const n = a.length - pre - suf;
  const m = b.length - pre - suf;
  return n === 0 || m === 0 ? 0 : (n + 1) * (m + 1);
}

export function compareTexts(before: string, after: string, opts: CompareTextsOptions = {}): ChangeSet {
  const maxWords = opts.maxWords ?? DEFAULT_MAX_WORDS;
  let budget = opts.maxWordCells ?? DEFAULT_MAX_WORD_CELLS;
  const compareWords = (oldText: string, newText: string): ReturnType<typeof diffWords> => {
    const cells = wordCells(oldText, newText);
    if (cells > WORD_CELLS_ONE) return diffWords(oldText, newText);
    if (cells > budget) return diffWords(oldText, newText, { maxCells: 0 });
    budget -= cells;
    return diffWords(oldText, newText);
  };
  const { diff, exact } = lineDiff(toLines(plain(before)), toLines(plain(after)), opts.maxLineCells ?? DEFAULT_MAX_LINE_CELLS);
  let oldLine = 0;
  let seen = 0;
  const sections = groupHunks(diff).map((hunk): ChangeSection => {
    for (; seen < hunk.startIndex; seen++) if (diff[seen]?.kind !== "add") oldLine++;
    const removed = hunk.lines.filter((l) => l.kind === "del").map((l) => l.text);
    const added = hunk.lines.filter((l) => l.kind === "add").map((l) => l.text);
    const kind: ChangeKind = removed.length === 0 ? "insertion" : added.length === 0 ? "deletion" : "substitution";
    const oldText = removed.join("\n");
    const newText = added.join("\n");
    const words = kind === "substitution" ? compareWords(oldText, newText) : { changes: [], exact: true };
    const prev = diff[hunk.startIndex - 1];
    const next = diff[hunk.startIndex + hunk.lines.length];
    return {
      kind,
      before: oldText,
      after: newText,
      removed: removed.length,
      added: added.length,
      line: oldLine + 1,
      contextBefore: prev?.kind === "ctx" ? prev.text : "",
      contextAfter: next?.kind === "ctx" ? next.text : "",
      words: words.changes,
      splittable: words.exact && words.changes.length >= 2 && words.changes.length <= maxWords,
    };
  });
  return { before, after, diff, sections, exact };
}

export function initialDecisions(set: ChangeSet): ChangeDecisions {
  return {
    sections: set.sections.map((s) => ({
      verdict: "accepted", comment: "", split: false, touched: false,
      words: s.splittable ? s.words.map((): WordDecision => ({ verdict: "accepted", comment: "" })) : [],
    })),
  };
}

function withSection(d: ChangeDecisions, index: number, change: (s: SectionDecision) => SectionDecision): ChangeDecisions {
  const s = d.sections[index];
  if (s === undefined) return d;
  const next = change(s);
  return next === s ? d : { sections: d.sections.map((x, i) => (i === index ? next : x)) };
}

function withWord(s: SectionDecision, index: number, change: (w: WordDecision) => WordDecision): SectionDecision {
  if (s.words[index] === undefined) return s;
  return { ...s, words: s.words.map((w, i) => (i === index ? change(w) : w)) };
}

export function decideUnit(d: ChangeDecisions, ref: ChangeRef, verdict: ChangeVerdict): ChangeDecisions {
  return withSection(d, ref.section, (s) => {
    if (ref.word === undefined) return { ...s, verdict, touched: false };
    const next = withWord(s, ref.word, (w) => ({ ...w, verdict }));
    return next === s ? s : { ...next, touched: true };
  });
}

/** Sets the comment of a unit; blank text removes it. */
export function commentUnit(d: ChangeDecisions, ref: ChangeRef, text: string): ChangeDecisions {
  const comment = text.trim();
  return withSection(d, ref.section, (s) => (ref.word === undefined ? { ...s, comment } : withWord(s, ref.word, (w) => ({ ...w, comment }))));
}

export function splitSection(d: ChangeDecisions, section: number, on: boolean): ChangeDecisions {
  return withSection(d, section, (s) => {
    if (s.words.length === 0 || s.split === on) return s;
    if (!on || s.touched) return { ...s, split: on };
    return { ...s, split: true, words: s.words.map((w) => ({ ...w, verdict: s.verdict })) };
  });
}

export function decideAll(d: ChangeDecisions, verdict: ChangeVerdict): ChangeDecisions {
  return { sections: d.sections.map((s) => ({ ...s, verdict, touched: false, words: s.words.map((w) => ({ ...w, verdict })) })) };
}

/** Anything rejected or commented? (Splitting alone is not a decision.) */
export function hasDecisions(d: ChangeDecisions): boolean {
  return d.sections.some((s) => s.verdict === "rejected" || s.comment !== ""
    || s.words.some((w) => w.comment !== "" || ((s.split || s.touched) && w.verdict === "rejected")));
}

function requireFit(set: ChangeSet, d: ChangeDecisions): void {
  const fits = d.sections.length === set.sections.length
    && set.sections.every((s, i) => d.sections[i]?.words.length === (s.splittable ? s.words.length : 0));
  if (!fits) throw new Error("change-review: the decisions do not belong to this comparison");
}

/** How a section ends up: taken whole, left whole, or taken word by word. */
function sectionVerdict(d: SectionDecision): ChangeVerdict | "partial" {
  if (!d.split) return d.verdict;
  if (d.words.every((w) => w.verdict === "accepted")) return "accepted";
  return d.words.every((w) => w.verdict === "rejected") ? "rejected" : "partial";
}

/** The text that results from the decisions. Throws if they belong to another comparison. `keepLineEnds`: "all accepted" is put
 *  together like a mixed result (every old line keeps its own line end) instead of returning `after` verbatim. */
export function changeResult(set: ChangeSet, decisions: ChangeDecisions, opts: { keepLineEnds?: boolean } = {}): string {
  requireFit(set, decisions);
  const verdicts = decisions.sections.map(sectionVerdict);
  if (opts.keepLineEnds !== true && verdicts.every((v) => v === "accepted")) return set.after;
  if (verdicts.every((v) => v === "rejected")) return set.before;
  return mixedResult(set, decisions, verdicts);
}

/** Old and new lines put together, each with its own line end. */
function mixedResult(set: ChangeSet, decisions: ChangeDecisions, verdicts: readonly (ChangeVerdict | "partial")[]): string {
  const bom = set.before.startsWith(BOM);
  const raw = (bom ? set.before.slice(1) : set.before).split("\n");
  const usual = detectEol(set.before);
  // The line end of old line `i`; the last line has none and takes the usual one if something follows it in the result.
  const eolOf = (i: number): string => (i >= raw.length - 1 ? usual : raw[i]?.endsWith("\r") === true ? "\r\n" : "\n");
  const out: { text: string; eol: string }[] = [];
  let old = 0;
  const keep = (line: DiffLine): void => { out.push({ text: line.text, eol: eolOf(old) }); old++; };
  let from = 0;
  groupHunks(set.diff).forEach((hunk, k) => {
    set.diff.slice(from, hunk.startIndex).forEach(keep);
    from = hunk.startIndex + hunk.lines.length;
    const d = decisions.sections[k];
    const section = set.sections[k];
    const verdict = verdicts[k];
    if (d === undefined || section === undefined) return;
    const removed = hunk.lines.filter((l) => l.kind === "del");
    if (verdict === "rejected") { removed.forEach(keep); return; }
    // A section decided word by word: its new side is the word result.
    const added = verdict === "partial"
      ? applyWordChanges(section.before, section.after, section.words, d.words.map((w) => w.verdict === "accepted")).split("\n")
      : hunk.lines.filter((l) => l.kind === "add").map((l) => l.text);
    const near = Math.max(old - 1, 0);
    added.forEach((text, i) => { out.push({ text, eol: eolOf(removed.length === 0 ? near : old + Math.min(i, removed.length - 1)) }); });
    old += removed.length;
  });
  set.diff.slice(from).forEach(keep);
  return (bom ? BOM : "") + out.map((l, i) => (i === out.length - 1 ? l.text : l.text + l.eol)).join("");
}

const tail = (text: string, radius: number): string => (text.length > radius ? `…${text.slice(text.length - radius)}` : text);

/** An added or removed run of line breaks alone would be invisible. */
function visible(segments: readonly DiffSegment[]): DiffSegment[] {
  return segments.map((s) => {
    if (s.kind === "same" || s.text.replace(/\n/g, "") !== "") return s;
    return { kind: s.kind, text: s.text === "" ? "↵" : s.text.replace(/\n/g, "↵\n") };
  });
}

function sectionSegments(s: ChangeSection, radius: number): DiffSegment[] {
  const body: DiffSegment[] = s.kind === "insertion" ? [{ kind: "ins", text: s.after }]
    : s.kind === "deletion" ? [{ kind: "del", text: s.before }]
      : wordDiffSegments(s.before, s.after, s.words);
  const out: DiffSegment[] = [];
  if (s.contextBefore !== "") out.push({ kind: "same", text: `${tail(s.contextBefore, radius)}\n` });
  out.push(...visible(body));
  if (s.contextAfter !== "") out.push({ kind: "same", text: `\n${capText(s.contextAfter, radius)}` });
  return out;
}

function wordSegments(s: ChangeSection, c: WordChange, radius: number): DiffSegment[] {
  const { lead, lag } = clipContext(s.before, c.oldStart, c.oldEnd, radius);
  const parts: DiffSegment[] = [
    { kind: "same", text: lead },
    { kind: "del", text: s.before.slice(c.oldStart, c.oldEnd) },
    { kind: "ins", text: s.after.slice(c.newStart, c.newEnd) },
    { kind: "same", text: lag },
  ];
  return parts.filter((p) => p.text !== "");
}

const wordKind = (c: WordChange): ChangeKind => (c.oldStart === c.oldEnd ? "insertion" : c.newStart === c.newEnd ? "deletion" : "substitution");

function commentsOf(entries: readonly (readonly [ChangeUnitComment["scope"], string])[]): ChangeUnitComment[] {
  return entries.filter(([, text]) => text !== "").map(([scope, text]) => ({ scope, text }));
}

/** The cards of a review in reading order. `context`: characters of unchanged text shown on each side (default 40). */
export function changeUnits(set: ChangeSet, decisions: ChangeDecisions, opts: { context?: number } = {}): ChangeUnit[] {
  requireFit(set, decisions);
  const radius = opts.context ?? DEFAULT_CONTEXT;
  return set.sections.flatMap((section, i): ChangeUnit[] => {
    const d = decisions.sections[i];
    if (d === undefined) return [];
    if (!d.split) {
      return [{
        id: `s${String(i)}`, ref: { section: i }, kind: section.kind, line: section.line, verdict: d.verdict, comment: d.comment,
        comments: commentsOf([["unit", d.comment], ...d.words.map((w) => ["word", w.comment] as const)]),
        segments: sectionSegments(section, radius), splittable: section.splittable, split: false,
      }];
    }
    return section.words.map((c, k): ChangeUnit => {
      const w = d.words[k] ?? { verdict: d.verdict, comment: "" };
      return {
        id: `s${String(i)}.w${String(k)}`, ref: { section: i, word: k }, kind: wordKind(c), line: section.line, verdict: w.verdict, comment: w.comment,
        comments: commentsOf([["section", k === 0 ? d.comment : ""], ["unit", w.comment]]),
        segments: wordSegments(section, c, radius), splittable: true, split: true,
      };
    });
  });
}

function entry(verdict: ChangeFeedback["verdict"], before: string, after: string, comment: string): ChangeFeedback[] {
  if (verdict !== "rejected" && comment === "") return [];
  return [{ verdict, before, after, ...(comment === "" ? {} : { comment }) }];
}

/** What goes back for the next round: every rejected change and every comment, in reading order. Plain acceptance is not reported. */
export function changeFeedback(set: ChangeSet, decisions: ChangeDecisions): ChangeFeedback[] {
  requireFit(set, decisions);
  return set.sections.flatMap((section, i): ChangeFeedback[] => {
    const d = decisions.sections[i];
    if (d === undefined) return [];
    // A split section speaks through its words; the section itself only if it carries a comment.
    const out = d.split && d.comment === "" ? [] : entry(sectionVerdict(d), section.before, section.after, d.comment);
    section.words.forEach((c, k) => {
      const w = d.words[k];
      if (w === undefined || (!d.split && w.comment === "")) return;
      out.push(...entry(d.split ? w.verdict : d.verdict, section.before.slice(c.oldStart, c.oldEnd), section.after.slice(c.newStart, c.newEnd), w.comment));
    });
    return out;
  });
}

/** A proposed text about to overwrite `before` (the shape a writing step hands to a review before it writes). */
export interface ChangeReviewRequest {
  before: string;
  after: string;
  /** What is overwritten, for the person (a file name, a block label). */
  label: string;
  /** Vault or file path of what is overwritten. */
  path: string;
  /** What `before` is, for a review that writes marks into the note (`critic-proposal`): the whole file, a code block body, or a span of a note. */
  scope?: ProposalScope;
  /** The caller saves a version of the old text before it writes. A review that puts marks into the note only writes when this is `true`. */
  savesBefore?: boolean;
  /** Why a result text must not be written, `null` if it may. */
  check(text: string): string | null;
}

/** `apply`: write `text`; `message` replaces the success message of the writing step (for instance "written as marks, decide in the note"). `revise`: write nothing, the feedback
 *  steers the next round. `cancel`: write nothing. The feedback is never dropped. */
export type ChangeReviewVerdict =
  | { action: "apply"; text: string; feedback: ChangeFeedback[]; message?: string }
  | { action: "revise" | "cancel"; feedback: ChangeFeedback[] };

export type ChangeReviewHook = (request: ChangeReviewRequest) => Promise<ChangeReviewVerdict>;

export interface ChangeFeedbackLabels {
  heading: string;
  accepted: string;
  rejected: string;
  partial: string;
  insertion: (text: string) => string;
  deletion: (text: string) => string;
  substitution: (before: string, after: string) => string;
  /** Word before a comment. */
  comment: string;
}

const oneLine = (text: string): string => text.replace(/\r?\n/g, " / ");

/** The feedback as a text block for the next instruction, one line per entry; `""` without entries. Quotes are cut to `quote` characters (default 200), comments never. */
export function formatChangeFeedback(feedback: readonly ChangeFeedback[], labels: ChangeFeedbackLabels, opts: { quote?: number } = {}): string {
  if (feedback.length === 0) return "";
  const quote = (text: string): string => capText(oneLine(text), opts.quote ?? DEFAULT_QUOTE);
  const lines = feedback.map((f) => {
    const change = f.before === "" ? labels.insertion(quote(f.after)) : f.after === "" ? labels.deletion(quote(f.before)) : labels.substitution(quote(f.before), quote(f.after));
    return `- ${labels[f.verdict]}: ${change}${f.comment === undefined ? "" : ` (${labels.comment}: ${oneLine(f.comment)})`}`;
  });
  return `${labels.heading}\n${lines.join("\n")}`;
}
