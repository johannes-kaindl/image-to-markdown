// vendored from code-kit@0.149.2, src/ts/web/link-guard.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Link guard for rendered model answers: the second line of defence after `MarkdownRenderer.render`. It cuts link targets that
 *  would run or open something (`javascript:`, `data:`, `vbscript:`, `file:`, `app:`, and `obsidian:` unless the caller allows it),
 *  removes the active elements, and removes `src` / `srcset` — except for local images, when the caller allows them.
 *
 *  ── What it is for ──────────────────────────────────────────────────────────────────────
 *  `remote-resources` (and obsidian-kit's `domGuard` on top of it) neutralise what loads from far away and say so themselves:
 *  "No script defence … `javascript:` in a link … not touched". A chat window built on the kit therefore had no link protection;
 *  settings-assistant carried its own (`stripActiveContent`, `src/obsidian/dom-safety.ts`, 30 cases) and was the only one that did.
 *  This module is that function moved into the library (Welle 27; the Dach task "Linkschutz in Modellantworten"), split in two
 *  parts so that the decision can be tested without a DOM: {@link linkScheme} and {@link isSafeHref} are pure string functions,
 *  {@link neutralizeUnsafeLinksInTree} applies them to a tree.
 *
 *  ── The rules ───────────────────────────────────────────────────────────────────────────
 *  Link targets (`href` of `<a>` and `<area>`):
 *  - No scheme (a relative path, `#heading`, `?q=1`, an internal note name) → kept.
 *  - `http`, `https`, `mailto` → kept.
 *  - `obsidian:` → kept **only with `allowObsidianLinks`** (decision Johannes 2026-10-24: an answer is not trustworthy text, and any
 *    app can call `obsidian://`; a link can open another vault). Default off.
 *  - `javascript`, `data`, `vbscript`, `file`, `app` → **never**, whatever the options say, and whether or not the link is internal.
 *  - Any other scheme (`ftp:`, `tel:`, `x-foo:`) → removed, except on an internal link (below).
 *  - An **internal link** (it carries `data-href`, Obsidian's marker for a wiki link) may hold a colon in the name ("Titel: Untertitel"),
 *    so a scheme that is only a name stays; the never-schemes and `obsidian:` rule still apply to it. The `data-href` attribute itself
 *    is not touched: Obsidian navigates by it, so a removed `href` costs the hover preview at most.
 *  A removed target loses the attribute only; the link text stays.
 *
 *  Elements and sources:
 *  - {@link ACTIVE_TAGS} (`img iframe embed video audio object link style script source`, plus `base frame frameset portal fencedframe
 *    webview applet bgsound form`) and a `<meta http-equiv="refresh">` are removed with their subtree,
 *    **except** an `<img>` with `allowLocalImages` whose `src` is local (relative, `app:` or `capacitor:`; `data:` is NOT local here).
 *    A kept image keeps only `src`, `srcset` (when every candidate is local, else the attribute goes), `alt`, `title`, `width`,
 *    `height`, `class`: an `onerror` or any other attribute would run code from an element this module lets through.
 *  - **An `<svg>` stays when it is an icon (0.37.4):** every element in its subtree is one of {@link SVG_TAGS} (`svg g path circle ellipse line
 *    polyline polygon rect`). Then every element of it keeps only geometry and plain presentation attributes (event handlers, `href`,
 *    `style`, `id`, `data-*`, `clip-path`, `mask`, `filter` and anything unknown go and are reported), and `fill` / `stroke` keep only a plain
 *    colour. One element outside the list, however deep, takes the whole `<svg>` out as before. Why: before 0.37.4 every `<svg>` went, and
 *    with it the icon of an Obsidian callout and the one on the copy button of a code block (measured in Obsidian 1.14.5 by the pilot in
 *    obsidian-kit: svg 1 → 0 on both). A shape-only `<svg>` loads nothing and runs nothing once its attributes are plain.
 *  - `src` and `srcset` are removed from every other element.
 *  - **More than `maxAttributes` attributes on one element (default 1 000, `DEFAULT_MAX_ATTRIBUTES`; Welle 40):** the element goes with its
 *    subtree, one report `{ tag, attr: "", ref: "more than 1000 attributes" }`, and NONE of its attributes is read — asked with
 *    `attributes.length` before any other look. A shape over the limit takes its whole `<svg>`. Reading is quadratic in Chromium: the pass
 *    took 2.8 to 10 s for 50 000 attributes on one element (`npm run check:attribute-flood-chromium`). What still has to be taken off
 *    (a root without a parent, which cannot leave; the loading attributes of an element that leaves a live tree) goes BY NAME
 *    (`leave-tree` `defuseAndDrop`: `getAttributeNames`, the acting names): **every other attribute of such a
 *    root stays on it as data** (limit 7).
 *  - **Welle 33 (Opus review, measured in Chromium 148 and 153 by `scripts/link-guard-chromium.mjs`):** every `on*` attribute goes from
 *    every element (a handler on an allowed link ran on the click, `ontoggle`, `onfocus` with `autofocus`, `onanimationstart` ran without
 *    one); `ping` goes from every element (a click on an allowed link sent a POST to a second address), and so does `attributionsrc` (its sibling for attribution reporting); `formaction` goes unless
 *    {@link isSafeHref} accepts it (same rule as an `href`, `obsidian:` behind the switch); `form` is an active tag, so its `action` and the
 *    submit it would do are gone with it. An element that is removed as a whole is stripped of `on*`, `content` and `http-equiv` first
 *    (`defuse`), together with the loading attributes.
 *  - **Second review (N-A, N-B):** attributes that name an element of the HOST page by id go from every element: `form` (a button of the
 *    answer would send a form of the page, with its fields, to an allowed `formaction`), `commandfor`, `command`, `popovertarget`,
 *    `popovertargetaction` (they open a dialog or popover of the page), `interestfor` (hover alone opens a popover of the page; Welle 41),
 *    `for` from `<label>` (it toggles a control of the page)
 *    and `accesskey` (a rendered answer needs no shortcut; a duplicate after the host element takes the host's shortcut). No
 *    code runs through them; they act on the page's own elements, which the answer must not be able to reach.
 *  - A remote image never stays, with or without the option: that is `remote-resources`' job on top, this pass does not load anything
 *    from far away either way.
 *  - **A frame in the live document leaves later (`web/leave-tree`, measured in Obsidian 1.15.1):** an element that goes and is,
 *    or holds, an `iframe`, `frame`, `object` or `embed` is cut down in the task of the pass to the frame owners and the elements on the way to them
 *    (no attribute, no text, no other node: a `<style>` in it would keep its rules otherwise, 0.72.1), gets `hidden`, and is removed by
 *    `deferRemoval` (default `setTimeout` of its window after `FRAME_REMOVAL_DELAY_MS`, 250 ms); removing it in the task of its insertion
 *    made Obsidian's main process throw, and one task later still did in 1 of 21 starts. It is reported once, in the pass that met it first — `remote-resources` shares the mark, so the same frame is not reported
 *    twice — and a later pass skips it. In an inert document and in a tree that is not attached nothing changes: the element leaves at once.
 *
 *  - **A field cannot cover what the pass reads (Welle 44):** `<form><input name="localName">` (also `parentNode`, `nodeType`, `children`, `getAttribute`,
 *    `querySelectorAll`, `removeAttributeNode` …) and `<img name="createTextNode">` / `<form name="defaultView">` in the live document replace those properties,
 *    and the pass used to throw in the middle of the tree, with the `javascript:` link and the remote image behind it unseen. Every read goes through
 *    `leave-tree` `domGet` / `domCall`, which look the property up on the prototype (measured in Chromium 159, `npm run check:link-guard-chromium`, cases `clobber-…`).
 *
 *  - **An image with a name and an id leaves the tree while it is reduced (Welle 45).** Chromium 159 keeps the `id` entry of `document` when the
 *    `id` or the `name` of an `<img>` in the tree changes, in either order (`<img id="defaultView" name="x">`), and the stale entry makes every
 *    later pass read that name the slow way (0.4 MB of removals: 5 to 8 s instead of 0.2 s). So `allowLocalImages` takes such an image out,
 *    removes the attributes and puts it back at the same place, in the task of the pass. A focused image stays in place and leaves the entry.
 *
 *  ── Scheme detection ────────────────────────────────────────────────────────────────────
 *  The browser drops tabs, newlines and leading control characters before it reads a scheme, and a renderer may add more. So {@link linkScheme}
 *  ignores every control character and space (`<= U+0020`, `U+007F..U+009F`), the Unicode blanks (`U+00A0`, `U+1680`, `U+2000..U+200A`,
 *  `U+202F`, `U+205F`, `U+3000`; markdown-it trims them from a destination), the zero-width characters `U+200B..U+200F`, the line and
 *  paragraph separators and the byte order mark anywhere in the value, compares without regard to case, and reads the scheme from what is
 *  left. That is stricter than the browser (`java` + U+200B + `script:` is no scheme to a browser, it is one here) on purpose: the cost of a
 *  false alarm is a link without target. **Percent-encoding is not decoded**: `%6Aavascript:` is a relative path to every browser, so it
 *  has no scheme here either. The input is an attribute VALUE, i.e. the parser has already decoded character references.
 *
 *  ── Limits ──────────────────────────────────────────────────────────────────────────────
 *  (1) Only `href` of `<a>` / `<area>` and `formaction` are link targets here; MathML `href` is not touched (Chromium does not know it:
 *  measured, no effect without the guard either). Until Welle 33 `<form action>`, `formaction`, `<a ping>` and the event handlers of
 *  every element but a kept `<img>` were not touched either, and the review measured all of them as live in Chromium (rules above);
 *  the sentence below about the renderer is from before. **Measured 2026-10-25
 *  (kitok2-w27, Obsidian 1.14.5, pilot `pilot/link-schutz.ts` of obsidian-kit, point P11, 13 of 13 points green, no click): none of the five
 *  carriers (`form action`, `formaction`, `<a ping>`, MathML `href`, `onclick` on a `<p>`) is left in the DOM after `MarkdownRenderer.render`
 *  and this guard.** Which of the two removes them is not recorded: the pilot prints the column "without the guard" on the console and does
 *  not store it, so this comment does not claim that the renderer does it alone. (1b) **`data-href` is read from the tree and may come from the answer.** The internal-link exception (a
 *  colon in a note name is no scheme) therefore also lets a forged `<a data-href=… href="ms-excel:…">` keep a scheme that is not on the
 *  never-list; it takes a click. **Measured 2026-10-25 (kitok2-w27, Obsidian 1.14.5): the exception cannot be narrowed.** The renderer writes the wiki link
 *  `[[ms-excel:foo]]` in the same attribute form as a forged `<a data-href="ms-excel:foo" href="ms-excel:foo">` (`class="internal-link"`, `data-href` equal to
 *  `href`), and it is plain Markdown that passes any regex layer, so no test tells the two apart; a click on an `internal-link` is a note link in Obsidian, not a
 *  protocol handler. Only a path without that layer (`raw`) lets the forged `<a>` reach a click handler. The exception stays (Master, 2026-10-25).
 *  (2) Shadow roots are not entered (do not parse with `setHTMLUnsafe`, see `remote-resources`); `template.content` is. **Measured
 *  (U6): a renderer that attaches an open shadow root holding `<a href="javascript:…">` or an `<img>` gets both through in every
 *  arm, inert included; nothing in this module can see into it.** (3) Run it on an inert tree or before the nodes go live: removing an attribute from a tree that is already
 *  attached cannot call off a fetch that the browser scheduled when the attribute was set; this pass removes the loading attributes
 *  before it removes an element (as `remote-resources` does), which is all it can do. **What that leaves, measured (Chromium 148 and 153,
 *  headless, no sanitizer in front; the review lab with 124 probes, `scripts/link-guard-chromium.mjs` repeats 36 of them): in a live tree, whether the pass runs in the same task as the
 *  insertion (`sync`) or in a `MutationObserver` callback (`observer`), these still act, because the browser starts them while the
 *  element is inserted: (a) the handler of `<iframe onload>` and `<object onerror>` (the event is queued at insertion; the other
 *  handlers, `<style onload>` and `<video><source onerror>` included, are held by the strip); (b) a `<meta http-equiv="refresh">`
 *  redirect of the main frame (planned at insertion, also with `content` and `http-equiv` taken off first and the element removed,
 *  also after a delay of one second); (c) the request of `<link rel="stylesheet|preload|modulepreload">`, `<style>@import`,
 *  `<object data>`, `<embed src>` (both with `type="image/gif"` only up to Chromium 153; 159 holds them, `object` without a `type` still
 *  leaks) and SVG `feImage` (observer and sync), and of `<img src|srcset>`, `<source srcset>`,
 *  `<video poster>`, `<input type=image>` and SVG `<image>` (observer only; sync holds). Only the inert way (a `<template>` or a
 *  document without a browsing context, both passes, then adopt) holds all of them. A consumer that renders into the live document
 *  and cannot parse inert must have a sanitizer in front (Obsidian's removes these; this module did not measure it) or accept them.
 *  The earlier sentence "no `img`, `source`/`picture`, `srcset`, `iframe`, `link`, `object` or `embed` any more" holds for the DOM that
 *  is left, not for the requests that were made on the way. (4) The renderer run is one measurement, not a
 *  guarantee: the pilot ran `MarkdownRenderer.render` plus this guard in Obsidian 1.14.5 (points P11 and P12, the carriers above and the
 *  `<svg>` cases), once, without a click. Not measured: other Obsidian versions, and the path without the regex layer in front (`raw` /
 *  `renderMarkdownGuarded`, where limit (1b) stays). The cascade after the renderer is the consumer's to test (Fake DOM sees no cascade).
 *  (5) **After the deadline, outside this module's reach (U7):** an observer that is disconnected after a deadline (obsidian-kit
 *  `renderMarkdownGuarded`) does not see what the renderer or a post-processor inserts or sets later; a link set to `javascript:` 500 ms
 *  after the start is live. A pass is a snapshot; keep the observer on if later changes are expected. (6) **The tree depth (U8):** the pass
 *  is linear (a full pass over 64 000 elements: 0.1 to 0.4 s); the incremental walk of obsidian-kit `passRecords` is quadratic in the
 *  depth, which an HTML parser does not reach and a DOM built through the API does (see `docs/internal/link-guard-review.md`).
 *  (7) An element over `maxAttributes` that cannot leave (a root without a parent) keeps the attributes whose names do not act (`data-*`, `id`,
 *  `class`, unknown names without the `on` prefix, a prefixed spelling of a name that is not XLink's). With more acting names than
 *  `MAX_NAMED_REMOVALS` (that many `on…` names, which an answer can write, or a tree built through the DOM API or XML) such a root throws:
 *  hidden and emptied, **and after a throw the tree is to be discarded.** Only a root without a parent throws (`parentNode`, so a child of a
 *  fragment, of `template` content or of a shadow root has one): any other element in that state is defused as far as the bound goes, its
 *  subtree before it, leaves through `leaveTree` (hidden; empty when it goes at once, a bare skeleton when it waits for a frame, which may
 *  keep `on…` names the browser takes for no event), is reported once, and the pass goes on. *
 *  Origin: settings-assistant `src/obsidian/dom-safety.ts` (`stripActiveContent`, `schemeOf`), n = 1; Welle 27. **Behaviour that differs
 *  from the source:** `file:` and `app:` targets are refused on an internal link too (the source kept them with `data-href`);
 *  `obsidian:` is refused unless allowed, with `data-href` too (the source kept it, and noted "not recommended"); `<area>` is checked
 *  like `<a>`; the root element itself is looked at; the list of active tags is longer (`base`, `frame`, `frameset`, `portal`, `fencedframe`, `webview`, `applet`,
 *  `bgsound`) and a `<meta http-equiv="refresh">` goes; `U+200E`, `U+200F`, `U+2028`, `U+2029` count as ignorable; a kept image is
 *  reduced to the attribute list above.
 *
 *  ── Vendoring ───────────────────────────────────────────────────────────────────────────
 *  Imports `./leave-tree` (vendor it with this file) and `../pure/safe-markdown`, like `remote-resources`. A consumer that flattens `pure/` and `web/` into one
 *  directory rewrites the import in its kit-sync config: `rewrite: [["../pure/", "./"]]`. */

import { DEFAULT_MAX_ATTRIBUTES, isLocalRef, localPrefixTest } from "./safe-markdown";
import { PAGE_REFERENCES, attrOf, attrsOf, defuseAndDrop, domCall, domGet, dropAttr, emptiedForObjects, DEFAULT_MAX_LIVE_OBJECTS, hasAttr, kidsOf, nodeTypeOf, parentOf, stillLeaving, tagOf, tooManyAttributes, type DeferRemoval } from "./leave-tree";

/** Elements that run, embed, draw or redirect something: removed with their subtree. The ten of the eleven settings-assistant used that stay on the list (`img iframe embed
 *  video audio object link style script source`; its eleventh, `svg`, is judged by {@link SVG_TAGS} since 0.37.4), plus the document-level ones `remote-resources` removes too (`base` would send every
 *  relative target elsewhere; `frame`, `frameset`, `portal`, `fencedframe`, `webview`, `applet`, `bgsound` embed a document or a plug-in).
 *  A `<meta http-equiv="refresh">` goes as well (it navigates), checked in the walk: another `<meta>` stays. */
export const ACTIVE_TAGS: ReadonlySet<string> = new Set([
  "img", "iframe", "embed", "video", "audio", "object", "link", "style", "script", "source",
  "base", "frame", "frameset", "portal", "fencedframe", "webview", "applet", "bgsound", "form",
]);

/** The only elements an `<svg>` may hold and still stay (0.37.4): shapes, nothing that loads, runs, styles, animates, references or
 *  embeds. This is the markup of Obsidian's lucide icons (callout icon, copy button of a code block). Closed on purpose: a list of the
 *  bad ones (`script use foreignObject image a animate set`) misses `feImage`, `discard`, `mpath`, the next one a spec adds. */
export const SVG_TAGS: ReadonlySet<string> = new Set(["svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect"]);
/** The attributes (lower case) an `<svg>` and its shapes keep: geometry and plain presentation. No `style`, no `id`, no `href`, no
 *  `on*`, no `clip-path` / `mask` / `filter` (they take a `url(…)`), no `data-*`. */
const SVG_ATTRS: ReadonlySet<string> = new Set([
  "xmlns", "width", "height", "viewbox", "preserveaspectratio", "class", "transform", "aria-hidden", "role", "focusable",
  "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset",
  "fill-rule", "clip-rule", "fill-opacity", "stroke-opacity", "opacity",
  "d", "points", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2",
]);
/** What `fill` and `stroke` may be: a colour word, a hex colour, `rgb()` / `hsl()` of numbers. Not `url(…)` in any spelling (a CSS escape
 *  such as `\75rl(` is no letter here), not `var()`. */
const PLAIN_PAINT = /^(?:[a-z]+|#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([0-9 ,.%/]*\))$/i;

/** Targets a link may keep without a switch. */
const SAFE_SCHEMES: ReadonlySet<string> = new Set(["http", "https", "mailto"]);
/** Targets no switch lets through, on any link. */
const NEVER_SCHEMES: ReadonlySet<string> = new Set(["javascript", "data", "vbscript", "file", "app"]);
/** Schemes that count as local for an image the caller allows: the app's own resource scheme and the iOS Capacitor one. */
const LOCAL_IMAGE_SCHEMES: readonly string[] = ["app", "capacitor"];
/** What the strip takes off an element that leaves, by lower-case local name. {@link PAGE_REFERENCES} go from every element; `for` is
 *  removed from `<label>` only in the walk (it toggles a control of the page; on `<output>` it lists ids and acts on nothing). */
const stripsOnLeave = (n: string): boolean => n === "src" || n === "srcset" || n === "data" || n === "poster" || n === "href" || n === "srcdoc" || n === "attributionsrc" || n.startsWith("on") || n === "content" || n === "http-equiv" || PAGE_REFERENCES.has(n);
/** What a kept `<img>` may still carry. */
const IMG_KEEP_ATTRS: ReadonlySet<string> = new Set(["src", "srcset", "alt", "title", "width", "height", "class"]);
const REF_CAP = 500;

export interface LinkGuardOptions {
  /** Keep `obsidian://` link targets. Default off: an answer should not be able to run an Obsidian action (open another vault). */
  allowObsidianLinks?: boolean | undefined;
  /** Keep `<img>` elements whose `src` is local (relative, `app:`, `capacitor:`). Default off: a chat has no reason to load files. */
  allowLocalImages?: boolean | undefined;
  /** With `allowLocalImages`: folders of the app itself whose address has a network scheme, as in `RemoteResourcesOptions.localPrefixes`
   *  (`web/remote-resources`). Android needs it for vault images. Links are not affected. Default none. */
  localPrefixes?: readonly string[] | undefined;
  /** An element with more attributes than this is removed with its subtree without being read (reading them is quadratic in Chromium).
   *  Default {@link DEFAULT_MAX_ATTRIBUTES} (1 000); `Infinity` switches the check off and gives the quadratic time back. */
  maxAttributes?: number | undefined;
  /** A root in a live document with more `<object>` elements than this is emptied in one step, reported once (taking them one by one is quadratic in
   *  Chromium; `leave-tree` limit 8). Default {@link DEFAULT_MAX_LIVE_OBJECTS} (1 000); `Infinity` switches the check off. */
  maxObjects?: number | undefined;
  /** Who runs the removal of an element that holds a frame in the live document (`web/leave-tree`). Default:
   *  `setTimeout(remove, FRAME_REMOVAL_DELAY_MS)` of the element's window. */
  deferRemoval?: DeferRemoval | undefined;
}

export interface IsSafeHrefOptions {
  /** `obsidian:` is allowed. Default `false`. */
  allowObsidianLinks?: boolean | undefined;
  /** The link is an internal (wiki) link: its target is a note name, not a URL, so a colon in it is no scheme. Default `false`. */
  internal?: boolean | undefined;
}

/** What the pass took out. `attr` is the attribute name as written, or `""` when the whole element went. Same shape as the report of
 *  `neutralizeRemoteResourcesInTree`. */
export interface RemovedLink {
  tag: string;
  attr: string;
  ref: string;
}

/** Characters the browser drops or ignores around and inside a URL, plus the invisible ones a renderer may let through. */
function isIgnored(n: number): boolean {
  return n <= 0x20 || (n >= 0x7f && n <= 0xa0) || n === 0x1680 || (n >= 0x2000 && n <= 0x200f) || n === 0x2028 || n === 0x2029
    || n === 0x202f || n === 0x205f || n === 0x3000 || n === 0xfeff;
}

/** The scheme of a link target as a browser would read it, lower case, or `null` when there is none (a relative target).
 *  Ignorable characters anywhere in the value are skipped first; see the module header. `javascript:alert(1)` → `"javascript"`,
 *  `"\tJaVa\nScRiPt:x"` → `"javascript"`, `"#h"` → `null`, `"%6Aavascript:x"` → `null`. */
export function linkScheme(href: string): string | null {
  let clean = "";
  for (let i = 0; i < href.length; i++) {
    if (!isIgnored(href.charCodeAt(i))) clean += href.charAt(i);
  }
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(clean);
  return m?.[1] !== undefined ? m[1].toLowerCase() : null;
}

/** May a link keep this target? The decision for one `href`, without a DOM; the rules are in the module header. */
export function isSafeHref(href: string, opts: IsSafeHrefOptions = {}): boolean {
  const scheme = linkScheme(href);
  if (scheme === null) return true;
  if (scheme === "obsidian") return opts.allowObsidianLinks === true;
  if (NEVER_SCHEMES.has(scheme)) return false;
  if (opts.internal === true) return true;
  return SAFE_SCHEMES.has(scheme);
}

const cap = (s: string): string => (s.length > REF_CAP ? `${s.slice(0, REF_CAP)}…` : s);

/** Walks `root` (an element, a fragment or a document) and applies the rules of the module header. `removed` lists everything taken
 *  out, in document order; an element removed as a whole is reported once, not once per descendant. Iterative, linear in the number
 *  of elements and attributes. */
export function neutralizeUnsafeLinksInTree(root: ParentNode, opts: LinkGuardOptions = {}): { removed: RemovedLink[] } {
  const removed: RemovedLink[] = [];
  const maxAttributes = opts.maxAttributes ?? DEFAULT_MAX_ATTRIBUTES;
  const overRef = `more than ${String(maxAttributes)} attributes`;
  const report = (tag: string, attr: string, ref: string): void => { removed.push({ tag, attr, ref: cap(ref) }); };
  const inPrefix = localPrefixTest(opts.localPrefixes ?? []);
  const localImage = (value: string): boolean => isLocalRef(value, false, false, LOCAL_IMAGE_SCHEMES) || inPrefix(value);

  /** Takes `el` out of the tree — later when it holds a frame in the live document — with the attributes that load or navigate taken off it
   *  and its subtree BEFORE it leaves (see limit 3); a root without a parent is emptied instead (`leave-tree` `defuseAndDrop`). */
  const dropElement = (el: Element, tag: string, ref: string): void => {
    defuseAndDrop(el, {
      strip: (node) => { for (const a of attrsOf(node)) if (stripsOnLeave(a.localName.toLowerCase())) dropAttr(node, a); },
      maxAttributes, deferRemoval: opts.deferRemoval,
    });
    report(tag, "", ref);
  };

  /** A local `<img>` the caller allowed: reduced to the attribute list, `srcset` kept only when every candidate is local. */
  const reduceImage = (el: Element, tag: string): void => {
    // `name` and `id` go off an `<img>` that is out of its tree (see "An image with a name and an id"). A focused one stays: taking it out
    // would fire `focusout` at ancestors.
    const named = hasAttr(el, "name") && hasAttr(el, "id") && domGet<Element | null>(domGet<Document>(el, "ownerDocument"), "activeElement") !== el;
    const parent = named ? parentOf(el) : null;
    const next = parent === null ? null : domGet<Node | null>(el, "nextSibling");
    if (parent !== null) domCall(parent, "removeChild", el);
    for (const a of attrsOf(el)) {
      const n = a.name.toLowerCase();
      if (!IMG_KEEP_ATTRS.has(n)) { dropAttr(el, a); report(tag, a.name, a.value); continue; }
      if (n === "srcset" && a.value.split(/[\s,]+/).some((t) => t !== "" && !localImage(t))) { dropAttr(el, a); report(tag, a.name, a.value); }
    }
    if (parent !== null) domCall(parent, "insertBefore", el, next);
  };

  /** An `<svg>` whose whole subtree is shapes stays, reduced to plain attributes; any other element in it takes the whole `<svg>` out.
   *  Returns true: the subtree is handled here, in one pass, so a deep chain of nested `<svg>` is not walked again for each level. */
  const inspectSvg = (el: Element): boolean => {
    // an explicit stack, in document order: `querySelectorAll("*")` recurses in some DOMs and a hostile answer can nest deep
    const all: Element[] = [];
    const todo: Element[] = [el];
    for (let e = todo.pop(); e; e = todo.pop()) {
      if (tooManyAttributes(e, maxAttributes)) { dropElement(el, "svg", overRef); return true; }
      if (!SVG_TAGS.has(tagOf(e))) {
        dropElement(el, "svg", attrOf(el, "src") ?? attrOf(el, "href") ?? attrOf(el, "data") ?? "");
        return true;
      }
      all.push(e);
      const kids = kidsOf(e);
      for (let i = kids.length - 1; i >= 0; i--) { const kid = kids[i]; if (kid) todo.push(kid); }
    }
    for (const e of all) {
      for (const a of attrsOf(e)) {
        const n = a.name.toLowerCase();
        if (SVG_ATTRS.has(n) && ((n !== "fill" && n !== "stroke") || PLAIN_PAINT.test(a.value))) continue;
        dropAttr(e, a);
        report(tagOf(e), a.name, a.value);
      }
    }
    return true;
  };

  /** Returns true when `el` is gone (its descendants are not visited). */
  const inspect = (el: Element): boolean => {
    if (stillLeaving(el)) return true;   // waits for its deferred removal: reported already, bare, not walked
    const tag = tagOf(el);
    if (tooManyAttributes(el, maxAttributes)) { dropElement(el, tag, overRef); return true; }   // before ANY attribute is read
    if (tag === "svg") return inspectSvg(el);
    if (ACTIVE_TAGS.has(tag)) {
      if (tag === "img" && opts.allowLocalImages === true) {
        const src = attrOf(el, "src");
        if (src !== null && localImage(src)) { reduceImage(el, tag); return false; }
        dropElement(el, tag, src ?? "");
        return true;
      }
      dropElement(el, tag, attrOf(el, "src") ?? attrOf(el, "href") ?? attrOf(el, "data") ?? "");
      return true;
    }
    if (tag === "meta" && /refresh/i.test(attrOf(el, "http-equiv") ?? "")) {
      dropElement(el, tag, attrOf(el, "content") ?? "");
      return true;
    }
    for (const a of attrsOf(el)) {
      const n = a.localName.toLowerCase();
      if (n === "src" || n === "srcset" || n === "ping" || n === "attributionsrc" || n.startsWith("on") || PAGE_REFERENCES.has(n) || (n === "for" && tag === "label")) { dropAttr(el, a); report(tag, a.name, a.value); continue; }
      if (n === "formaction" && !isSafeHref(a.value, { allowObsidianLinks: opts.allowObsidianLinks === true })) { dropAttr(el, a); report(tag, a.name, a.value); continue; }
      if (n === "href" && (tag === "a" || tag === "area")
        && !isSafeHref(a.value, { allowObsidianLinks: opts.allowObsidianLinks === true, internal: hasAttr(el, "data-href") })) {
        dropAttr(el, a);
        report(tag, a.name, a.value);
      }
    }
    return false;
  };

  const maxObjects = opts.maxObjects ?? DEFAULT_MAX_LIVE_OBJECTS;
  if (emptiedForObjects(root, maxObjects)) { report("object", "", `more than ${String(maxObjects)} <object> elements in a live tree, all content removed`); return { removed }; }

  const stack: Element[] = [];
  const pushChildren = (parent: ParentNode): void => {
    const kids = kidsOf(parent);
    for (let i = kids.length - 1; i >= 0; i--) {
      const kid = kids[i];
      if (kid) stack.push(kid);
    }
  };

  if (nodeTypeOf(root) === 1) stack.push(root as Element);
  else pushChildren(root);

  for (let el = stack.pop(); el; el = stack.pop()) {
    if (inspect(el)) continue;
    pushChildren(el);
    const content = tagOf(el) === "template" ? domGet<ParentNode | undefined>(el, "content") : undefined;
    if (content) pushChildren(content);
  }
  return { removed };
}
