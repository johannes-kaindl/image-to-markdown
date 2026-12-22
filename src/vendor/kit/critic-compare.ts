// vendored from code-kit@0.131.1, src/ts/pure/critic-compare.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Compare a text against its base and write the differences into the base as CriticMarkup — `markChanges(base, current)`.
 *
 *  Origin: born here for Diachronic (a Markdown review plugin), no ancestor in any repo (measured 2026-10-18 and again 2026-10-21).
 *  The nearest neighbour with the same job in the Obsidian store, "Revision Session Marks", handles plain prose only; its round-trip
 *  check is the requirement here, its code was not read or taken. Builds on `word-diff.ts` (`diffTokens`) and `critic-markup.ts`
 *  (`parseCritic`, the builders, `resolveMarks`, `codeSpans`). What is fixed here, and why:
 *
 *  1. **Existing marks are one unit each.** They enter the diff as a single token, so an unchanged mark stays byte-identical. A change
 *     that touches a mark of the base or of the current text — including removing one, or a mark newly typed into the current text — is
 *     refused as `inside-existing-mark`: CriticMarkup cannot nest, and merging someone else's open suggestion silently is the loss this
 *     module exists to prevent.
 *  2. **Wikilinks and embeds (`[[…]]`, `![[…]]`), Markdown links and images (`[…](…)`) and inline code are one unit each** too. A change
 *     inside one becomes a change of the whole unit, so a mark never cuts a link in half.
 *  3. **A change that touches a fenced code block is refused** (`code-block`): a mark inside code breaks the code, and a change that adds
 *     or removes a whole block cannot be shown as a mark around it.
 *  4. **Tables.** A change on a row (a line that begins with `|`) is refused (`table-structure`) when it contains a `|` or a line break,
 *     or when it begins at the first character of the row (a mark there turns the row into running text). A change inside a cell is
 *     marked as usual. Outside tables a mark may hold line breaks.
 *  5. **Terminators.** Text that holds the terminator of its mark is refused (`terminator`), `at` naming it in the current text (in the
 *     base text for the deleted or replaced side).
 *  6. **The round trip is part of the function.** Before returning, accepting the added marks must give exactly `current` and rejecting
 *     them exactly `base`, and parsing the result must find every added mark at the offset it was written at. The last part is what
 *     catches a stray `{++` of the user that would pair with the closer of a mark added behind it. Otherwise: `roundtrip`, `at` the
 *     first added mark that did not survive (0 if there is none). The probe is exported as {@link verifyMarked}.
 *
 *  {@link markSpan} writes the same marks for a replacement of one span (a selection) into the whole note.
 *
 *  Long texts: above the cell cap of `diffTokens` the comparison runs line by line first and then word by word inside each changed block (`diffByLines`), so `exact` is false
 *  only when one block of changed lines is itself above the cap.
 *
 *  `base` and `current` are note bodies — no frontmatter, no plugin zone; both may hold CriticMarkup. A change is read in the order of
 *  the rules above, each rule over all changes before the next one. Pure: no I/O, no clock. */

import { diffTokens, tokenizeWords, type WordChange, type WordToken } from "./word-diff";
import {
  buildDeletion, buildInsertion, buildSubstitution, codeSpans, parseCritic, resolveMarks,
  type CriticMark,
} from "./critic-markup";

export interface MarkChangesOptions { mergeGapTokens?: number; maxCells?: number }
export type MarkChangesRefusal = "roundtrip" | "terminator" | "inside-existing-mark" | "code-block" | "table-structure";
export type MarkChangesResult =
  | { ok: true; text: string; added: CriticMark[]; exact: boolean }
  | { ok: false; reason: MarkChangesRefusal; at: number };

type Span = [number, number];

interface Prepared {
  tokens: WordToken[];
  marks: CriticMark[];
  fenced: Span[];
  rows: Span[];
  /** Inline code, wikilinks, links and images. */
  units: Span[];
}

/** The next position at or behind `from` that holds `a` or a line break (`text.length` for none). The callers ask with growing `from`, so the answer is kept and
 *  each character is read once. */
function nextStop(text: string, a: string): (from: number) => number {
  let at = -1;
  return (from) => {
    if (from > at) {
      at = from;
      while (at < text.length && text[at] !== a && text[at] !== "\n") at++;
    }
    return at;
  };
}

/** Wikilinks, embeds, Markdown links and images: the matches of `!?\[\[[^\]\n]*\]\]|!?\[[^\]\n]*\]\([^)\n]*\)`, leftmost and without overlap. Scanned by hand because
 *  the expression reads to the next `]` from EVERY `[` (31.7 s for 100 000 of them, and the text comes from a model). */
function linkSpans(text: string): Span[] {
  const wikiStop = nextStop(text, "]");
  const labelStop = nextStop(text, "]");
  const targetStop = nextStop(text, ")");
  const out: Span[] = [];
  let pos = 0;
  while (pos < text.length) {
    const open = text[pos] === "!" ? pos + 1 : pos;
    let end = -1;
    if (text[open] === "[") {
      if (text[open + 1] === "[") {
        const at = wikiStop(open + 2);
        if (text[at] === "]" && text[at + 1] === "]") end = at + 2;
      }
      if (end < 0) {
        const at = labelStop(open + 1);
        if (text[at] === "]" && text[at + 1] === "(") {
          const close = targetStop(at + 2);
          if (text[close] === ")") end = close + 1;
        }
      }
    }
    if (end < 0) pos++;
    else {
      out.push([pos, end]);
      pos = end;
    }
  }
  return out;
}

function overlaps(a: Span, b: Span): boolean { return a[0] < b[1] && b[0] < a[1]; }

/** A change `[a, b)` touches a span when it overlaps it, or is an insertion strictly inside it. */
function touches(a: number, b: number, s: Span): boolean {
  return a === b ? s[0] < a && a < s[1] : a < s[1] && b > s[0];
}

function segmentTokens(text: string, from: number, to: number, out: WordToken[]): void {
  for (const t of tokenizeWords(text.slice(from, to))) out.push({ ...t, start: t.start + from, end: t.end + from });
}

function prepare(text: string): Prepared {
  const parsed = parseCritic(text, { skipFrontmatter: false });
  const { fenced, inline } = codeSpans(text);
  const units: Span[] = [...inline];
  for (const s of linkSpans(text)) {
    if (!fenced.some((f) => overlaps(f, s))) units.push(s);
  }
  const cands: Span[] = [...parsed.marks.map((m): Span => [m.start, m.end]), ...units];
  // earliest first, the longer one on a tie; a candidate that overlaps one already taken is dropped (a link inside a mark is part of it)
  cands.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const tokens: WordToken[] = [];
  let pos = 0;
  for (const s of cands) {
    if (s[0] < pos) continue;
    segmentTokens(text, pos, s[0], tokens);
    tokens.push({ text: text.slice(s[0], s[1]), start: s[0], end: s[1], kind: "word" });
    pos = s[1];
  }
  segmentTokens(text, pos, text.length, tokens);

  const rows: Span[] = [];
  let ls = 0;
  while (ls <= text.length) {
    let le = text.indexOf("\n", ls);
    if (le < 0) le = text.length;
    if (text.charAt(ls) === "|") rows.push([ls, le]);
    ls = le + 1;
  }
  return { tokens, marks: parsed.marks, fenced, rows, units };
}

function rowHit(rows: readonly Span[], a: number, b: number, changeText: string): boolean {
  return rows.some(([ls, le]) => a <= le && b >= ls && (a === ls || changeText.includes("|") || changeText.includes("\n")));
}

/** The round-trip probe of rule 6, on its own so a caller (and a test) can run it on a result it did not get from {@link markChanges}:
 *  `null` when accepting `added` in `text` gives `current`, rejecting them gives `base`, and parsing `text` finds every added mark at
 *  the offset it carries; otherwise an offset to point at (the first added mark that did not survive, or the first added mark). */
export function verifyMarked(base: string, current: string, text: string, added: readonly CriticMark[]): number | null {
  const firstAt = added[0]?.start ?? 0;
  if (resolveMarks(text, added, "accept") !== current || resolveMarks(text, added, "reject") !== base) return firstAt;
  const parsed = parseCritic(text, { skipFrontmatter: false }).marks;
  const lost = added.find((m) => !parsed.some((x) => x.kind === m.kind && x.start === m.start && x.end === m.end));
  return lost ? lost.start : null;
}

function refuse(reason: MarkChangesRefusal, at: number): MarkChangesResult { return { ok: false, reason, at }; }

/** The rules 1 and 3 to 6 over `changes` (offsets in `base` and `current`), then the result. */
function writeMarks(base: string, current: string, p: Prepared, q: Prepared, changes: readonly WordChange[], exact: boolean): MarkChangesResult {
  if (changes.length === 0) return { ok: true, text: base, added: [], exact };

  const eachChange = (test: (c: WordChange) => number | null): number | null => {
    for (const c of changes) { const at = test(c); if (at !== null) return at; }
    return null;
  };

  // 1. existing marks
  const r1 = eachChange((c) => {
    const cur = q.marks.find((m) => touches(c.newStart, c.newEnd, [m.start, m.end]));
    if (cur) return cur.start;
    return p.marks.some((m) => touches(c.oldStart, c.oldEnd, [m.start, m.end])) ? c.newStart : null;
  });
  if (r1 !== null) return refuse("inside-existing-mark", r1);

  // 3. fenced code
  const r3 = eachChange((c) =>
    p.fenced.some((f) => touches(c.oldStart, c.oldEnd, f)) || q.fenced.some((f) => touches(c.newStart, c.newEnd, f)) ? c.newStart : null);
  if (r3 !== null) return refuse("code-block", r3);

  // 4. table rows
  const r4 = eachChange((c) =>
    rowHit(p.rows, c.oldStart, c.oldEnd, base.slice(c.oldStart, c.oldEnd)) || rowHit(q.rows, c.newStart, c.newEnd, current.slice(c.newStart, c.newEnd))
      ? c.newStart : null);
  if (r4 !== null) return refuse("table-structure", r4);

  // 5. build
  let out = "";
  let pos = 0;
  const added: CriticMark[] = [];
  for (const c of changes) {
    const oldPart = base.slice(c.oldStart, c.oldEnd);
    const newPart = current.slice(c.newStart, c.newEnd);
    out += base.slice(pos, c.oldStart);
    pos = c.oldEnd;
    const start = out.length;
    if (oldPart === "" || newPart === "") {
      const ins = oldPart === "";
      const b = ins ? buildInsertion(newPart) : buildDeletion(oldPart);
      if (!b.ok) return refuse("terminator", (ins ? c.newStart : c.oldStart) + b.at);
      out += b.text;
      added.push({ kind: ins ? "insertion" : "deletion", start, end: out.length, contentStart: start + 3, contentEnd: out.length - 3, text: ins ? newPart : oldPart });
    } else {
      const b = buildSubstitution(oldPart, newPart);
      if (!b.ok) {
        const o = buildSubstitution(oldPart, "");
        if (!o.ok) return refuse("terminator", c.oldStart + o.at);
        const n = buildSubstitution("", newPart);
        return refuse("terminator", c.newStart + (n.ok ? 0 : n.at));
      }
      out += b.text;
      added.push({ kind: "substitution", start, end: out.length, contentStart: start + 3, contentEnd: out.length - 3, text: oldPart, replacement: newPart });
    }
  }
  const text = out + base.slice(pos);

  // 6. round trip
  const fault = verifyMarked(base, current, text, added);
  if (fault !== null) return refuse("roundtrip", fault);

  return { ok: true, text, added, exact };
}

/** The tokens of one line: a run up to and including the next token that holds a line break, as one token of its own. */
interface LineGroup extends WordToken { tokens: WordToken[] }

function lineGroups(tokens: readonly WordToken[]): LineGroup[] {
  const out: LineGroup[] = [];
  let run: WordToken[] = [];
  const close = (): void => {
    const first = run[0];
    const last = run[run.length - 1];
    if (first && last) out.push({ text: run.map((t) => t.text).join(""), start: first.start, end: last.end, kind: "word", tokens: run });
    run = [];
  };
  for (const t of tokens) {
    run.push(t);
    if (t.text.includes("\n")) close();
  }
  close();
  return out;
}

/** `diffTokens`, and when the two texts are above its cell cap, a second try in two steps: lines against lines first (far fewer cells), then the tokens inside each changed
 *  block of lines. So two changes far apart in a long note stay word exact. The coarse result of the first try stays when the lines are above the cap themselves, or one
 *  block is (a rewritten passage, or one very long line). */
function diffByLines(a: readonly WordToken[], b: readonly WordToken[], opts: MarkChangesOptions): { changes: WordChange[]; exact: boolean } {
  const whole = diffTokens(a, b, opts);
  if (whole.exact) return whole;
  const la = lineGroups(a);
  const lb = lineGroups(b);
  const lines = diffTokens(la, lb, { ...opts, mergeGapTokens: 0 });
  if (!lines.exact) return whole;
  /** The tokens of the lines inside `[from, to)`; the blocks come in order, so each side is walked once. */
  const walker = (groups: readonly LineGroup[]): ((from: number, to: number) => WordToken[]) => {
    let i = 0;
    return (from, to) => {
      const out: WordToken[] = [];
      for (let g = groups[i]; g && g.start < to; g = groups[++i]) if (g.start >= from) for (const t of g.tokens) out.push(t);
      return out;
    };
  };
  const oldIn = walker(la);
  const newIn = walker(lb);
  const changes: WordChange[] = [];
  for (const block of lines.changes) {
    const x = oldIn(block.oldStart, block.oldEnd);
    const y = newIn(block.newStart, block.newEnd);
    // Whole lines added or dropped: nothing to compare, the block is the change.
    if (x.length === 0 || y.length === 0) { changes.push(block); continue; }
    const inner = diffTokens(x, y, opts);
    if (!inner.exact) return whole;
    for (const c of inner.changes) changes.push(c);
  }
  return { changes, exact: true };
}

export function markChanges(base: string, current: string, opts: MarkChangesOptions = {}): MarkChangesResult {
  const p = prepare(base);
  const q = prepare(current);
  const { changes, exact } = diffByLines(p.tokens, q.tokens, opts);
  return writeMarks(base, current, p, q, changes, exact);
}

/** {@link markSpan} refuses everything {@link markChanges} does, plus `cuts-unit`: an end of the span lies strictly inside inline code, a wikilink, a link or an image. */
export type MarkSpanRefusal = MarkChangesRefusal | "cuts-unit";
export type MarkSpanResult =
  | { ok: true; text: string; added: CriticMark[]; exact: boolean }
  | { ok: false; reason: MarkSpanRefusal; at: number };

/** Like {@link markChanges} for a replacement of `base[from, to)` by `replacement`, written into the whole of `base`: the words are compared inside the span only, so no mark
 *  lands outside it (a comparison of the whole texts may move an equal word across the edge), while code blocks, table rows, existing marks and the round trip are judged on
 *  the whole note. The result is the whole `base` with the marks; accepting them gives `base` with the span replaced, rejecting them gives `base`. `at` is an offset in the
 *  resulting current text, as for {@link markChanges}. A span outside the text is a `RangeError`. */
export function markSpan(base: string, from: number, to: number, replacement: string, opts: MarkChangesOptions = {}): MarkSpanResult {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > base.length) throw new RangeError("markSpan: the span lies outside the text");
  const p = prepare(base);
  const cuts = (s: Span): boolean => (s[0] < from && from < s[1]) || (s[0] < to && to < s[1]);
  if (p.marks.some((m) => cuts([m.start, m.end]))) return { ok: false, reason: "inside-existing-mark", at: from };
  if (p.fenced.some(cuts)) return { ok: false, reason: "code-block", at: from };
  if (p.units.some(cuts)) return { ok: false, reason: "cuts-unit", at: from };
  const current = base.slice(0, from) + replacement + base.slice(to);
  const q = prepare(current);
  const { changes, exact } = diffByLines(prepare(base.slice(from, to)).tokens, prepare(replacement).tokens, opts);
  const shifted = changes.map((c): WordChange => ({ oldStart: c.oldStart + from, oldEnd: c.oldEnd + from, newStart: c.newStart + from, newEnd: c.newEnd + from }));
  return writeMarks(base, current, p, q, shifted, exact);
}
