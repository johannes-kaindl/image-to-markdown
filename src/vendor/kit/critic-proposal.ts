// vendored from code-kit@0.123.0, src/ts/pure/critic-proposal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Write a proposed text into a note as CriticMarkup instead of overwriting it, so each change is decided in the note.
 *
 *  Origin: born here for the change review of obsidian-kit ("In der Notiz prüfen", wave 42, design "Runde A", K-C, decision F4). The comparison and the round trip are
 *  `critic-compare` (`markChanges`, `markSpan`, `verifyMarked`); this module adds what a **model's** proposal needs before it may stand in a note that nobody has reviewed yet.
 *
 *  What is fixed here, and why:
 *
 *  1. **Only places that can carry marks.** The body of a Markdown file or a span of one. A code block body, a file that is not Markdown, a change of the frontmatter and every
 *     reason of `markChanges` (`code-block`, `table-structure`, `inside-existing-mark`, `terminator`, `roundtrip`, `cuts-unit`) refuse; the caller then reviews before writing.
 *     A note whose body already holds an open change mark, anywhere, refuses too (`open-marks`): "reject all" in the note decides every change mark, so it would take the older
 *     ones with it (review K-C, finding 1). Comments and highlights stay allowed. A comparison too large to be word exact refuses (`too-large`) instead of marking one huge
 *     replacement, and so does a file with mixed line ends (`mixed-eol`), which rejecting could not restore byte for byte.
 *  2. **Nothing that loads or runs before it is decided.** Marked text is rendered by Obsidian as soon as it is saved: a new remote image would send its address out before the
 *     person has seen it. A change whose new text holds a backtick (inline code can be a query that runs), an HTML tag, a templater tag or an image that is not a wikilink embed,
 *     or whose paragraph holds something `neutralizeRemoteResources` would switch off, or which writes a reference definition, or after which an HTML tag opening stands in
 *     the text that did not stand there before (also one put together across two marks), is refused (`active-content`). This is a refusal,
 *     not a rewrite: accepting every mark must give exactly the proposal. It is a net for what loads on its own; clickable links stay.
 *  3. **Nothing the person cannot see.** Obsidian hides `%% … %%` in Reading view, so a change that brings a `%%`, takes one away or stands inside such a
 *     comment is refused (`hidden-text`, Welle 46).
 *  4. **Line ends and BOM of the note.** The proposal is compared in the note's line ends; accepting every added mark gives the proposal in them, rejecting gives the note.
 *
 *  Pure: no I/O, no clock. */

import { markChanges, markSpan, type MarkSpanRefusal } from "./critic-compare";
import { codeSpans, parseCritic, resolveMarks, type CriticMark } from "./critic-markup";
import { criticReview, frontmatterEnd } from "./critic-review";
import { neutralizeRemoteResources } from "./safe-markdown";
import { detectEol } from "./text-window";

/** What a proposal replaces: the whole file, the body of a code block, or the span `[from, to)` of a note (`note` without BOM, with `\n` line ends). */
export type ProposalScope = { kind: "file" } | { kind: "block" } | { kind: "selection"; note: string; from: number; to: number };

export type ProposalRefusal =
  MarkSpanRefusal | "not-markdown" | "frontmatter" | "active-content" | "hidden-text" | "stale" | "unknown-scope" | "nothing-changed" | "open-marks" | "too-large" | "mixed-eol";

export interface ProposalInput {
  /** The text that would be overwritten: the whole file, or the selected span. */
  before: string;
  /** The proposal for it. */
  after: string;
  path: string;
  scope?: ProposalScope | undefined;
}

export type ProposalResult =
  /** `text` replaces `before` (the whole file, or the span); `added` counts the marks written. */
  | { ok: true; text: string; added: number }
  | { ok: false; reason: ProposalRefusal };

const BOM = "\uFEFF";
const lf = (text: string): string => text.replace(/\r\n/g, "\n");
const unbom = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text);

const REFERENCE_DEF = /^[ \t]{0,3}(?:>[ \t]?)*\[[^\]\n]+\]:/;

/** The lines `[from, to]` stands on, as a half-open range. */
function lineRange(text: string, from: number, to: number): [number, number] {
  const start = from === 0 ? 0 : text.lastIndexOf("\n", from - 1) + 1;
  const nl = text.indexOf("\n", to);
  return [start, nl < 0 ? text.length : nl];
}

/** The same, widened to the paragraph: up and down to the next blank line. */
function paragraphRange(text: string, from: number, to: number): [number, number] {
  let [start, end] = lineRange(text, from, to);
  while (start > 0) {
    const prev = start === 1 ? 0 : text.lastIndexOf("\n", start - 2) + 1;
    if (text.slice(prev, start - 1).trim() === "") break;
    start = prev;
  }
  while (end < text.length) {
    const nl = text.indexOf("\n", end + 1);
    const next = nl < 0 ? text.length : nl;
    if (text.slice(end + 1, next).trim() === "") break;
    end = next;
  }
  return [start, end];
}

const newTextOf = (m: CriticMark): string => (m.kind === "insertion" ? m.text : m.kind === "substitution" ? (m.replacement ?? "") : "");

const loads = (text: string): boolean => neutralizeRemoteResources(text) !== text;

const TAG_OPEN = /<[A-Za-z!/?%][^<>\n]*/g;

/** Whether `after` holds an HTML tag opening (with what follows it up to the next angle bracket) more often than `before`. Linear. */
function bringsTag(before: string, after: string): boolean {
  const seen = new Map<string, number>();
  for (const m of before.matchAll(TAG_OPEN)) seen.set(m[0], (seen.get(m[0]) ?? 0) + 1);
  for (const m of after.matchAll(TAG_OPEN)) {
    const left = seen.get(m[0]) ?? 0;
    if (left === 0) return true;
    seen.set(m[0], left - 1);
  }
  return false;
}

const holdsOpenChange = (body: string): boolean => parseCritic(body, { skipFrontmatter: false }).marks.some((m) => m.kind === "insertion" || m.kind === "deletion" || m.kind === "substitution");

/** Whether the added marks of `marked` (a body with `\n` line ends) bring something that loads or runs on its own (rule 2). Exported so a test, and a caller with its own marks, can ask. */
export function marksBringActiveContent(marked: string, added: readonly CriticMark[]): boolean {
  const accepted = resolveMarks(marked, added, "accept");
  if (bringsTag(resolveMarks(marked, added, "reject"), accepted)) return true;
  // Many marks in one long paragraph: each paragraph is judged once.
  const judge = (text: string): ((from: number, to: number) => boolean) => {
    let done: [number, number] | null = null;
    return (from, to) => {
      if (done !== null && from >= done[0] && to <= done[1]) return false;
      done = paragraphRange(text, from, to);
      return loads(text.slice(done[0], done[1]));
    };
  };
  const inAccepted = judge(accepted);
  const inMarked = judge(marked);
  let shift = 0;
  for (const m of [...added].sort((a, b) => a.start - b.start)) {
    const fresh = newTextOf(m);
    if (fresh.includes("`") || /<[A-Za-z!/?%]/.test(fresh) || /!\[(?!\[)/.test(fresh)) return true;
    // Where the result of this mark stands in the accepted text.
    const at = m.start - shift;
    const end = at + fresh.length;
    shift += m.end - m.start - fresh.length;
    const [a, b] = lineRange(accepted, at, end);
    if (accepted.slice(a, b).split("\n").some((line) => REFERENCE_DEF.test(line))) return true;
    if (inAccepted(at, end) || inMarked(m.start, m.end)) return true;
  }
  return false;
}

/** Where the comment signs (`%%`) of `text` stand that Obsidian reads, which are those outside code. */
function commentSignsAt(text: string): number[] {
  const { fenced, inline } = codeSpans(text);
  const code = [...fenced, ...inline].sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  let k = 0;
  for (let i = text.indexOf("%%"); i >= 0; i = text.indexOf("%%", i + 2)) {
    while ((code[k]?.[1] ?? Infinity) <= i) k++;
    if (i < (code[k]?.[0] ?? Infinity)) out.push(i);
  }
  return out;
}

/** Whether the added marks bring or change text that Obsidian hides (rule 3): new text that holds `%%` (inside code too), another number of comment
 *  signs after accepting than after rejecting (a deleted closer hides what follows; a `%` put next to a `%` of the note opens one), or a change that
 *  stands inside a comment, or behind an opener without a closer. Linear. */
export function marksBringHiddenText(marked: string, added: readonly CriticMark[]): boolean {
  if (added.some((m) => newTextOf(m).includes("%%"))) return true;
  const signs = commentSignsAt(resolveMarks(marked, added, "accept"));
  if (signs.length !== commentSignsAt(resolveMarks(marked, added, "reject")).length) return true;
  let shift = 0;
  let before = 0; // comment signs in front of the mark: an odd number means it stands inside a comment
  for (const m of [...added].sort((a, b) => a.start - b.start)) {
    const at = m.start - shift;
    shift += m.end - m.start - newTextOf(m).length;
    while ((signs[before] ?? Infinity) < at) before++;
    if (before % 2 === 1) return true;
  }
  return false;
}

function markFile(input: ProposalInput): ProposalResult {
  const bom = input.before.startsWith(BOM);
  const crlf = detectEol(input.before) === "\r\n";
  const before = lf(unbom(input.before));
  const after = lf(unbom(input.after));
  if (crlf && /(^|[^\r])\n/.test(input.before)) return { ok: false, reason: "mixed-eol" };
  const head = frontmatterEnd(before);
  if (frontmatterEnd(after) !== head || after.slice(0, head) !== before.slice(0, head)) return { ok: false, reason: "frontmatter" };
  if (holdsOpenChange(before.slice(head))) return { ok: false, reason: "open-marks" };
  const r = markChanges(before.slice(head), after.slice(head));
  if (!r.ok) return { ok: false, reason: r.reason };
  if (!r.exact) return { ok: false, reason: "too-large" };
  if (r.added.length === 0) return { ok: false, reason: "nothing-changed" };
  if (marksBringActiveContent(r.text, r.added)) return { ok: false, reason: "active-content" };
  if (marksBringHiddenText(r.text, r.added)) return { ok: false, reason: "hidden-text" };
  const text = before.slice(0, head) + r.text;
  return { ok: true, text: (bom ? BOM : "") + (crlf ? text.replace(/\n/g, "\r\n") : text), added: r.added.length };
}

function markSelection(input: ProposalInput, scope: { note: string; from: number; to: number }): ProposalResult {
  const { note, from, to } = scope;
  const before = lf(input.before);
  if (note.includes("\r") || from < 0 || to < from || to > note.length || note.slice(from, to) !== before) return { ok: false, reason: "stale" };
  const head = frontmatterEnd(note);
  if (from < head) return { ok: false, reason: "frontmatter" };
  const body = note.slice(head);
  if (holdsOpenChange(body)) return { ok: false, reason: "open-marks" };
  const r = markSpan(body, from - head, to - head, lf(input.after));
  if (!r.ok) return { ok: false, reason: r.reason };
  if (!r.exact) return { ok: false, reason: "too-large" };
  if (r.added.length === 0) return { ok: false, reason: "nothing-changed" };
  if (marksBringActiveContent(r.text, r.added)) return { ok: false, reason: "active-content" };
  if (marksBringHiddenText(r.text, r.added)) return { ok: false, reason: "hidden-text" };
  const region = r.text.slice(from - head, r.text.length - (body.length - (to - head)));
  return { ok: true, text: region, added: r.added.length };
}

/** The proposal as marks, or why it cannot be reviewed in the note. Never writes. */
export function markProposal(input: ProposalInput): ProposalResult {
  if (!/\.md$/i.test(input.path)) return { ok: false, reason: "not-markdown" };
  const scope = input.scope;
  if (scope === undefined) return { ok: false, reason: "unknown-scope" };
  if (scope.kind === "block") return { ok: false, reason: "code-block" };
  return scope.kind === "file" ? markFile(input) : markSelection(input, scope);
}

/** A second round: `note` still holds marks and comments, `revised` is the model's new text for the whole note (made from `feedbackFromNote` of {@link plainReviewStore}). The new marks are
 *  against the note with every open change rejected (what the person has agreed to so far); the result replaces the whole note, so open marks and the comments they answered leave
 *  the text, and the caller's snapshot keeps them. For a note with a metadata block use its own round. */
export function markRevision(input: { note: string; revised: string; path: string }): ProposalResult {
  const feedback = criticReview().feedbackFromNote(input.note);
  if (!feedback.ok) return { ok: false, reason: "stale" };
  return markProposal({ before: feedback.base, after: input.revised, path: input.path, scope: { kind: "file" } });
}
