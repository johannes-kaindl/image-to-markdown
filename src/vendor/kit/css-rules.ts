// vendored from code-kit@0.148.2, src/ts/pure/css-rules.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { trimUrlLikeBrowser } from "./safe-markdown";

/** One CSS splitter for the workspace: the rules of a style sheet, the declarations of a block (`style=`), the selector list of a rule and the
 *  `url()` calls of a value, read the way a browser reads them. No DOM, no I/O, linear in the text, never throws.
 *
 *  Origin: lifted from `web/svg-guard.ts` of code-kit@b02f1af (`parseRules`, `parseDeclarations`, `stripImportant`, `fragmentIds`; Welle 36, h1d,
 *  order 24 of the hypertext-exporter). The second carrier of the same job was the private splitter of the hypertext-exporter's `math-css.ts`
 *  (`splitRules`, `splitTopLevel`, `remoteUrls`, commit a01617c); it drops out when that repo vendors this file. `web/svg-guard` and
 *  `web/export-guard` (the protective pass for exported pages) read CSS through this file, so "what is a rule, what is a URL" has one answer.
 *
 *  ── What the splitter tracks ────────────────────────────────────────────────────────────
 *  Strings (a line break that is not escaped ends one: LF, CR and FF, as CSS reads all three as one; a backslash before CR LF continues the string over
 *  both), comments (also unterminated ones: they run to the end of the text), blocks (a `;` `{` `}` inside `(…)` or `[…]` is part of the value, a `{`
 *  inside one opens a block of its own whose `)` closes nothing) and backslash escapes (an escaped character is never structure: `\}` is text; one to six
 *  hex digits take one white space with them). **An unquoted `url(` is one token up to its first `)`**, as in CSS: no comment, string or parenthesis
 *  in it is structure (`url(a"b)` and `url(a(b)` are bad URLs that end there); the name before the `(` is compared with its escapes decoded, so
 *  `u\72l(` is one and `xurl(` is not, and a quoted `url("…")` is an ordinary function in which a slash-star is a comment. Inside a rule that holds
 *  declarations, a `{` after a custom property name (`--x: {a; b}`) opens a block of the VALUE, not a nested rule; in a `style=` block every `{` does.
 *  `<!--` and `-->` at the top level of a sheet are skipped, as a browser skips them, and an at-rule name is read with its escapes decoded
 *  (`@\69mport` is `import`). Measured against Chrome (Welle 42, css-wache: `scripts/export-guard-chromium.mjs`, cases `css-*`). A comment outside
 *  becomes one space in `prelude`, `value` and the like, so `a` + comment + `b` reads as two tokens, while `text` keeps the original characters.
 *  White space is the five characters of CSS (space, tab, LF, CR, FF), not what JavaScript's `\s` and `trim()` take (NBSP, BOM and the Unicode spaces are
 *  ordinary characters to a browser): see `isCssSpaceCode`. Nesting is a stack, not recursion: a depth of {@link CssParseOptions.maxDepth} (default 100) is the end of reading, `truncated` says so, the open
 *  rules are closed as unclosed. Nothing is repaired: an unclosed block yields its rule with `closed: false`.
 *
 *  ── Kinds ───────────────────────────────────────────────────────────────────────────────
 *  `style` (`a, b { … }`, also nested in another rule: its `prelude` is the inner selector only, the outer one is implied), `group` (`@media`,
 *  `@supports`, `@layer`, `@container`, `@scope`, `@starting-style`, `@document`: the children are rules), `keyframes` (with vendor prefix) and its
 *  `keyframe` steps (`from`, `50%`), `font-face`, `at` (any other at-rule with a block: `@page`, `@property`, `@counter-style` …) and `statement`
 *  (an at-rule that ends at `;`: `@import`, `@charset`, `@namespace`, `@layer a, b;`). Declarations stand in the rule that holds them, whatever
 *  the kind (`@font-face` has them, a group may hold bare ones).
 *
 *  ── URLs ────────────────────────────────────────────────────────────────────────────────
 *  {@link readCssUrls} finds every `url(` (any case, loose on purpose: `url(` inside a string is reported too, a false alarm costs a declaration, a
 *  miss costs a load). The body is decoded (CSS escapes) and trimmed the way the URL parser does ({@link trimUrlLikeBrowser}); a quoted body ends at its
 *  quote or at a line break (LF, CR, FF), as the string does. A function name
 *  spelled with an escape (`u\72l(`) is no `url(` to this scan and a browser reads it as one: `obscured` says that a backslash stands outside every
 *  string (a string ends at its quote or at LF, CR or FF, so `"x` + FF + `u\72l(` is outside), so a guard that must not miss a load refuses the
 *  value (svg-guard refuses every backslash for the same reason).
 *  Not covered: `image-set(`, `src(`, `@import` and the like are other functions and statements, named by the guards' own lists, not read here. */

/** The kinds of a rule, see the header. */
export type CssRuleKind = "style" | "group" | "keyframes" | "keyframe" | "font-face" | "at" | "statement";

export interface CssDeclaration {
  /** Lower case. */
  name: string;
  /** As written (a custom property `--Accent` differs from `--accent`, the name above does not tell them apart). */
  rawName: string;
  /** Trimmed, without `!important`, comments as one space. */
  value: string;
  important: boolean;
}

export interface CssRule {
  kind: CssRuleKind;
  /** At-rule name in lower case without `@` (`media`, `-webkit-keyframes`); `""` for `style` and `keyframe`. */
  name: string;
  /** Text before `{` (or before `;` of a statement), trimmed, comments as one space. For `style` and `keyframe` the selector list. */
  prelude: string;
  /** The selector list of a `style` or `keyframe` rule split at its top-level commas (strings, parentheses and brackets stay whole), trimmed; `[]` otherwise. */
  selectors: string[];
  declarations: CssDeclaration[];
  /** The rules inside: the body of a group, the steps of `@keyframes`, a rule nested in a rule. */
  rules: CssRule[];
  /** The original source of the rule from its prelude to its closing brace (or semicolon), comments and escapes unchanged. */
  text: string;
  /** The original source between the opening and the closing brace, comments, escapes and nested rules unchanged: `text` without the prelude and
   *  the two braces, so a caller that swaps the selector list writes `` `${selectors} {${rule.body}}` `` and never re-cuts the block itself. `""` for a
   *  `statement` (it has no block) and for an unclosed block it runs to the end of the text. */
  body: string;
  /** Offsets into the text given to {@link parseCssRules}: `text === src.slice(start, end)` and `body === src.slice(bodyStart, bodyEnd)`. `start` is the
   *  first character of the prelude, `end` is behind the closing brace (behind the semicolon of a statement; the end of the text when the rule is
   *  unclosed). `bodyStart` is behind the opening brace, `bodyEnd` is at the closing brace (the end of the text when unclosed). A statement has no
   *  block: `bodyStart === bodyEnd === end`. */
  start: number;
  end: number;
  bodyStart: number;
  bodyEnd: number;
  /** False when the text ended before the block did. */
  closed: boolean;
}

export interface CssSheet {
  /** The rules of the top level, in source order. */
  rules: CssRule[];
  /** Reading stopped at `maxDepth`; what follows the offending `{` is not in `rules`. */
  truncated: boolean;
}

export interface CssParseOptions {
  /** Deepest nesting of `{` that is read (default 100, the limit svg-guard puts on a `<style>`). */
  maxDepth?: number;
}

const DEFAULT_MAX_DEPTH = 100;
const GROUP_AT_RULES: ReadonlySet<string> = new Set(["media", "supports", "layer", "container", "scope", "starting-style", "document", "-moz-document"]);
const KEYFRAMES = /^(?:-\w+-)?keyframes/;

/** CSS white space is space, tab, line feed, carriage return and form feed (CSS Syntax, "whitespace"), and nothing else. **JavaScript's `\s` and `trim()` take much
 *  more**: U+00A0 (NBSP), U+FEFF (BOM), U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 and U+000B. To a browser every one of those is an ordinary
 *  character, part of an identifier or of an unquoted URL: `url(\u00A0#a)` asks for the relative URL `%C2%A0#a`, and `\u00A0url(x)` is a function of another name.
 *  A reader that strips them reads another text than the browser and passes what the browser loads (measured on `readCssUrls`, Welle 37, ck37b). Every place
 *  of this file that means CSS white space says so through these three functions; index scans, because a regular expression with a trailing alternative is
 *  quadratic on a long run of spaces (`trimUrlLikeBrowser` of `safe-markdown` says the same). */
function isCssSpaceCode(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x0c;
}

function cssTrimStart(s: string): string {
  let at = 0;
  while (at < s.length && isCssSpaceCode(s.charCodeAt(at))) at++;
  return at === 0 ? s : s.slice(at);
}

function cssTrimEnd(s: string): string {
  let end = s.length;
  while (end > 0 && isCssSpaceCode(s.charCodeAt(end - 1))) end--;
  return end === s.length ? s : s.slice(0, end);
}

function cssTrim(s: string): string {
  return cssTrimStart(cssTrimEnd(s));
}

/** The value without a trailing `!important` (and whether there was one). */
function splitImportant(value: string): { value: string; important: boolean } {
  const v = cssTrimEnd(value);
  const bang = v.lastIndexOf("!");
  return bang >= 0 && cssTrim(v.slice(bang + 1)).toLowerCase() === "important" ? { value: cssTrimEnd(v.slice(0, bang)), important: true } : { value: v, important: false };
}

function declarationOf(part: string): CssDeclaration | null {
  const colon = part.indexOf(":");
  if (colon < 0) return null;
  const rawName = cssTrim(part.slice(0, colon));
  if (rawName === "") return null;
  const { value, important } = splitImportant(cssTrim(part.slice(colon + 1)));
  return { name: rawName.toLowerCase(), rawName, value, important };
}

interface Frame { rule: CssRule }

/** A line break of CSS: LF, CR and FF (CSS Syntax turns CR, FF and CR LF into one LF before it reads anything). */
function isNewlineCode(c: number): boolean {
  return c === 0x0a || c === 0x0d || c === 0x0c;
}

function isHexCode(c: number): boolean {
  return (c >= 0x30 && c <= 0x39) || ((c | 32) >= 0x61 && (c | 32) <= 0x66);
}

/** A code point that continues a name (CSS Syntax "ident code point"): letters, digits, `_`, `-` and everything outside ASCII. */
function isNameCode(c: number): boolean {
  return (c >= 0x30 && c <= 0x39) || ((c | 32) >= 0x61 && (c | 32) <= 0x7a) || c === 0x5f || c === 0x2d || c >= 0x80;
}

/** Length of the escape whose backslash stands at `i`. A backslash before a line break is no escape outside a string (0: it is a character of
 *  its own) and a line continuation inside one (CR LF counts as one break); one to six hex digits take one white space after them (CR LF again as
 *  one); any other code point is taken whole (a surrogate pair too); a backslash at the end of the text is 1. */
function escapeLength(src: string, i: number, inString: boolean): number {
  if (i + 1 >= src.length) return 1;
  const n = src.charCodeAt(i + 1);
  if (isNewlineCode(n)) return !inString ? 0 : n === 0x0d && src.charCodeAt(i + 2) === 0x0a ? 3 : 2;
  let j = i + 1;
  while (j < src.length && j < i + 7 && isHexCode(src.charCodeAt(j))) j++;
  if (j === i + 1) return n >= 0xd800 && n <= 0xdbff && i + 2 < src.length ? 3 : 2;
  if (j < src.length && isCssSpaceCode(src.charCodeAt(j))) j += src.charCodeAt(j) === 0x0d && src.charCodeAt(j + 1) === 0x0a ? 2 : 1;
  return j - i;
}

/** ASCII letters lower-cased, nothing else (`toLowerCase()` turns the Kelvin sign into `k`, a browser does not). */
function lowerAscii(s: string): string {
  return s.replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

/** End of the URL token whose body starts at `from` (behind `url(` and its white space): behind the first `)` that is not part of an escape, or the
 *  end of the text. CSS reads no string, no comment and no parenthesis in it: a quote, a `(` or a space inside makes a bad URL, which still ends there. */
function urlTokenEnd(src: string, from: number): number {
  for (let j = from; j < src.length; j++) {
    const c = src.charCodeAt(j);
    if (c === 0x29) return j + 1;
    if (c === 0x5c) j += Math.max(escapeLength(src, j, false), 1) - 1;
  }
  return src.length;
}

/** The name before a `(` is `url` once its escapes are decoded (`u\\72l`, `URL`): the function that makes a URL token. */
function isUrlName(raw: string): boolean {
  if (raw.length === 3) return lowerAscii(raw) === "url";
  return raw.includes("\\") && lowerAscii(decodeCssEscapes(raw)) === "url";
}

/** `<!--` or `-->` at `i`: tokens a browser skips at the top level of a sheet. */
function cdoCdcLength(src: string, i: number): number {
  return src.startsWith("<!--", i) ? 4 : src.startsWith("-->", i) ? 3 : 0;
}

/** A pending declaration whose name is a custom property (`--x:` with only name characters, escapes and white space before the colon): a `{` in it
 *  opens a block of its value, not a nested rule. A dashed selector list (`--a, rect:hover`) is no such name. */
const CUSTOM_PROPERTY_START = /^--(?:[-\w]|[\u0080-\uffff]|\\[^\n\r\f])*[ \t\n\r\f]*:/;

/** The one scanner behind {@link parseCssRules} and {@link parseCssDeclarations}: `block` reads a declaration list (`style=`), where a `{` opens a block of
 *  the value and never a rule. It reads the tokens that decide structure as CSS Syntax does (see the module header); everything else is text. */
function scan(src: string, block: boolean, maxDepth: number): { rules: CssRule[]; declarations: CssDeclaration[]; truncated: boolean } {
  const root: CssRule[] = [];
  const rootDeclarations: CssDeclaration[] = [];
  const stack: Frame[] = [];
  let buf = "";
  let segStart = -1;
  let custom: boolean | null = null; // is the pending segment a custom property declaration? asked once per segment, at its first `{`
  const closers: string[] = []; // the open (), [] and value {} blocks: the character that closes each
  let ident = ""; // the name directly before the current character, as written (escapes undecoded)
  let quote = "";
  let truncated = false;

  const put = (s: string, at: number): void => {
    buf += s;
    if (segStart < 0 && cssTrim(s) !== "") segStart = at;
  };
  const reset = (): void => {
    buf = "";
    segStart = -1;
    custom = null;
  };
  /** The pending text ends at `;`, at `}` or at the end of the text: a declaration, or an at-rule without a block. */
  const flush = (end: number): void => {
    const part = cssTrim(buf);
    const start = segStart;
    reset();
    if (part === "") return;
    const top = stack.at(-1)?.rule;
    if (!block && part.startsWith("@")) {
      (top?.rules ?? root).push(makeRule("statement", part, src, start, end, end, end, true));
      return;
    }
    const d = declarationOf(part);
    if (d !== null) (top?.declarations ?? rootDeclarations).push(d);
  };
  const close = (end: number, eof: boolean): void => {
    flush(end);
    const f = stack.pop();
    if (f === undefined) return;
    const bodyEnd = eof ? src.length : end;
    const ruleEnd = eof ? src.length : end + 1;
    f.rule.text = src.slice(f.rule.start, ruleEnd);
    f.rule.body = src.slice(f.rule.bodyStart, bodyEnd);
    f.rule.end = ruleEnd;
    f.rule.bodyEnd = bodyEnd;
    f.rule.closed = !eof;
    (stack.at(-1)?.rule.rules ?? root).push(f.rule);
  };
  /** A `{` in the pending segment opens a block of a custom property's value (asked once per segment: the buffer grows behind the colon). */
  const isCustomValue = (): boolean => {
    if (!inDeclarations()) return false;
    if (custom === null) custom = CUSTOM_PROPERTY_START.test(cssTrimStart(buf));
    return custom;
  };
  /** Does the innermost rule hold declarations (a style rule, a step, `@font-face`, `@page` …; a group only inside a style rule)? */
  const inDeclarations = (): boolean => {
    for (let k = stack.length - 1; k >= 0; k--) {
      const kind = stack[k]?.rule.kind;
      if (kind !== "group") return kind !== "keyframes";
    }
    return false;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i] ?? "";
    const code = src.charCodeAt(i);
    if (ch === "\\") {
      const len = escapeLength(src, i, quote !== "");
      if (len === 0) { put(ch, i); ident = ""; continue; } // a backslash before a line break, outside a string: a character, no escape
      const s = src.slice(i, i + len);
      put(s, i);
      if (quote === "") ident += s;
      i += len - 1;
      continue;
    }
    if (quote !== "") { put(ch, i); if (ch === quote || isNewlineCode(code)) quote = ""; continue; }
    if (!block && stack.length === 0 && closers.length === 0 && segStart < 0) {
      const skip = cdoCdcLength(src, i);
      if (skip > 0) { put(" ", i); ident = ""; i += skip - 1; continue; }
    }
    if (ch === "/" && src[i + 1] === "*") {
      const e = src.indexOf("*/", i + 2);
      put(" ", i);
      ident = "";
      i = e < 0 ? src.length : e + 1;
      continue;
    }
    if (isNameCode(code)) { put(ch, i); ident += ch; continue; }
    const name = ident;
    ident = "";
    if (ch === '"' || ch === "'") { quote = ch; put(ch, i); continue; }
    if (ch === "(") {
      if (isUrlName(name)) {
        let j = i + 1;
        while (j < src.length && isCssSpaceCode(src.charCodeAt(j))) j++;
        if (src[j] !== '"' && src[j] !== "'") {
          // an unquoted url( is ONE token up to its `)`: no comment, string or parenthesis inside it is structure
          const end = urlTokenEnd(src, j);
          put(src.slice(i, end), i);
          i = end - 1;
          continue;
        }
      }
      closers.push(")");
      put(ch, i);
      continue;
    }
    if (ch === "[") { closers.push("]"); put(ch, i); continue; }
    if (closers.length > 0) {
      if (ch === closers.at(-1)) closers.pop();
      else if (ch === "{") closers.push("}");
      put(ch, i);
      continue;
    }
    if (ch === ";") flush(i + 1);
    else if (ch === "{" && (block || isCustomValue())) { closers.push("}"); put(ch, i); }
    else if (!block && ch === "{") {
      if (stack.length >= maxDepth) { truncated = true; break; }
      const prelude = cssTrim(buf);
      const start = segStart < 0 ? i : segStart;
      reset();
      stack.push({ rule: makeRule(kindOf(prelude, stack.at(-1)?.rule), prelude, src, start, start, i + 1, i + 1, false) });
    } else if (!block && ch === "}") close(i, false);
    else put(ch, i);
  }
  if (!truncated) flush(src.length);
  while (stack.length > 0) close(src.length, true);
  return { rules: root, declarations: rootDeclarations, truncated };
}

/** The name of an at-rule, escapes decoded, ASCII lower-cased, without `@`: `@\69mport` is `import`, as a browser reads it. */
function atName(prelude: string): string {
  let end = 1;
  while (end < prelude.length) {
    const c = prelude.charCodeAt(end);
    if (isNameCode(c)) { end++; continue; }
    if (c === 0x5c) { const len = escapeLength(prelude, end, false); if (len === 0) break; end += len; continue; }
    break;
  }
  return lowerAscii(decodeCssEscapes(prelude.slice(1, end)));
}

function kindOf(prelude: string, parent: CssRule | undefined): CssRuleKind {
  if (!prelude.startsWith("@")) return parent?.kind === "keyframes" ? "keyframe" : "style";
  const name = atName(prelude);
  if (KEYFRAMES.test(name)) return "keyframes";
  if (name === "font-face") return "font-face";
  return GROUP_AT_RULES.has(name) ? "group" : "at";
}

/** A rule as far as it is known at its start; `scan` fills `text`, `body`, `end` and `bodyEnd` when the block closes (a statement is complete at once). */
function makeRule(kind: CssRuleKind, prelude: string, src: string, start: number, end: number, bodyStart: number, bodyEnd: number, closed: boolean): CssRule {
  const isAt = prelude.startsWith("@");
  return {
    kind,
    name: isAt ? atName(prelude) : "",
    prelude,
    selectors: kind === "style" || kind === "keyframe" ? splitCssList(prelude) : [],
    declarations: [],
    rules: [],
    text: src.slice(start, end),
    body: src.slice(bodyStart, bodyEnd),
    start,
    end,
    bodyStart,
    bodyEnd,
    closed,
  };
}

/** The rules of a style sheet. Never throws; an input of any shape gives some rules or none. */
export function parseCssRules(text: string, options: CssParseOptions = {}): CssSheet {
  const { rules, truncated } = scan(text, false, Math.max(1, options.maxDepth ?? DEFAULT_MAX_DEPTH));
  return { rules, truncated };
}

/** The declarations of a block such as a `style=` attribute, in source order. Splits at `;` outside parentheses and strings, so
 *  `url(data:…;base64,…)` and quoted semicolons stay whole; a part without a name before the colon is dropped. */
export function parseCssDeclarations(block: string): CssDeclaration[] {
  return scan(block, true, DEFAULT_MAX_DEPTH).declarations;
}

/** `text` split at its top-level commas (outside strings, parentheses and brackets), each part trimmed. `""` gives `[""]`, as `a,,b` gives an empty middle part. */
export function splitCssList(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (ch === "\\") { i += Math.max(escapeLength(text, i, quote !== ""), 1) - 1; continue; }
    if (quote !== "") { if (ch === quote || isNewlineCode(text.charCodeAt(i))) quote = ""; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if ((ch === ")" || ch === "]") && depth > 0) depth--;
    else if (ch === "," && depth === 0) { out.push(cssTrim(text.slice(start, i))); start = i + 1; }
  }
  out.push(cssTrim(text.slice(start)));
  return out;
}

/** One `url(` call. */
export interface CssUrlCall {
  /** The body, decoded and trimmed as the URL parser does ({@link trimUrlLikeBrowser}); for a quoted body the string without quotes. */
  value: string;
  quoted: boolean;
  /** The call ends where CSS says it does: a quoted body at its closing quote, an unquoted one at `)`. False at the end of the text, or when a `(` comes first. */
  closed: boolean;
  /** Index of the `u` of `url(` in the text. */
  start: number;
  /** Index after the call: behind its `)`, or where the body ended when no `)` follows it. */
  end: number;
}

export interface CssUrls {
  calls: CssUrlCall[];
  /** A backslash stands outside every string: a function name may be spelled with an escape that this scan does not read as `url(`. */
  obscured: boolean;
}

function indexOfCI(text: string, needle: string, from: number): number {
  const n = needle.length;
  for (let i = from; i + n <= text.length; i++) {
    let j = 0;
    while (j < n && (text.charCodeAt(i + j) | 32) === needle.charCodeAt(j)) j++;
    if (j === n) return i;
  }
  return -1;
}

/** CSS escapes decoded: `\` + 1 to 6 hex digits (and one white space after them) is that code point, `\` + a line break is nothing, `\` + any other character is it. */
export function decodeCssEscapes(s: string): string {
  if (!s.includes("\\")) return s;
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] ?? "";
    if (ch !== "\\") { out += ch; continue; }
    const next = s[i + 1];
    if (next === undefined) { out += "�"; break; }
    let j = i + 1;
    while (j < s.length && j < i + 7 && /[0-9a-fA-F]/.test(s[j] ?? "")) j++;
    if (j > i + 1) {
      const cp = parseInt(s.slice(i + 1, j), 16);
      out += cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? "�" : String.fromCodePoint(cp);
      if (j < s.length && isCssSpaceCode(s.charCodeAt(j))) j += s[j] === "\r" && s[j + 1] === "\n" ? 2 : 1;
      i = j - 1;
    } else if (next !== "\n" && next !== "\r" && next !== "\f") { out += next; i++; }
    else i += next === "\r" && s[i + 2] === "\n" ? 2 : 1;
  }
  return out;
}

function backslashOutsideStrings(text: string): boolean {
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (quote !== "") { if (ch === "\\") i += Math.max(escapeLength(text, i, true), 1) - 1; else if (ch === quote || isNewlineCode(text.charCodeAt(i))) quote = ""; continue; }
    if (ch === "\\") return true;
    if (ch === '"' || ch === "'") quote = ch;
  }
  return false;
}

/** Every `url(` call of a value or a text, in order. Linear: a call is read up to its own end, the next one starts behind its `url(`. */
export function readCssUrls(text: string): CssUrls {
  const calls: CssUrlCall[] = [];
  for (let at = indexOfCI(text, "url(", 0); at >= 0; at = indexOfCI(text, "url(", at + 4)) {
    let from = at + 4;
    while (from < text.length && isCssSpaceCode(text.charCodeAt(from))) from++;
    const q = text[from];
    if (q === '"' || q === "'") {
      // a quoted body ends at the closing quote, whatever stands inside: `url("#a)b")` names `#a)b`; with no closing quote the string runs to the end of
      // the text, and anything behind the closing quote is ignored, as a browser does
      let close = from + 1;
      while (close < text.length && text[close] !== q && !isNewlineCode(text.charCodeAt(close))) close += text[close] === "\\" ? Math.max(escapeLength(text, close, true), 1) : 1;
      const end = Math.min(close, text.length);
      let after = Math.min(end + 1, text.length);
      while (after < text.length && isCssSpaceCode(text.charCodeAt(after))) after++;
      calls.push({ value: trimUrlLikeBrowser(decodeCssEscapes(text.slice(from + 1, end))), quoted: true, closed: text[close] === q, start: at, end: text[after] === ")" ? after + 1 : Math.min(end + 1, text.length) });
      continue;
    }
    let end = from;
    while (end < text.length && text[end] !== ")" && text[end] !== "(") end++;
    calls.push({ value: trimUrlLikeBrowser(decodeCssEscapes(text.slice(from, end))), quoted: false, closed: text[end] === ")", start: at, end: Math.min(end + 1, text.length) });
  }
  return { calls, obscured: backslashOutsideStrings(text) };
}

/** An element id read from a URL fragment: percent-decoded, or as written when that is not valid. */
export function decodeFragmentId(id: string): string {
  try { return decodeURIComponent(id); } catch { return id; }
}

/** The ids the `url(#id)` calls of `text` name. A quoted call counts closed or not, an unquoted one only when it is closed by `)`. */
export function cssFragmentIds(text: string): string[] {
  const ids: string[] = [];
  for (const c of readCssUrls(text).calls) {
    if (!c.quoted && !c.closed) continue;
    if (c.value.startsWith("#")) ids.push(decodeFragmentId(c.value.slice(1)));
  }
  return ids;
}
