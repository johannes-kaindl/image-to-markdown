// vendored from code-kit@0.149.2, src/ts/web/remote-resources.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Removes every resource from a DOM subtree that the browser would load without a click and that is not
 *  on the positive list. The tree-shaped sibling of `neutralizeRemoteResources` in `pure/safe-markdown`
 *  (the regex pass over Markdown text), and the reason it exists: that pass is a partial protection by
 *  construction. Markdown and HTML have more spellings than a block list holds (entities, escapes,
 *  reference definitions, containers, open quotes), and each hardening round of 0.15.1 to 0.15.5 was
 *  followed by a review that found new bypasses. A DOM has no spellings left — the parser has already
 *  decided what an element, an attribute and a value are — so this pass classifies the OUTCOME.
 *
 *  ── The contract the caller must keep ───────────────────────────────────────────────────
 *  **Run it on an inert tree, before the tree is attached to the page.** An `<img>` starts to load as
 *  soon as it exists in a document that has a browsing context, attached or not. Parse into a document
 *  that has none (`new DOMParser().parseFromString(…)`, `document.implementation.createHTMLDocument()`,
 *  or the `content` of a `<template>`), run the pass, then adopt the nodes.
 *
 *  **If the tree has to be in the live document already** (a renderer such as Mermaid needs layout and cannot render
 *  in an inert one), the pass is a race against the browser, and WHERE it runs decides the outcome. Measured in Chrome 154
 *  with a logging server, 12 repetitions per form (`<img src>`, `<img srcset>`, `<video poster>`, `<iframe src>`):
 *  - **Synchronously in the same task as the insertion, before the next microtask checkpoint:** images are called
 *    off — `<img src>` and `<img srcset>` 0 of 12 requests with the pass, 12 of 12 without its strip-before-remove step
 *    (`<video poster>` made no request in either build). An `<iframe>` still navigates when it is inserted into an attached
 *    tree (12 of 12 in both); on a tree that is NOT attached yet it does not (0 of 12).
 *  - **In a `MutationObserver` callback (a microtask) after `innerHTML` on an attached element, the outcome for `<img>`
 *    depends on the engine — two measurements disagree and the cause is not known:**
 *    - Chrome 154 headless (kitcc-w16, 15 repetitions): too late, the fetch is already issued — 15 of 15 requests with the
 *      pass, 15 of 15 without the strip. Stripping first lowered the count in some shapes (strip then remove: 3 of 12
 *      against 12 of 12 for remove alone) and not in others.
 *    - Obsidian 1.14.4, Chromium 142 (kitok-w16, second instance, visible window, 12 repetitions per arm, a unique URL per
 *      run, counted at the server): no guard 12 of 12; in the observer replace only 12 of 12, strip `src` then replace
 *      0 of 12, strip `src` only 0 of 12; synchronously strip and replace 0 of 12, synchronously replace only 12 of 12.
 *    What loads while styles are computed or while an element is created (a `style` attribute, SVG paint, `background`,
 *    `poster`, `feImage`) escaped the observer in Obsidian anyway: 66 of 402 cases.
 *  - A tree built in the live document but never attached still fetches its images (12 of 12), only its frames wait.
 *  So: parse inert; failing that, run the pass in the same task as the insertion and on a tree that is not attached; a
 *  `MutationObserver` is a net for what slipped through, not a boundary — for styles and paint in every engine measured,
 *  for `<img>` at least in Chrome 154.
 *
 *  **Because of that race, the pass strips before it removes:** before an element is removed or replaced it takes every
 *  attribute this module knows as loading (`src`, `srcset`, `imagesrcset`, `href`, `xlink:href`, `poster`, `data`,
 *  `background`, `lowsrc`, `dynsrc`, `srcdoc`) off the element AND off its whole subtree, local ones included, whatever
 *  the element kind (a removed `<object>`, `<picture>` or `<svg>` carries its loading children with it). The pass itself uses
 *  `root.ownerDocument` and `nodeType` / `localName` (no `instanceof`, no global `document`), so it works
 *  on nodes of such a document and on nodes from another realm (an iframe, a pop-out window). **Every read of a node goes through `leave-tree`
 *  `domGet` / `domCall` (Welle 44):** a `<form>` with a field named `localName`, `parentNode`, `children`, `getAttribute` … or an `<img name="createTextNode">` in the
 *  live document covers that property, and the pass used to throw in the middle of the tree and leave everything behind it unseen (header of `leave-tree`).
 *
 *  ── A frame leaves later ────────────────────────────────────────────────────────────────
 *  An element that goes and is, or holds, an `iframe`, `frame`, `object` or `embed` is NOT removed in the task of the pass when it
 *  sits in the live document (`web/leave-tree`). Measured in Obsidian 1.15.1 (obsidian-kit, Welle 34): an `<iframe>` with an `app:`,
 *  a relative or a `file:` target that was inserted and removed in one task made Obsidian's main process throw (its `onBeforeRequest`
 *  reads `details.frame.origin` of a frame that is gone) and show a modal error box. Such an element is cut down to a skeleton at once:
 *  only the frame owners below it and the elements on the way to them stay, without any attribute; every other node of its subtree
 *  (a `<style>` with its rules, text, a sibling of the frame) leaves in the task of the pass (since 0.72.1). It gets `hidden`, and its removal goes to `deferRemoval` (default: `setTimeout` of its window after
 *  `FRAME_REMOVAL_DELAY_MS`, 250 ms; one task later still lost the race in 1 of 21 starts, see `leave-tree`).
 *  It is reported in `removed` in the pass that met it, once; a later pass (this one or `link-guard`) skips it. So after the pass a
 *  bare, hidden skeleton is still in the tree for that long — `querySelector("iframe")` finds it, nothing on it loads or styles. Nothing
 *  changes on the inert way and for a tree that is not attached: the element leaves at once.
 *
 *  ── What it removes ─────────────────────────────────────────────────────────────────────
 *  One classification with the regex pass: {@link isLocalRef} and the attribute tables are exported from
 *  `pure/safe-markdown` and imported here, not copied. A source is local when it is relative, a
 *  `#fragment`, or has one of `localSchemes` (default `app`, `data`, `capacitor`).
 *  - `src`, `poster`, `data`, `background`, `lowsrc`, `dynsrc` and the candidates of `srcset` /
 *    `imagesrcset` with a non-local value. An `<img>` that loses its source is REPLACED by the text
 *    `<alt> (<url>)`, as in the regex version, so nothing disappears silently; inside SVG (where text
 *    does not render) and for every other element the attribute is removed.
 *  - `href` by local name (`attr.localName === "href"`, so `xlink:href` and any prefix), also the literal
 *    `xlink:href` of an HTML element, on every element except `<a>` and `<area>` (SVG `<image>`, `<use>`,
 *    `<feImage>`, gradients, `<textPath>`, `<filter>`, `<mpath>` load without a click).
 *  - Document tags, UNCONDITIONALLY: `iframe`, `frame`, `frameset`, `object`, `embed`, `applet`, `script`,
 *    `link`, `base`, `portal`, `fencedframe`, `bgsound`, `webview` (Electron's guest view; Obsidian's windows enable it, so a `<webview>`
 *    is not a harmless unknown tag there) and `<meta http-equiv="refresh">`. Not by their
 *    source: `<iframe srcdoc>` has none, and a local frame can still run a document.
 *  - CSS, fail closed and blunt — the whole attribute or element goes, nothing is repaired and nothing is
 *    judged by its target: a `style` attribute, an SVG presentation attribute (`fill`, `stroke`, `filter`, `mask`,
 *    `clip-path`, `marker-*`, `cursor`, …) or a `<style>` element is removed as soon as its value, after escapes are
 *    resolved, contains `url(`, `src(`, `image-set(`, `image(`, `cross-fade(`, `attr(`, `@import`, `@function`, a
 *    backslash or a comment — local or remote alike (`cssLoadsRemote`). The one exception is the exact value
 *    `url(#id)` (Mermaid's markers and filters). **The price, on purpose:** a background image, a font or an
 *    `@import` that model output or a deck sets through CSS disappears even when it points at a vault file; an image
 *    belongs in an `<img>`. Why not judge the target: CSS was read as text (bypassed 43 times with real requests in
 *    Chromium), then by a hand-written token scanner (bypassed once more, by `@function --f(){result:"https://…"}`,
 *    whose string never stands at the call site) — a reader of CSS is always one feature behind CSS. For a `<style>`
 *    element the direct text nodes (what the browser uses) are scanned; a `<style>` that holds ELEMENTS (SVG only)
 *    goes unread. ANY other attribute with a `url(` / `src(` / `image-set(` / `@import` goes too (SMIL `to`, `from`,
 *    `values`, `by`, custom ones).
 *  - `attributionsrc`, from every element, whatever its value: it sends an attribution-reporting request. `usemap` and `name` STAY,
 *    on purpose, although an element over the attribute limit loses them: `usemap` follows an `<area>` of the host page only on a click
 *    (measured in Chromium 159: the click on an answer image reached the host area) and `link-guard` takes it off with the `<img>`;
 *    `name` loads nothing, and covering a `document` property by it is what `id` does too, which has to stay (`url(#marker)`).
 *  - SMIL: `<set>` / `<animate>` with `attributeName` `href`, `xlink:href` or `src` — they would set the
 *    target AFTER this pass has run.
 *  - `interestfor`, from every element, whatever its value (Welle 41): not a load, but it opens a popover of the HOST page on hover alone.
 *    The other page references (`popovertarget`, `commandfor`, `form`) need a click and stay here; `link-guard` takes them off.
 *  - `template.content` is walked as well, nested.
 *  What stays: relative, `#fragment`, `app:`, `data:` and `capacitor:` sources in non-document tags (HTML attributes, not
 *  CSS), and `url(#marker)` references (Mermaid emits `url(#arrowhead)`, `url(#<id>-pointEnd)`; its `xmlns` /
 *  `xmlns:xlink` values are `http://` namespace names and are no sources).
 *
 *  - **More than `maxAttributes` attributes on one element (default 1 000; Welle 40):** the element goes with its subtree, one report
 *    `{ tag, attr: "", ref: "more than 1000 attributes" }`, and NONE of its attributes is read (`attributes.length` is asked first;
 *    reading is quadratic in Chromium: 3.8 to 14 s for 50 000 attributes). What still has to be taken off — a root without a parent, an
 *    element leaving a live tree — goes BY NAME (`leave-tree` `defuseAndDrop`, `actsByName`): **every other
 *    attribute of a rootless element stays on it as data**; an `id`, a `class` or a `data-*` is no load. More than `MAX_NAMED_REMOVALS`
 *    acting names (that many `on…` names, or a tree built through the DOM API or XML) throw **on a root without a parent only** (**after a
 *    throw the tree is to be discarded**); an element with a parent leaves through `leaveTree` and the pass goes on.
 *
 *  ── Limits ──────────────────────────────────────────────────────────────────────────────
 *  (1) **A clickable link stays** (`<a href>`, `<area href>`, SVG `<a>`): it loads nothing without a
 *  click; a restored secret in its URL is a documented residual risk, as in the regex version. (2) **No
 *  script defence.** Event-handler attributes (`onerror`, `onload`) of an element that STAYS and `javascript:` in a link are not
 *  touched; this pass is about resources, not about code (`link-guard` takes `on*` off every element). Since Welle 33 an element that is
 *  removed as a whole is stripped of `on*`, `content` and `http-equiv` together with its loading attributes. **What a live tree still
 *  does, measured in Chromium 148 and 153 (the review lab with 124 probes; `scripts/link-guard-chromium.mjs` repeats 36):** the browser starts the request of `<link rel=stylesheet|preload|modulepreload>`, `<style>@import`,
 *  `<object data>`, `<embed src>` (with `type="image/gif"` only up to Chromium 153; 159 holds those) and SVG `feImage` while the element is inserted, whether the pass runs in the same task or in a
 *  `MutationObserver` callback; `<img src|srcset>`, `<source srcset>`, `<video poster>`, `<input type=image>` and SVG `<image>` are
 *  held by the same-task pass and requested before an observer callback. A `<meta http-equiv="refresh">` plans its redirect of the main
 *  frame at insertion: removing the element, or its `content` and `http-equiv` first, calls nothing back (also not after a delay of a
 *  second), so a live tree has to keep such a tag out of the document by parsing inert. `<iframe onload>` and `<object onerror>` fire
 *  while the element is inserted. Only the inert way holds all of these. (3) Shadow roots are not entered: never parse the input with
 *  `Document.parseHTMLUnsafe` / `setHTMLUnsafe` (declarative shadow DOM would hide an `<img>` from this walk — measured);
 *  `DOMParser.parseFromString` and `innerHTML` create none. (3b) **Never serialise the result and parse it again**
 *  (`outerHTML`, `innerHTML` read back, a template round trip): HTML serialisation does not round-trip for every tree
 *  (`<form><math><mtext></form><form><mglyph><style></math><img src=…>` re-parses with the `<img>` live — measured in
 *  Chrome, WebKit and Firefox), so a pass over the first tree says nothing about the second. Adopt the nodes. (4) The classification is lexical, not a URL parse: a value is local if it
 *  is relative or has a listed scheme after entities, backslashes, control characters and case are
 *  resolved, and remote otherwise — an unparsable value with a foreign scheme is therefore removed.
 *  (5) `capacitor:` is measured on iOS only (letterhead, on the device). On Android Obsidian hands out vault files as
 *  `http://localhost/_capacitor_file_/…` (read in 1.16.2, not measured on a device): they are removed unless the caller names the
 *  vault folder in `localPrefixes`. Never put `http` into `localSchemes` for this, it would open the whole network.
 *  (6) Written against the HTML parsers of Chromium and happy-dom; whether Chromium loads SMIL `href` or
 *  `cursor` without a click is a question for the real renderer, the removal does not wait for the answer.
 *  (7) A new URL-loading attribute this list does not know is not covered; the list is about what a
 *  browser loads on its own. Iterative (no recursion), linear in the number of elements and attributes.
 *
 *  ── Vendoring ───────────────────────────────────────────────────────────────────────────
 *  This module imports `./leave-tree` (vendor it with this file) and `../pure/safe-markdown`. A consumer that flattens `pure/` and `web/` into one
 *  directory (e.g. slide-deck `src/vendor/kit`) rewrites the import at the web target in its kit-sync
 *  config: `rewrite: [["../pure/", "./"]]`. */

import { CLICK_HREF_TAGS, DEFAULT_MAX_ATTRIBUTES, DOCUMENT_TAGS, LOADING_ATTRS, SRCSET_ATTRS, cssLoadsRemote, isLocalRef, localPrefixTest } from "./safe-markdown";
import { CSS_VALUED_ATTRS, attrOf, attrsOf, defuseAndDrop, domGet, dropAttr, emptiedForObjects, DEFAULT_MAX_LIVE_OBJECTS, kidsOf, loadsOrFires, nodeTypeOf, stillLeaving, tagOf, tooManyAttributes, type DeferRemoval } from "./leave-tree";

/** Schemes that count as local for sources in a DOM: the app's own (`app:`), inline (`data:`) and the
 *  iOS Capacitor file scheme Obsidian resolves vault images to. */
export const DEFAULT_DOM_LOCAL_SCHEMES: readonly string[] = ["app", "data", "capacitor"];

export interface RemoteResourcesOptions {
  /** Replaces {@link DEFAULT_DOM_LOCAL_SCHEMES}. Names are compared case-insensitively, a trailing `:`
   *  is accepted. `data` / `app` / `capacitor` are never local in a document tag. */
  localSchemes?: readonly string[];
  /** Folders of the app itself whose address has a network scheme, as absolute addresses (`http://localhost/_capacitor_file_/…/Vault`). What
   *  lies in one of them counts as local, in addition to `localSchemes`; a folder means the whole folder, and a prefix without a path opens nothing
   *  (`localPrefixTest` in `pure/safe-markdown`). Name the vault folder, not a folder above it: foreign text could name any file in it.
   *  Holds for attributes only: document tags and CSS go as before. Default none. */
  localPrefixes?: readonly string[] | undefined;
  /** An element with more attributes than this is removed with its subtree without being read (reading them is quadratic in Chromium).
   *  Default {@link DEFAULT_MAX_ATTRIBUTES} (1 000); `Infinity` switches the check off and gives the quadratic time back. */
  maxAttributes?: number | undefined;
  /** A root in a live document with more `<object>` elements than this is emptied in one step, reported once (taking them one by one is quadratic in
   *  Chromium; `leave-tree` limit 8). Default {@link DEFAULT_MAX_LIVE_OBJECTS} (1 000); `Infinity` switches the check off. */
  maxObjects?: number | undefined;
  /** Who runs the removal of an element that holds a frame in the live document (see the module header, "A frame leaves
   *  later"). Default: `setTimeout(remove, FRAME_REMOVAL_DELAY_MS)` of the element's window. */
  deferRemoval?: DeferRemoval | undefined;
}

/** What the pass took out. `attr` is the attribute name as written, or `""` when the whole element went. */
export interface RemovedResource {
  tag: string;
  attr: string;
  ref: string;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** The tags that go as a whole; {@link DOCUMENT_TAGS} is the shared part, the rest only exist in a DOM. */
const REMOVED_TAGS: ReadonlySet<string> = new Set([...DOCUMENT_TAGS, "frameset", "applet", "bgsound", "fencedframe", "webview"]);
/** Attributes of an `<img>` that make it load: with one of them remote the element becomes text. */
const IMG_SOURCE_ATTRS: ReadonlySet<string> = new Set(["src", "srcset", "lowsrc", "dynsrc"]);
const SMIL_TARGETS: ReadonlySet<string> = new Set(["href", "xlink:href", "src"]);
const REF_CAP = 500;

const cap = (s: string): string => (s.length > REF_CAP ? `${s.slice(0, REF_CAP)}…` : s);

/** Walks `root` (an element, a fragment or a document) and removes what loads on its own and is not local.
 *  See the module header for the rules and the contract (inert tree). `removed` lists everything taken out,
 *  in document order; an element removed as a whole is reported once, not once per descendant. */
export function neutralizeRemoteResourcesInTree(root: ParentNode, opts: RemoteResourcesOptions = {}): { removed: RemovedResource[] } {
  const schemes = (opts.localSchemes ?? DEFAULT_DOM_LOCAL_SCHEMES).map((s) => s.replace(/:$/, "").toLowerCase());
  const removed: RemovedResource[] = [];
  const maxAttributes = opts.maxAttributes ?? DEFAULT_MAX_ATTRIBUTES;
  const inPrefix = localPrefixTest(opts.localPrefixes ?? []);
  const local = (value: string): boolean => isLocalRef(value, false, false, schemes) || inPrefix(value);

  /** The remote reference an attribute carries, or null. */
  const remoteRef = (tag: string, a: Attr): string | null => {
    const name = a.name.toLowerCase();
    const n = a.localName.toLowerCase();
    const v = a.value;
    if (n === "interestfor") return v;   // no load: it opens a popover of the HOST page on hover alone (review op40-4)
    // Attribution reporting: a request to the named (or, when empty, the linked) address. Goes whatever its value, as over the limit (`actsByName`).
    if (n === "attributionsrc") return v;
    if (LOADING_ATTRS.has(n)) return local(v) ? null : v;
    if (SRCSET_ATTRS.has(n)) {
      // Every whitespace/comma separated token, not only the first of each "candidate": splitting on commas
      // alone cuts a data: URL in two, and a token that is only a descriptor (`2x`, `100w`) is relative.
      return v.split(/[\s,]+/).find((t) => t !== "" && !local(t)) ?? null;
    }
    if ((n === "href" || name === "xlink:href") && !CLICK_HREF_TAGS.has(tag)) return local(v) ? null : v;
    if (CSS_VALUED_ATTRS.has(n)) return cssLoadsRemote(v) ? v : null;
    // Any other attribute: only an explicit remote url()/src()/image-set()/@import counts (a free text may say "image(s)").
    return v.length > 4 && (v.includes("(") || v.includes("\\") || v.includes("@")) && cssLoadsRemote(v, false) ? v : null;
  };

  const report = (tag: string, attr: string, ref: string): void => {
    removed.push({ tag, attr, ref: cap(ref) });
  };

  /** `createTextNode` of a document, looked up once per document and pass: with an `<img name="createTextNode">` in the live document every lookup
   *  of the name asks the document for its named items again, and a pass that replaces thousands of images took 5.1 s for 14 000 (Chromium 159, 519 KB;
   *  85 ms without the named image). */
  const makers = new Map<Document, (data: string) => Text>();
  const textNode = (doc: Document, data: string): Text => {
    let make = makers.get(doc);
    if (make === undefined) {
      const create = domGet<(data: string) => Text>(doc, "createTextNode");
      make = (d) => Reflect.apply(create, doc, [d]);
      makers.set(doc, make);
    }
    return make(data);
  };

  /** Takes `el` out of the tree — later when it holds a frame in the live document; a root without a parent cannot be removed and is
   *  stripped and emptied instead (`leave-tree` `defuseAndDrop`). BEFORE that, every attribute the pass knows as loading goes off `el` and
   *  off its whole subtree (`template.content` is another document and loads nothing): on a tree that is already attached, an `<img>`
   *  or `<iframe>` has its fetch scheduled the moment the attribute is set, and taking the element out does not call it
   *  off — removing the attribute does (measured in Obsidian 1.14.4: replace without strip 1 request, strip then replace 0).
   *  With `replacement` the element is replaced by it at once. Linear: a removed subtree is not visited by the main walk again. */
  const defuseAndLeave = (el: Element, replacement?: Node): void => {
    defuseAndDrop(el, {
      strip: (node) => {
        for (const a of attrsOf(node)) {
          if (loadsOrFires(a.localName.toLowerCase()) || a.name.toLowerCase() === "xlink:href") dropAttr(node, a);
        }
      },
      maxAttributes, deferRemoval: opts.deferRemoval, replacement,
    });
  };
  const dropElement = (el: Element, tag: string, ref: string): void => {
    defuseAndLeave(el);
    report(tag, "", ref);
  };

  /** Returns true when `el` is gone (its descendants are not visited). */
  const inspect = (el: Element): boolean => {
    if (stillLeaving(el)) return true;   // waits for its deferred removal: reported already, bare, not walked
    const tag = tagOf(el);
    if (tooManyAttributes(el, maxAttributes)) { dropElement(el, tag, `more than ${String(maxAttributes)} attributes`); return true; }   // before ANY attribute is read
    const attrs = attrsOf(el);   // a snapshot: removing while iterating the live map skips the next one
    const find = (...names: string[]): string => {
      for (const n of names) for (const a of attrs) if (a.localName.toLowerCase() === n) return a.value;
      return "";
    };

    if (REMOVED_TAGS.has(tag)) { dropElement(el, tag, find("src", "data", "href", "srcdoc")); return true; }
    if (tag === "meta" && /refresh/i.test(find("http-equiv"))) { dropElement(el, tag, find("content")); return true; }
    if (tag === "style") {
      // The browser reads the direct text nodes only. An SVG <style> can also hold ELEMENTS, whose text `textContent` adds
      // and the browser ignores: nobody writes such a style sheet, so it goes without being read (and nested ones cannot
      // make the pass rescan the same text once per level — measured: 50 MB of nested <style> took 9.5 s).
      let direct = "";
      for (const node of Array.from(domGet<ArrayLike<Node>>(el, "childNodes"))) if (nodeTypeOf(node) === 3 || nodeTypeOf(node) === 4) direct += node.nodeValue ?? "";
      if (kidsOf(el).length > 0 || cssLoadsRemote(direct)) { dropElement(el, tag, direct); return true; }
    }
    if (tag === "set" || tag === "animate") {
      const target = find("attributename").trim().toLowerCase();
      if (SMIL_TARGETS.has(target)) { dropElement(el, tag, find("to", "values", "from")); return true; }
    }

    const hits: { a: Attr; ref: string }[] = [];
    for (const a of attrs) {
      const ref = remoteRef(tag, a);
      if (ref !== null) hits.push({ a, ref });
    }
    if (hits.length === 0) return false;

    const parent = domGet<ParentNode | null>(el, "parentNode");
    const source = tag === "img" && domGet<string | null>(el, "namespaceURI") !== SVG_NS ? hits.find((h) => IMG_SOURCE_ATTRS.has(h.a.localName.toLowerCase())) : undefined;
    if (source && parent) {
      defuseAndLeave(el, textNode(domGet<Document>(el, "ownerDocument"), `${attrOf(el, "alt") ?? ""} (${source.ref})`));
      report(tag, source.a.name, source.ref);
      return true;
    }
    for (const { a, ref } of hits) {
      dropAttr(el, a);
      report(tag, a.name, ref);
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
