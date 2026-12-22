// vendored from code-kit@0.131.1, src/ts/pure/critic-proposal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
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
 *     comment is refused (`hidden-text`, Welle 46). Welle 47, measured in Obsidian 1.15.1: the same for reference and footnote definitions in list items, links
 *     without text, wikilinks with a blank alias, block ids and math that can take text off the screen (also by spacing: negative space at all, positive space
 *     above ten em per paragraph); the content of a folded callout and the fold sign itself; a change that only alters what a link does not show (destination,
 *     title, reference id, wikilink target behind an alias, alias of an embed). Where comments are not plain (a lone or odd `%%`, a block in a list item or
 *     quote, `%%` in a table, which Obsidian pairs cell by cell), it does not pair left to right, so nothing from that line on is accepted. The list of forms is
 *     what was measured, not a proof that no other form exists.
 *  4. **Line ends and BOM of the note.** The proposal is compared in the note's line ends; accepting every added mark gives the proposal in them, rejecting gives the note.
 *
 *  Pure: no I/O, no clock. */

import { markChanges, markSpan, type MarkSpanRefusal } from "./critic-compare";
import { codeSpans, parseCritic, resolveMarks, type CriticMark } from "./critic-markup";
import { criticReview, frontmatterEnd } from "./critic-review";
import { neutralizeRemoteResources } from "./safe-markdown";
import { decodeEntities } from "./decode-entities";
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

// ---- what Reading view does not show (measured in Obsidian 1.15.1) ------------------------------------------------

/** TeX commands that leave what they are given on screen. A closed list of what MAY stand, not of what hides: MathJax knows hundreds of commands, and phantoms, colours,
 *  toggles, tooltips, definitions, labels and large kerns all take text off the screen. A command missing here costs a review before writing, nothing else. */
const PLAIN_TEX: ReadonlySet<string> = new Set(
  ("alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega " +
    "Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega " +
    "frac dfrac tfrac binom sqrt sum prod int oint iint lim max min sup inf log ln exp sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh det gcd deg dim ker Pr arg " +
    "cdot times div pm mp ast star circ bullet oplus otimes le ge leq geq neq ne approx equiv sim simeq cong propto ll gg in notin ni subset subseteq supset supseteq cup cap setminus " +
    "emptyset varnothing forall exists neg land lor wedge vee implies iff Rightarrow Leftarrow Leftrightarrow rightarrow leftarrow leftrightarrow to gets mapsto longrightarrow uparrow " +
    "downarrow infty partial nabla ldots cdots vdots ddots dots prime angle perp parallel mid ell hbar Re Im aleph degree " +
    "left right big Big bigg Bigg bigl bigr Bigl Bigr langle rangle lfloor rfloor lceil rceil lvert rvert vert Vert lbrace rbrace " +
    "hat bar vec dot ddot tilde overline underline widehat widetilde overbrace underbrace overrightarrow " +
    "mathbf mathrm mathit mathsf mathtt mathcal mathbb mathfrak boldsymbol text textbf textit textrm operatorname " +
    "begin end quad qquad displaystyle limits nolimits boxed cases").split(" "),
);
const TEX_COMMAND = /\\([A-Za-z]+)|\\[\s\S]/g;
/** The first `$` at or behind `from` that no backslash escapes (an even number of them stands in front of it), else the length of the text. */
function unescapedDollar(text: string, from: number): number {
  for (let at = text.indexOf("$", from); at >= 0; at = text.indexOf("$", at + 1)) {
    let slashes = 0;
    while (text[at - 1 - slashes] === "\\") slashes++;
    if (slashes % 2 === 0) return at;
  }
  return text.length;
}

/** The formulas of `text` as Obsidian reads them: `$$ … $$` (open to the end without a closer), or `$ … $` up to the next `$` that is not escaped, without a blank inside
 *  either sign, no backslash in front of the closer and no digit behind it. Linear: every opener is a `$`, so whether a later `$` is escaped does not depend on where the
 *  search began, and the closer is searched for once, forwards only. (A regex starts that search anew at each `\$` of a run of them.) */
function formulasIn(text: string): string[] {
  const out: string[] = [];
  let close = 0;
  let at = text.indexOf("$");
  while (at >= 0) {
    let end = -1;
    if (text[at + 1] === "$") {
      const closer = text.indexOf("$$", at + 2);
      end = closer < 0 ? text.length : closer + 2;
    } else {
      if (close <= at) close = unescapedDollar(text, at + 1);
      if (close < text.length && !/\s/.test(text.charAt(at + 1)) && !/[\s\\]/.test(text.charAt(close - 1)) && !/\d/.test(text.charAt(close + 1))) end = close + 1;
    }
    if (end >= 0) out.push(text.slice(at, end));
    at = text.indexOf("$", end >= 0 ? end : at + 1);
  }
  return out;
}

const DISPLAY = /\$\$[\s\S]*?(?:\$\$|$)/g;

/** What shifts or widens a formula with signs that are not seen themselves. Group 1 hides at once: negative space, and a row shift (`\\[…]`). The rest adds up in mu
 *  (18 mu = 1 em): one-sign spaces, `\quad`, null delimiters, ties, blank groups, empty matrix cells and Unicode spaces. `\\` alone is consumed so that its second
 *  backslash is not read as the start of a space. */
const TEX_SPACE = /(\\\\\*?\s*\[|\\!)|\\\\|\\([,:;> \n])|\\(q?quad)(?![A-Za-z])|(\\(?:left|right|[bB]igg?[lmr]?)\s*\.)|(~)|\{([ \t\n]+)\}|(&)(?=[ \t]*&)|([\u00a0\u2000-\u200a\u202f\u205f\u3000])/g;
const MU: Readonly<Record<string, number>> = { ",": 3, ":": 4, ">": 4, ";": 5, " ": 6, "\n": 6, quad: 18, qquad: 36 };
/** Ten em: a few spaces in every formula of a paragraph, far less than what pushes text out of a narrow window. */
const SPACE_BUDGET = 180;
/** A long run of blanks inside a formula (`\text{a        b}`); at the start of a line it is indentation. Group 1 is the run, behind the sign that makes it one. */
const BLANK_RUN = /[^ \t\n]([ \t]{8,})/g;

function spacingMayHide(text: string, formulas: readonly string[]): boolean {
  let mu = 0;
  for (const m of text.matchAll(TEX_SPACE)) {
    const [, hides, sign, quad, nothing, tie, group, cell, unicode] = m;
    if (hides !== undefined) return true;
    const name = sign ?? quad;
    if (name !== undefined) mu += MU[name] ?? 0;
    else if (nothing !== undefined) mu += 3;
    else if (tie !== undefined) mu += 6;
    else if (group !== undefined) mu += 6 * group.length;
    else if (cell !== undefined || unicode !== undefined) mu += 18;
  }
  for (const formula of formulas) for (const m of formula.matchAll(BLANK_RUN)) mu += 6 * (m[1] ?? "").length;
  return mu > SPACE_BUDGET;
}

/** Whether a stretch of text with a `$` may hide something in a formula: a command that is not known to show its argument, spacing that takes text away, or a TeX comment
 *  (`%`). Commands are read from the whole stretch, not from the formulas in it, so that a boundary read wrongly cannot let one through. */
function mathMayHide(text: string): boolean {
  if (!text.includes("$")) return false;
  for (const m of text.matchAll(TEX_COMMAND)) if (m[1] !== undefined && !PLAIN_TEX.has(m[1])) return true;
  const formulas = formulasIn(text);
  return spacingMayHide(text, formulas) || formulas.some((formula) => formula.replace(/\\[\s\S]/g, "").includes("%"));
}

const BLANK_ENTITY = /&(?:nbsp|NonBreakingSpace|ensp|emsp|thinsp|zwnj|zwj|lrm|rlm|shy|ZeroWidthSpace|NoBreak);/g;
const NOTHING_TO_SEE = /[\s⠀\p{Default_Ignorable_Code_Point}]/gu;
const isBlank = (label: string): boolean => decodeEntities(label.replace(BLANK_ENTITY, ""), "html").replace(NOTHING_TO_SEE, "") === "";

/** The label of an inline or a reference link. */
const LINK_LABEL = /\[((?:[^[\]\\]|\\[\s\S]){0,200})\](?=[([])/g;
const WIKI_ALIAS = /\[\[[^[\]\n|]*\|([^[\]\n]{0,200})\]\]/g;
/** A block id at the end of a line. Group 1 is what stands in front of it and is not part of it. */
const BLOCK_ID = /(^|[ \t])\^[A-Za-z0-9-]+(?=[ \t]*$)/gm;
/** A reference or footnote definition, also in a list item, a task or a quote. A reference definition may carry its destination or title on a following line and renders
 *  as nothing; followed by other words it is text. A footnote definition takes every following line up to a blank one with it, and indented lines behind blank ones. */
const HIDDEN_DEF =
  /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t][ \t>]*(?:\[[ xX]\][ \t][ \t>]*)?){0,8}(?:\[\^[^\]\n]{1,999}\]:[^\n]*(?:\n(?![ \t]*(?:\n|$))[^\n]+|\n(?:[ \t]*\n){1,9}[ \t]{2,}[^\n]*){0,999}|\[(?:[^\]\\]|\\[\s\S]){1,999}\]:[ \t]*(?:\n[ \t>]*)?(?:<[^>\n]*>|\S+)(?:(?:[ \t]*\n[ \t>]*|[ \t]+)(?:"[^"]{0,999}"?|'[^']{0,999}'?|\([^)\n]{0,999}\)?))?[ \t]*$)/gm;

/** `text` with the content of the given ranges replaced by `x`, at the same positions and with the same lines. */
function mask(text: string, ranges: ReadonlyArray<readonly [number, number]>): string {
  let out = "";
  let done = 0;
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    out += text.slice(done, from) + text.slice(from, to).replace(/[^\n]/g, "x");
    done = to;
  }
  return out + text.slice(done);
}

/** `text` without its code, which shows what is written in it. */
function withoutCode(text: string): string {
  const { fenced, inline } = codeSpans(text);
  return mask(text, [...fenced, ...inline]);
}

const blankLines = (plain: string): number[] => [...plain.matchAll(/\n[ \t]*(?=\n)/g)].map((m) => m.index ?? 0);

// ---- what a change can touch without being seen: folded callouts and what a link does not show ----------------------

/** A mark as it stands in one of the two readings: `[x, y]` there, with its text in that reading and in the other one. */
interface Place {
  x: number;
  y: number;
  own: string;
  other: string;
}

/** The head of a folded callout, from the start of its line through the `-`. */
const FOLDED_HEAD = /^[^[\n]*>[ \t]*\[![^\]\n]*\]-/gm;

const BLANK_END = /\n[ \t]*\n$/;
const BLANK_START = /^\n[ \t]*\n/;

/** Whether a change touches the head of a folded callout up to its fold sign, or anything from the end of its title line to the next blank line, lazy lines included. A
 *  change of the title is seen; a line end put in or taken out right behind it moves text into the callout or out of it. Linear. */
function touchesFolded(plain: string, places: readonly Place[]): boolean {
  const heads: Array<[number, number]> = [];
  const bodies: Array<[number, number]> = [];
  const breaks = blankLines(plain);
  let next = 0;
  for (const m of plain.matchAll(FOLDED_HEAD)) {
    const at = m.index ?? 0;
    heads.push([at, at + m[0].length]);
    const nl = plain.indexOf("\n", at + m[0].length);
    if (nl < 0) continue;
    while ((breaks[next] ?? Infinity) < nl) next++;
    bodies.push([nl, breaks[next] ?? plain.length]);
  }
  let h = 0;
  let b = 0;
  for (const { x, y, own, other } of places) {
    while ((heads[h]?.[1] ?? Infinity) < x) h++;
    const head = heads[h];
    // A paragraph put in front of the head, or taken from there, leaves the head as it was; a single quote line does not.
    if (head !== undefined && (y > head[0] || (y === head[0] && !BLANK_END.test(own) && !BLANK_END.test(other)))) return true;
    // What starts at the blank line that ends the callout is behind it.
    while ((bodies[b]?.[1] ?? Infinity) <= x) b++;
    const body = bodies[b];
    // Paragraphs appended behind a callout that ends the text open in front of its last line end.
    const appended = own === "" && BLANK_START.test(other) && body !== undefined && body[1] - y <= 1;
    if (body !== undefined && !appended && (y > body[0] || (y === body[0] && (own.includes("\n") || other.includes("\n"))))) return true;
  }
  return false;
}

/** A part of a link that Reading view does not show: a change inside `[from, to]` is not seen, `[from, cut)` is left out when two texts are compared by their looks.
 *  `name` is what the link looks like, for links that can be told apart by it. */
interface LinkPart {
  from: number;
  to: number;
  cut: number;
  name?: string;
}

/** Destination and title of an inline link; quoted stretches and one level of parentheses may stand in it. */
const DESTINATION = /\]\((?:[^()\n"']|\([^()\n"']{0,200}\)|"[^"\n]{0,500}"|'[^'\n]{0,500}'|"(?![^"\n]{0,500}")|'(?![^'\n]{0,500}')){0,4000}\)/g;
const REFERENCE_ID = /\]\[[^[\]\n]{1,500}\]/g;
const IMAGE_ALT = /!\[([^[\]\n]{0,500})\]\(/g;
const WIKILINK = /(!?)\[\[([^[\]\n]{1,1000})\]\]/g;
const EMBED_SIZE = /^\d{1,5}(?:x\d{1,5})?$/;

/** The hidden parts of the links of `plain`, sorted. Linear. */
function linkParts(plain: string): LinkPart[] {
  const parts: LinkPart[] = [];
  const add = (from: number, to: number, cut: number, name?: string): void => {
    parts.push(name === undefined ? { from, to, cut } : { from, to, cut, name });
  };
  const label = (end: number): string | undefined => {
    const head = plain.slice(Math.max(0, end - 500), end);
    const open = head.lastIndexOf("[");
    return open < 0 ? undefined : head.slice(open + 1);
  };
  for (const re of [DESTINATION, REFERENCE_ID]) {
    for (const m of plain.matchAll(re)) {
      const at = m.index ?? 0;
      const to = at + m[0].length - 1;
      add(at + 2, to, to, label(at));
    }
  }
  for (const m of plain.matchAll(IMAGE_ALT)) {
    const alt = m[1] ?? "";
    const bar = alt.lastIndexOf("|");
    const size = EMBED_SIZE.test(alt.slice(bar + 1));
    const from = (m.index ?? 0) + 2;
    const to = from + (size ? Math.max(bar, 0) : alt.length);
    add(from, to, to);
  }
  for (const m of plain.matchAll(WIKILINK)) {
    const inner = m[2] ?? "";
    const from = (m.index ?? 0) + (m[1] ?? "").length + 2;
    const bar = inner.indexOf("|");
    const target = bar < 0 ? inner : inner.slice(0, bar);
    if (m[1] === "") {
      if (bar < 0) add(from, from, from, inner);
      else add(from, from + bar, from + bar + 1, inner.slice(bar + 1));
    } else {
      // An embed shows its target; of what follows it, only a size.
      const last = inner.lastIndexOf("|");
      const size = last >= 0 && EMBED_SIZE.test(inner.slice(last + 1)) ? inner.slice(last) : "";
      const alias = from + (bar < 0 ? inner.length : bar);
      const end = Math.max(alias, from + inner.length - size.length);
      add(Math.min(alias + 1, end), end, end, `!${target}${size}`);
    }
  }
  return parts.sort((a, b) => a.from - b.from);
}

/** What the marks of one reading hold of links: per mark its looks (the text without the hidden parts), and whether one of its changes stands inside a hidden part. */
function readLinks(text: string, plain: string, places: readonly Place[]): { inside: boolean; looks: string[]; keys: Set<string>; named: Array<[string, string]> } {
  const parts = linkParts(plain);
  const looks: string[] = [];
  const keys = new Set<string>();
  const named: Array<[string, string]> = [];
  let inside = false;
  let open = 0; // parts that start at or before the mark
  let reach = -1; // how far the longest of them goes
  let first = 0; // the first part that does not end before the mark
  for (const { x, y } of places) {
    for (let p = parts[open]; p !== undefined && p.from <= x; p = parts[++open]) if (p.to > p.from) reach = Math.max(reach, p.to);
    if (y <= reach) inside = true;
    while ((parts[first]?.cut ?? Infinity) < x) first++;
    let look = "";
    let done = x;
    for (let i = first, p = parts[i]; p !== undefined && p.from <= y; p = parts[++i]) {
      if (p.from < x) {
        done = Math.max(done, Math.min(p.cut, y));
        continue;
      }
      look += text.slice(done, Math.max(done, p.from));
      done = Math.max(done, Math.min(p.cut, y));
      if (p.name !== undefined && p.to <= y) {
        const key = `${p.name}\n${text.slice(p.from, p.to)}`;
        keys.add(key);
        named.push([p.name, key]);
      }
    }
    looks.push(look + text.slice(done, y));
  }
  return { inside, looks, keys, named };
}

/** Whether a change alters only what links do not show: inside a hidden part, with the same looks before and after, or a link that looks like one that was there and
 *  leads elsewhere. `now` and `then` are the same marks in the accepted and in the rejected text. */
function changesUnshown(accepted: string, plain: string, now: readonly Place[], rejected: string, plainBefore: string, then: readonly Place[]): boolean {
  const a = readLinks(accepted, plain, now);
  const r = readLinks(rejected, plainBefore, then);
  if (a.inside || r.inside) return true;
  if (now.some((p, i) => p.own !== p.other && a.looks[i] === r.looks[i])) return true;
  const names = new Set(r.named.map(([name]) => name));
  return a.named.some(([name, key]) => names.has(name) && !r.keys.has(key));
}

/** The half-open ranges of `plain` (without code) whose content Reading view does not show, or may not show; sorted and joined. */
function unseenRanges(plain: string): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  const whole = (m: RegExpMatchArray): [number, number] => [m.index ?? 0, (m.index ?? 0) + m[0].length];
  const breaks = blankLines(plain);
  // A link without text: its destination and title are nowhere to be read. Taken to the end of the paragraph.
  let next = 0;
  for (const m of plain.matchAll(LINK_LABEL)) {
    if (!isBlank(m[1] ?? "")) continue;
    const at = m.index ?? 0;
    while ((breaks[next] ?? Infinity) < at) next++;
    found.push([at, breaks[next] ?? plain.length]);
  }
  for (const m of plain.matchAll(WIKI_ALIAS)) if (isBlank(m[1] ?? "")) found.push(whole(m));
  for (const m of plain.matchAll(BLOCK_ID)) found.push([(m.index ?? 0) + (m[1] ?? "").length, (m.index ?? 0) + m[0].length]);
  for (const m of plain.matchAll(HIDDEN_DEF)) found.push(whole(m));
  // Formulas, paragraph by paragraph, and display math that runs over blank lines.
  let start = 0;
  for (const end of [...breaks, plain.length]) {
    if (mathMayHide(plain.slice(start, end))) found.push([start, end]);
    start = end + 1;
  }
  for (const m of plain.matchAll(DISPLAY)) if (mathMayHide(m[0])) found.push(whole(m));

  const joined: Array<[number, number]> = [];
  for (const [from, to] of found.sort((a, b) => a[0] - b[0])) {
    const last = joined[joined.length - 1];
    if (last !== undefined && from <= last[1]) last[1] = Math.max(last[1], to);
    else joined.push([from, to]);
  }
  return joined;
}

/** Where the reading of `%%` stops being certain: the start of the line of the first sign that is not part of a plain comment, which is two signs on one line, or two lines
 *  that hold nothing else, with no third `%` next to either. Obsidian takes a lone `%%` inside a line literally, lets one at the start of a line open a block, and ends a
 *  block in a list item or quote with that container; no left-to-right pairing tells all of that. `Infinity` when every comment is plain. Linear. */
function unclearFrom(text: string, signs: readonly number[]): number {
  let start = 0;
  let nl = text.indexOf("\n");
  const line = (at: number): [number, number] => {
    while (nl >= 0 && nl < at) {
      start = nl + 1;
      nl = text.indexOf("\n", start);
    }
    return [start, nl < 0 ? text.length : nl];
  };
  const single = (at: number): boolean => text[at - 1] !== "%" && text[at + 2] !== "%";
  for (let k = 0; k < signs.length; k += 2) {
    const open = signs[k] ?? 0;
    const close = signs[k + 1];
    const [from, to] = line(open);
    if (close === undefined || !single(open) || !single(close)) return from;
    if (close < to) continue;
    const alone = open === from && text.slice(open + 2, to).trim() === "";
    const [closeFrom, closeTo] = line(close);
    if (!alone || close !== closeFrom || text.slice(close + 2, closeTo).trim() !== "") return from;
  }
  return Infinity;
}

/** A delimiter row of a table: dashes, colons and pipes only. */
const DELIMITER_ROW = /^(?=[^\n]*\|)(?=[^\n]*-)[-:| \t>]*$/;
const PIPE_ROW = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?\|/;

/** The start of the first table line that holds `%%`. Obsidian pairs the signs in a table cell by cell, also across what reads as inline code over two cells. */
function tableCommentFrom(text: string): number {
  if (!text.includes("%%")) return Infinity;
  const lines = mask(text, codeSpans(text).fenced).split("\n");
  let inTable = false;
  let at = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^[ \t>]*$/.test(line)) inTable = false;
    else if (DELIMITER_ROW.test(line)) inTable = true;
    if (line.includes("%%") && (inTable || PIPE_ROW.test(line) || DELIMITER_ROW.test(lines[i + 1] ?? ""))) return at;
    at += line.length + 1;
  }
  return Infinity;
}

/** The half-open ranges a comment covers, from the positions of the signs: they pair left to right, and a lone opener covers the rest. */
function hiddenRanges(signs: readonly number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < signs.length; i += 2) out.push([signs[i] ?? 0, (signs[i + 1] ?? Infinity) + 2]);
  return out;
}

/** Whether a character outside the marks, which stands in both readings, is covered by a comment in one of them only. Linear. */
function movesComment(marked: string, added: readonly CriticMark[], accepted: readonly number[], rejected: readonly number[]): boolean {
  const inAccepted = hiddenRanges(accepted);
  const inRejected = hiddenRanges(rejected);
  let i = 0;
  let j = 0;
  let at = 0;
  let a = 0; // where `at` stands in the accepted text
  let r = 0; // … and in the rejected one
  for (const m of [...[...added].sort((x, y) => x.start - y.start), null]) {
    for (const end = m?.start ?? marked.length; at < end; at++, a++, r++) {
      while ((inAccepted[i]?.[1] ?? Infinity) <= a) i++;
      while ((inRejected[j]?.[1] ?? Infinity) <= r) j++;
      if (a >= (inAccepted[i]?.[0] ?? Infinity) !== r >= (inRejected[j]?.[0] ?? Infinity)) return true;
    }
    if (m === null) break;
    a += newTextOf(m).length;
    r += m.kind === "deletion" || m.kind === "substitution" ? m.text.length : 0;
    at = m.end;
  }
  return false;
}

/** Whether the added marks bring or change text that Obsidian does not show (rule 3):
 *  - new text that holds `%%` (inside code too);
 *  - another number of comment signs after accepting than after rejecting (a deleted closer hides what follows; a `%` put next to a `%` of the note opens one), or a
 *    kept character that is hidden in one reading only (the number can stay while the pairing moves);
 *  - a change that stands inside a comment, or behind an opener without a closer, or anywhere from the line of a comment on that is not plain ({@link unclearFrom});
 *  - a change that stands in or makes a form that shows nothing: a reference or footnote definition, a link without text, a wikilink with a blank alias, a block id, or
 *    math with a command that is not known to show its argument, with spacing that takes text away, or with a TeX comment;
 *  - a change in the content of a folded callout or at its fold sign, and one that only alters what a link does not show (both judged in both readings).
 *  Linear. */
export function marksBringHiddenText(marked: string, added: readonly CriticMark[]): boolean {
  if (added.some((m) => newTextOf(m).includes("%%"))) return true;
  const accepted = resolveMarks(marked, added, "accept");
  const rejected = resolveMarks(marked, added, "reject");
  const signs = commentSignsAt(accepted);
  const kept = commentSignsAt(rejected);
  if (signs.length !== kept.length || movesComment(marked, added, signs, kept)) return true;
  const unclear = Math.min(unclearFrom(accepted, signs), tableCommentFrom(accepted));
  const unclearBefore = Math.min(unclearFrom(rejected, kept), tableCommentFrom(rejected));
  const plain = withoutCode(accepted);
  const unseen = unseenRanges(plain);
  const now: Place[] = [];
  const then: Place[] = [];
  let next = 0;
  let shift = 0; // marked minus accepted
  let shiftBack = 0; // marked minus rejected
  let before = 0; // comment signs in front of the mark: an odd number means it stands inside a comment
  for (const m of [...added].sort((a, b) => a.start - b.start)) {
    const fresh = newTextOf(m);
    const old = m.kind === "deletion" || m.kind === "substitution" ? m.text : "";
    const at = m.start - shift;
    const end = at + fresh.length;
    const back = m.start - shiftBack;
    if (end >= unclear || back + old.length >= unclearBefore) return true;
    now.push({ x: at, y: end, own: fresh, other: old });
    then.push({ x: back, y: back + old.length, own: old, other: fresh });
    shift += m.end - m.start - fresh.length;
    shiftBack += m.end - m.start - old.length;
    while ((signs[before] ?? Infinity) < at) before++;
    if (before % 2 === 1) return true;
    while ((unseen[next]?.[1] ?? Infinity) < at) next++;
    if ((unseen[next]?.[0] ?? Infinity) <= end) return true;
  }
  const plainBefore = withoutCode(rejected);
  return touchesFolded(plain, now) || touchesFolded(plainBefore, then) || changesUnshown(accepted, plain, now, rejected, plainBefore, then);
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
