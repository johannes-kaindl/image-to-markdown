// vendored from code-kit@0.148.2, src/ts/web/leave-tree.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Takes an element out of a DOM tree — at once where that is safe, a moment later where the element holds a frame
 *  the host is still asking about. Written here for `web/remote-resources` and `web/link-guard` (code-kit, 2026-11-15);
 *  both passes drop elements through {@link defuseAndDrop} and so through {@link leaveTree}, and one element is handled once whichever pass
 *  meets it first.
 *
 *  ── Why a frame may not leave in the task it arrived in ─────────────────────────────────
 *  Measured in Obsidian 1.15.1 (Chrome 142, Electron) by obsidian-kit, Welle 34, 2026-11-14 (33 fresh starts): an
 *  `<iframe>` with an `app:`, a relative or a `file:` target that is inserted into the live document and removed in the
 *  same task makes Obsidian's MAIN process throw. Its `webRequest.onBeforeRequest` handler for `app://` reads
 *  `details.frame.origin`; the request is already under way, the frame is gone, `frame` is `undefined`. Obsidian shows
 *  the modal box "A JavaScript error occurred in the main process" and answers nothing until it is clicked (10 of 13
 *  starts with the guard, 20 of 20 with a bare `innerHTML` + `remove()` and no plugin loaded). The cause is in the host,
 *  the trigger was this library: it removed the frame in the task of the insertion.
 *
 *  ── How long ────────────────────────────────────────────────────────────────────────────
 *  One task later is not enough. Measured on 2026-11-15 in Obsidian 1.15.1 with obsidian-kit's `pilot/haenger.ts`, a fresh
 *  process per start, load 2 to 7:
 *  - removal in the task of the pass (the old code): the exception in 4 of 5 starts, one frame each;
 *  - `setTimeout(…, 0)`: in 1 of 21 starts over the guard (six frames with an `app:`, relative or `file:` target per start;
 *    the removal ran 1 ms after the source was taken off), and in 5 of 5 starts of a burst (40 frames 25 ms apart, the pass
 *    in the task of each insertion), each time within the first 40 frames;
 *  - the same burst with 50 ms, 250 ms and 1 000 ms: no exception in 5 starts each (600 frames per delay).
 *  {@link FRAME_REMOVAL_DELAY_MS} is 250: five times the shortest delay that held. It is a margin, see limit (1).
 *
 *  ── The rule ────────────────────────────────────────────────────────────────────────────
 *  An element leaves LATER when both hold: (1) it is in a live document — `isConnected`, and its `ownerDocument` has a
 *  `defaultView` — and (2) it is, or its subtree holds, a frame owner (`iframe`, `frame`, `object`, `embed`, by local
 *  name in any namespace; a wrong hit only delays a removal). Then, in the task of the call, the element is cut down to
 *  a skeleton: it keeps the frame owners in its subtree and the elements on the way to them, and nothing else. Every
 *  other node of the subtree — an element that holds no frame, every text, comment and CDATA node, also the ones directly
 *  under a kept element — leaves at once; the kept elements lose ALL attributes, the element itself gets `hidden`, and
 *  its removal is handed to `defer` (default: the `setTimeout` of the element's own window,
 *  {@link FRAME_REMOVAL_DELAY_MS}). What waits is a chain of bare elements under a hidden one: nothing on it loads,
 *  navigates, fires or styles. Everything else leaves at once, as before: an inert document (`DOMParser`,
 *  `createHTMLDocument`, `template.content`) has no `defaultView` and a tree that is not attached creates no frame.
 *
 *  Why the cut and not only the attributes (0.72.1; found by obsidian-kit when it vendored 0.72.0, Welle 35, 2026-11-15):
 *  a `<style>` acts by its TEXT and applies to the whole page from inside a hidden subtree. Up to 0.72.0 the skeleton
 *  kept its descendants, so `<object data="x"><style>body{background:url(https://…)}</style></object>` left the rule
 *  in the live document for the whole delay — measured in Chromium 153 (`npm run check:link-guard-chromium`, the cases
 *  `frame-skeleton-style-…`): the rule applied and its `url()` was fetched in the arms `sync` and `observer`, where the
 *  code before `leave-tree` held (the subtree left in the task of the pass). Text goes for the same reason and because
 *  a host that reads `textContent` (a copy button) must not find the fallback text of something that is being removed.
 *
 *  A waiting element is remembered (a `WeakSet`, so nothing a document writes can forge or clear the mark). A pass that
 *  meets it again calls {@link stillLeaving}: attributes that came back are taken off, nodes that were put into the
 *  skeleton are cut out again, nothing is reported or scheduled twice, and a skeleton that is already bare is not
 *  touched — a `MutationObserver` that runs the pass on every record comes to rest.
 *
 *  ── Limits ──────────────────────────────────────────────────────────────────────────────
 *  (1) The delay is a margin against a race in another process, not a handshake: nothing in a renderer tells when the
 *  host has finished with the request (the `load` event of the emptied frame is raised by the renderer alone). A main
 *  process that stands still for longer than the delay loses the race again; 600 frames without a hit bound the rate
 *  below about 0.5 %, they do not make it zero. A caller with a better signal passes its own `defer`. (2) The caller that takes
 *  the PARENT out in the same task removes the frame with it; this module only decides about the element it is given.
 *  (3) Until the deferred removal ran, `querySelector("iframe")` still finds the skeleton (its elements, without
 *  attributes and without text). A frame owner that is nested in another one (`<object><embed>`) waits with it. (4) The mark lives in this module: two bundled copies of it (two plugins) do not see each other's marks,
 *  which costs a second report, not a second request. (5) What `<object>` and `<embed>` do to their frame when `data` /
 *  `src` and their box go is the engine's business; they are deferred with the frames because they can own one. (6) **An element with
 *  more than 1 000 attributes (`DEFAULT_MAX_ATTRIBUTES`, `pure/safe-markdown`; Welle 40) is not bare after the cut:** reading or removing
 *  them one by one is quadratic in Chromium (a skeleton with 50 000 took 8.6 s), so only what acts goes, by name (`disarmByName`:
 *  loading, navigating, `on…`, page-reference, CSS-valued, SMIL-writing, `usemap`, `name` and `target` attributes); everything else stays on the hidden element as data. With more than
 *  {@link MAX_NAMED_REMOVALS} acting names the element waits all the same, cut and hidden, and may keep `on…` names that are neither a property of it nor
 *  taken by a browser without one, and other spellings of names (which only the DOM API or an XML parser can put there, and which do not act).
 *  Neither {@link leaveTree} nor {@link defuseAndDrop}
 *  throws for an element with a parent; **a root without a parent throws** (also a direct call of {@link disarmByName} or {@link stripAttributes},
 *  with or without a parent), and after a throw the tree is to be discarded. There is no option here: `link-guard` and `remote-resources` remove an over-limit element before it waits, only a caller of `leaveTree` and a
 *  frame skeleton below a removed element meet it.
 *
 *  (7) **A frame in a shadow root leaves at once** (Welle 44, Chromium 159): `querySelector` does not enter a shadow root, so a host element whose shadow root
 *  (made by `setHTMLUnsafe` / declarative shadow DOM only) holds an `iframe` is not "holding a frame": `leaveTree` answers `"removed"` where the same frame in light
 *  DOM answers `"deferred"`. The passes do not enter shadow roots either (`link-guard` limit 2), so the input must not be parsed with `setHTMLUnsafe`. Decided
 *  (Welle 46): stated and watched, not rebuilt. No consumer of the passes parses that way (13 of them, 2026-12-11), and `check-consumers` notes the first one
 *  that does (`setHTMLUnsafe(`, `parseHTMLUnsafe(`, `shadowrootmode=` in its own `src/`). (8) **Many
 *  `<object>` in a live document are quadratic, in the engine and not here** (Welle 44, Chromium 159): setting `hidden` or `data` on, or removing, a live `<object>`
 *  costs time proportional to the number of `<object>` elements in the document (3 000: 1.6 s, 6 000: 10.4 s with nothing but `setAttribute("hidden", "")` in a loop;
 *  `embed` and `iframe` 0 to 6 ms; `data-x` 7 ms), so `<p><object></object></p>` × 4 000 (93 KB) takes 4 to 5 s through either pass and × 8 000 30 s, before and after
 *  this module's change; the same trees parsed inert take 0.2 to 0.6 s. Removing them one by one costs the same; removing an ancestor of all of them in one step is
 *  cheap. Since Welle 46 `link-guard` and `remote-resources` therefore empty a root that holds more than {@link DEFAULT_MAX_LIVE_OBJECTS} of them in a live document
 *  ({@link emptiedForObjects}, option `maxObjects`). **Not covered:** a caller that hands the passes one node at a time (a `MutationObserver` per added node)
 *  never sees more than a few per call and stays quadratic. Parse inert (`remote-resources`, contract).
 *
 *  ── Reading a node that a field can cover (Welle 44) ────────────────────────────────────
 *  A `<form>` carries [LegacyOverrideBuiltIns]: a field named like a property of the form (`<input name="localName">`, `parentNode`, `nodeType`,
 *  `children`, `getAttribute`, `querySelectorAll`, `removeAttributeNode` …) REPLACES that property on the form, and `document` does the same for
 *  an `<img>`, `<form>`, `<embed>` or `<object>` with that `name` (`createTextNode`, `defaultView`; only in a live document, not in a `template` or an
 *  inert one). Measured in Chromium 159 (chrome-headless-shell 1255, `npm run check:link-guard-chromium`, the cases `clobber-…`): a pass that read
 *  `el.localName` off such a form threw in the middle of the tree, and the `javascript:` link and the remote image behind it were never looked at.
 *  Every read of a node in `link-guard`, `remote-resources` and here therefore goes through {@link domGet} / {@link domCall} (and the shortcuts
 *  below them): the property is looked up on the PROTOTYPE of the node, with the node as receiver, and a field cannot stand in front of it. The
 *  prototype is the node's own (`Object.getPrototypeOf`), so a node of another realm (an iframe, a pop-out window) is read by its own realm's
 *  accessors and nothing depends on a global `Node`; `ownerDocument.defaultView` is read the same way, because `document.defaultView` is coverable
 *  too. `window.setTimeout` is not read this way: a window keeps its own properties against a named element (measured, `clobber-window-setTimeout`).
 *  A node that is not a platform object (a plain object in a test) has no such property on its prototype and is read directly.
 *
 *  ── Vendoring ───────────────────────────────────────────────────────────────────────────
 *  Imports `../pure/safe-markdown` (since Welle 40: the attribute tables and the shared limit); a flat vendor folder rewrites the path. */
import { DEFAULT_MAX_ATTRIBUTES, LOADING_ATTRS, SRCSET_ATTRS } from "./safe-markdown";

export type DeferRemoval = (remove: () => void) => void;

// ── reading a node that a field can cover (module header) ──────────────────────────────────────────────────────────────
type Fn = (...args: unknown[]) => unknown;

/** The property `name` of `node`. A `<form>` is read from its PROTOTYPE and never asked itself: in Chromium any look at the form's own
 *  properties (`form.localName`, `hasOwnProperty`) builds the live collection of its named fields, which every later change of the document
 *  then walks, so a pass over many forms turns quadratic (Welle 45, measured in Chromium 159: 14 400 forms, 400 changes afterwards: 9 ms
 *  untouched, 117 ms after `localName`, 242 ms after `hasOwnProperty`, 9 ms after a read from the prototype). Every other node is read as it
 *  stands (`node[name]`: fast, and what an emulation such as happy-dom expects) unless something covers the name: a field or a named image
 *  shows as an own DATA property of the node whose value is not a function ([[GetOwnProperty]] of such an object reports its named
 *  properties: `<form><input name="localName">` owns `localName` with the input as value, `document` owns `createTextNode` next to
 *  `<img name="createTextNode">`, also `<object name=…>` is `typeof` "object"). Such a name is looked up on the prototype chain of the node
 *  instead, with the node as receiver, where no field can stand in front of it. Own accessors and own functions stay as they are: HTML cannot
 *  make them, an emulation does (happy-dom binds the methods of its form proxy as own properties, vitest's environment defines
 *  `document.defaultView` as an own accessor). A node whose prototype does not know the name (a fake node of a test) is read directly. */
export function domGet<T = unknown>(node: object, name: string): T {
  const proto = Object.getPrototypeOf(node) as object | null;
  if (proto !== null && isFormPrototype(proto) && Reflect.has(proto, name)) return Reflect.get(proto, name, node) as T;
  const own = (node as Record<string, unknown>)[name];
  if (!Object.prototype.hasOwnProperty.call(node, name)) return own as T;
  const d = Object.getOwnPropertyDescriptor(node, name);
  if (d === undefined || !("value" in d) || typeof d.value === "function") return own as T;
  if (proto === null) return own as T;
  const v = Reflect.get(proto, name, node) as unknown;
  return (v === undefined && !Reflect.has(proto, name) ? own : v) as T;
}

/** Is this the prototype of a browser's own `HTMLFormElement`, of whatever realm? Asked of the PROTOTYPE, never of the node, and remembered:
 *  its `Symbol.toStringTag` (a customized built-in inherits it) and a native `submit`. An emulation is left on the way above on purpose:
 *  happy-dom's form is a proxy whose methods work only as the own functions it binds, not as the ones on the prototype. */
const formPrototypes = new WeakMap<object, boolean>();
function isFormPrototype(proto: object): boolean {
  let is = formPrototypes.get(proto);
  if (is === undefined) {
    is = Object.prototype.toString.call(proto) === "[object HTMLFormElement]" && isNative(Reflect.get(proto, "submit"));
    formPrototypes.set(proto, is);
  }
  return is;
}
const isNative = (f: unknown): boolean => typeof f === "function" && Function.prototype.toString.call(f).endsWith("{ [native code] }");

/** Calls the method `name` of `node` the same way ({@link domGet}). */
export function domCall<T = unknown>(node: object, name: string, ...args: unknown[]): T {
  return Reflect.apply(domGet<Fn>(node, name), node, args) as T;
}

/** Does the prototype chain of `node` know `name`? (`name in node` would be true for a field of that name as well.) */
export function domHas(node: object, name: string): boolean {
  const proto = Object.getPrototypeOf(node) as object | null;
  return proto !== null ? Reflect.has(proto, name) : false;
}

/** `nodeType` of a node. */
export const nodeTypeOf = (n: object): number => domGet<number>(n, "nodeType");
/** `localName` of an element, lower case. */
export const tagOf = (el: Element): string => domGet<string>(el, "localName").toLowerCase();
/** `parentNode`. */
export const parentOf = (n: Node): ParentNode | null => domGet<ParentNode | null>(n, "parentNode");
/** The attributes of an element as a snapshot (removing while walking the live map skips the next one). */
export const attrsOf = (el: Element): Attr[] => Array.from(domGet<ArrayLike<Attr>>(el, "attributes"));
/** The element children of a parent (element, fragment, document), as a snapshot. */
export const kidsOf = (parent: ParentNode): Element[] => Array.from(domGet<ArrayLike<Element>>(parent, "children"));
/** `getAttribute`. */
export const attrOf = (el: Element, name: string): string | null => domCall<string | null>(el, "getAttribute", name);
/** `hasAttribute`. */
export const hasAttr = (el: Element, name: string): boolean => domCall<boolean>(el, "hasAttribute", name);
/** All elements below `root` that match `selector`, as a snapshot. */
export const queryAll = (root: ParentNode, selector: string): Element[] => Array.from(domCall<ArrayLike<Element>>(root, "querySelectorAll", selector));
/** `removeAttributeNode`. */
export const dropAttr = (el: Element, a: Attr): void => { domCall(el, "removeAttributeNode", a); };

/** The most `<object>` elements a pass takes one by one in a live document: each change to a live one costs time in proportion to their number
 *  (limit (8) of the module header). */
export const DEFAULT_MAX_LIVE_OBJECTS = 1_000;

/** For a guard pass, before it walks: when `root` is in a live document and holds more than `max` `<object>` elements, everything below it is
 *  taken out in ONE step (`replaceChildren`, 2 ms for 8 000 in Chromium 159) and the answer is `true`; the pass reports that and is done. An inert
 *  tree is left alone, it is linear. The frames among what goes leave in the task of the call (no deferral: cutting them out one by one is the
 *  quadratic way this avoids). */
export function emptiedForObjects(root: ParentNode, max: number = DEFAULT_MAX_LIVE_OBJECTS): boolean {
  const doc = nodeTypeOf(root) === 9 ? (root as Document) : domGet<Document | null>(root, "ownerDocument");
  if (doc === null || domGet<Window | null>(doc, "defaultView") === null || !domGet<boolean>(root, "isConnected")) return false;
  if (queryAll(root, "object").length <= max) return false;
  // A document is emptied below its document element: `head` loads too, and a document need not have a `body`.
  domCall(nodeTypeOf(root) === 9 ? domGet<Element>(root, "documentElement") : root, "replaceChildren");
  return true;
}

/** How long a frame that leaves the live document waits before the default removal, in milliseconds. See the module header
 *  ("How long") for the measurement behind the number. */
export const FRAME_REMOVAL_DELAY_MS = 250;

/** Elements that can own a nested browsing context. */
export const FRAME_OWNER_TAGS: ReadonlySet<string> = new Set(["iframe", "frame", "object", "embed"]);
const FRAME_OWNER_SELECTOR = "iframe,frame,object,embed";
const KEPT_ATTR = "hidden";

const leaving = new WeakSet<Element>();
/** Elements whose acting names filled {@link MAX_NAMED_REMOVALS} once (see {@link disarmByName}). */
const filledTheBound = new WeakSet<Element>();
/** Handler names that a browser takes as an attribute although the element exposes no property for them. Measured in chrome-headless-shell
 *  (Fix 3): every `on…` string of the binary set on 38 kinds of element, the registered listeners read with `DOMDebugger.getEventListeners`
 *  (`onfocusin` and `onfocusout` were seen to fire, re-measurement op41); the second line adds the names of the specifications' event-attribute
 *  lists that no element exposes and that build did not register. They go with the exposed handlers. */
const UNEXPOSED_HANDLERS: ReadonlySet<string> = new Set([
  "onbeforefilter", "onbeforeunload", "onfocusin", "onfocusout", "onlocation", "onpromptaction", "onpromptdismiss", "onstream", "ontouchcancel", "ontouchend", "ontouchmove", "ontouchstart", "onvalidationstatuschange",
  "onactivate", "ondomactivate", "ondragexit", "oninterest", "onloseinterest", "onoverscroll", "onpagereveal", "onpageswap", "onshow", "onsvgload", "onzoom",
]);

const XLINK_NS = "http://www.w3.org/1999/xlink";

/** Attributes of `link-guard` that name an element of the HOST page by id (second review, N-A / N-B): `form` hands a button of the
 *  answer a form of the page, `commandfor` / `command` and `popovertarget` / `popovertargetaction` open or close a dialog or popover,
 *  `interestfor` opens a popover of the page on hover alone (review op40-4, Chromium 159; Welle 41). `accesskey` names no id but takes the
 *  host's keyboard shortcut when it stands later in tree order (measured, Chromium 159; Welle 49). */
export const PAGE_REFERENCES: ReadonlySet<string> = new Set(["form", "commandfor", "command", "popovertarget", "popovertargetaction", "interestfor", "accesskey"]);

/** Attributes whose value is read as CSS: `style` and the presentation attributes that take a `url(…)`. One table for the pass of
 *  `remote-resources` (what it judges as CSS) and for {@link actsByName} (what an element over the limit loses). */
export const CSS_VALUED_ATTRS: ReadonlySet<string> = new Set([
  "style", "fill", "stroke", "filter", "mask", "mask-image", "clip-path", "clip", "marker", "marker-start", "marker-mid",
  "marker-end", "cursor", "shape-outside", "list-style-image", "border-image-source", "background-image",
]);

/** What makes a SMIL element (`set`, `animate`) write another attribute: without the name of its target and without values it does
 *  nothing, so a skeleton cannot set an `href` after the pass (review op40-4, case 1(a)). */
const SMIL_WRITERS: ReadonlySet<string> = new Set(["attributename", "to", "from", "values", "by"]);

/** The other names that act on an element that cannot leave: `ping` sends a request on a click, `formaction`
 *  and `action` redirect a form, `for` toggles a control of the page, `usemap` follows an `<area>` of the page, `name` makes the element a
 *  property of `document` / `window` (DOM clobbering), `target` of a `<base>` steers every link of the page into a frame (`href`, the other
 *  thing a `<base>` does, is in {@link loadsOrFires}). */
const OTHER_ACTING: ReadonlySet<string> = new Set(["ping", "formaction", "action", "for", "usemap", "name", "target"]);

/** What makes an element load, navigate or fire, by lower-case local name: the strip predicate of `remote-resources`, kept here so that
 *  the by-name way below uses the same one. `on…` is any handler-shaped name. */
export function loadsOrFires(local: string): boolean {
  return LOADING_ATTRS.has(local) || SRCSET_ATTRS.has(local) || local === "href" || local === "srcdoc" || local === "attributionsrc" || local.startsWith("on") || local === "content" || local === "http-equiv";
}

/** {@link loadsOrFires} plus everything else that acts by itself on an element: {@link PAGE_REFERENCES}, {@link CSS_VALUED_ATTRS}, the SMIL
 *  writers and the other names above. Used where the whole attribute list cannot be taken off. What it leaves is data: every name of the
 *  HTML, SVG, SMIL and MathML specifications is either taken by it or listed with a reason in `tests/fixtures/spec-attribute-names.json`. */
export function actsByName(local: string): boolean {
  return loadsOrFires(local) || PAGE_REFERENCES.has(local) || CSS_VALUED_ATTRS.has(local) || SMIL_WRITERS.has(local) || OTHER_ACTING.has(local);
}

/** The most attributes {@link disarmByName} takes off one element; each removal is a linear search, so the number bounds the time.
 *  The acting names without the `on` prefix, the handlers a browser exposes and the ones it takes without exposing them are finite (about 55,
 *  about 150 and 24). Other `on…` names are not: an HTML parser can write more of them than the bound, and the element then has to leave. */
export const MAX_NAMED_REMOVALS = 512;

/** `true` when `el` carries more than `max` attributes. Asks `length` only: reading them is quadratic in Chromium. */
export function tooManyAttributes(el: Element, max: number = DEFAULT_MAX_ATTRIBUTES): boolean {
  return domGet<{ length: number }>(el, "attributes").length > max;
}

/** Takes off up to {@link MAX_NAMED_REMOVALS} acting names, see {@link disarmByName} for what acts and in which order. `false`: acting names
 *  are left; `el` then has no `style`, carries `hidden` and is remembered. Nothing else is touched and nothing is thrown, so whoever gets `false`
 *  has to see to it that `el` leaves: that is why this function stays inside the module. With `waiting`, an element that is remembered and
 *  has a parent loses only the names of the first two groups in the spelling a browser acts on. */
function takeActing(el: Element, acts: (local: string) => boolean, waiting: boolean): boolean {
  if (domCall<boolean>(el, "hasAttributeNS", XLINK_NS, "href")) domCall(el, "removeAttributeNS", XLINK_NS, "href");
  const again = waiting && parentOf(el) !== null && filledTheBound.has(el);
  const plain: string[] = [], handlers: string[] = [], others: string[] = [];
  // each name once: attributes of one name in many namespaces (DOM API) would fill the bound and leave the other handlers standing
  // (measured, Chromium 159, Welle 50); the one without namespace, the one that acts, goes by `removeAttributeNS(null, …)` below
  for (const name of new Set(domCall<string[]>(el, "getAttributeNames"))) {
    const lower = name.toLowerCase();
    const local = lower === "xlink:href" ? "href" : lower;
    if (acts(local)) (!local.startsWith("on") ? plain : domHas(el, local) || UNEXPOSED_HANDLERS.has(local) ? handlers : others).push(name);
  }
  // the spelling a browser acts on first: an XML parser or the DOM API can put more case variants of a name on an element than the bound
  const real = (name: string): boolean => name === name.toLowerCase() || name === "attributeName";
  const first = plain.filter(real).concat(handlers.filter(real));
  const later = plain.filter((n) => !real(n)).concat(handlers.filter((n) => !real(n)), others);
  const due = again ? first : first.concat(later);
  for (const name of due.slice(0, MAX_NAMED_REMOVALS)) {
    domCall(el, "removeAttributeNS", null, name);   // by exact name: `removeAttribute` lower-cases it on an HTML element
    domCall(el, "removeAttribute", name);           // and by qualified name, for a prefixed one
  }
  if (due.length <= MAX_NAMED_REMOVALS && !(again && later.length > 0)) return true;
  filledTheBound.add(el);
  if (hasAttr(el, "style")) domCall(el, "removeAttribute", "style");          // both only where something changes: an observer must come to rest
  if (!hasAttr(el, KEPT_ATTR)) domCall(el, "setAttribute", KEPT_ATTR, "");
  return false;
}

/** Removes everything below `el`, also the content of a `<template>` (another fragment, which `replaceChildren` of the element leaves and a
 *  caller may render). */
function empty(el: Element): void {
  domCall(el, "replaceChildren");
  if (tagOf(el) === "template") domGet<DocumentFragment | undefined>(el, "content")?.replaceChildren();
}

/** The end for an element that keeps acting names and is not going to be taken out: emptied, and the call throws. */
function giveUp(el: Element): never {
  empty(el);
  throw new Error(`leave-tree: more than ${String(MAX_NAMED_REMOVALS)} acting attributes on one <${tagOf(el)}>, it cannot be made safe in bounded time`);
}

/** {@link takeActing} for an element that is on its way out: `false` for one that has a parent (the caller takes it out), a throw for a root
 *  without a parent, which nothing can take out. */
function disarmLeaving(el: Element, acts: (local: string) => boolean, waiting: boolean): boolean {
  if (takeActing(el, acts, waiting)) return true;
  if (parentOf(el) === null) giveUp(el);
  return false;
}

/** For an element over the limit: takes off every attribute whose NAME `acts` accepts, without reading a value or an `Attr` node
 *  (`getAttributeNames` is linear). Every `on…` name acts, also one the element does not expose as a property: Chromium fires `onfocusin` and
 *  `onfocusout` without one (re-measurement op41). XLink `href` is taken by its namespace, whatever its prefix. Everything else STAYS on the
 *  element, as data. The names without the `on` prefix go first, then the handlers the element exposes together with the ones a browser takes
 *  without exposing them, then every other `on…` name; within the first two groups the lower-case spelling (and SMIL's `attributeName`) goes
 *  before other spellings, so no number of case variants keeps a name that acts. Throws when more than {@link MAX_NAMED_REMOVALS} names act (more than that many `on…`
 *  names, or a tree built through the DOM API or an XML parser): the element cannot be made bare in bounded time. Before the throw it is hidden
 *  (`style` goes, an inline `display` would win over `hidden`) and emptied, but names that act may still stand on it: **after a throw the tree is
 *  to be discarded.** A pass that drops an element and has to go on uses {@link defuseAndDrop}, which takes such an element out instead. */
export function disarmByName(el: Element, acts: (local: string) => boolean = actsByName): void {
  if (!takeActing(el, acts, false)) giveUp(el);
}

/** Takes every attribute off `el`; with `keepHidden` the `hidden` attribute stays. Removes only what is there. An element over
 *  `max` attributes is not read: {@link disarmByName} takes off what acts (`acts`), the rest stays, and it throws as that one does. */
export function stripAttributes(el: Element, keepHidden: boolean, max: number = DEFAULT_MAX_ATTRIBUTES, acts: (local: string) => boolean = actsByName): void {
  if (tooManyAttributes(el, max)) { disarmByName(el, acts); return; }
  for (const a of attrsOf(el)) {
    if (keepHidden && a.name.toLowerCase() === KEPT_ATTR) continue;
    dropAttr(el, a);
  }
}

/** Cuts `el` down to its skeleton: `el` keeps `hidden` and nothing else; below it only the frame owners and the elements
 *  on the way to them stay, without attributes; every other node (element, text, comment) is removed now. Writes only
 *  where something has to change. Linear in the subtree: one `querySelectorAll`, each ancestor chain walked until it
 *  meets one that is known, each node looked at once (no recursion, a DOM built through the API has no depth limit).
 *  An element over the limit loses what acts by name; with more acting names than the bound it still waits, hidden, and keeps the names
 *  the bound did not reach (`on…` names the browser takes for no event, other spellings). A throw (such an element that the host has taken out of its parent) leaves `el` hidden and empty. */
function bare(el: Element): void {
  const over = tooManyAttributes(el);   // asked before `hidden` is added, which would push an element at the limit over it
  if (!hasAttr(el, KEPT_ATTR)) domCall(el, "setAttribute", KEPT_ATTR, "");   // before the strip, which takes time and may throw
  try {
    if (over) disarmLeaving(el, actsByName, true);
    else stripAttributes(el, true, Infinity);
    cutBelow(el);
  } catch (e) {
    domCall(el, "replaceChildren");   // a half cut skeleton may still hold a `<style>` that applies to the page
    throw e;
  }
}

function cutBelow(el: Element): void {
  const keep = new Set<Element>([el]);
  for (const owner of queryAll(el, FRAME_OWNER_SELECTOR)) {
    for (let n: Element | null = owner; n !== null && !keep.has(n); n = domGet<Element | null>(n, "parentElement")) keep.add(n);
  }
  const stack: Element[] = [el];
  for (let cur = stack.pop(); cur; cur = stack.pop()) {
    for (const child of Array.from(domGet<ArrayLike<Node>>(cur, "childNodes"))) {
      if (nodeTypeOf(child) === 1 && keep.has(child as Element)) {
        if (tooManyAttributes(child as Element)) disarmLeaving(child as Element, actsByName, true);
        else stripAttributes(child as Element, false, Infinity);
        stack.push(child as Element);
      } else domCall(cur, "removeChild", child);
    }
  }
}

/** Is `el` waiting for its deferred removal? */
export function isLeavingTree(el: Element): boolean {
  return leaving.has(el);
}

/** For a pass that walks a tree: `false` when `el` is an ordinary element. `true` when it waits for its deferred
 *  removal — it is cut down to its skeleton again if something put attributes or nodes back, and the pass skips it and
 *  its subtree. */
export function stillLeaving(el: Element): boolean {
  if (!leaving.has(el)) return false;
  bare(el);
  return true;
}

/** Takes `el` out of its parent: `"removed"` at once, `"deferred"` when it holds a frame in a live document (see the
 *  module header; the element is a bare, hidden skeleton from now on and `defer` got the removal), `"rootless"` when it has no
 *  parent and nothing was done. `defer` replaces the default `setTimeout(remove, FRAME_REMOVAL_DELAY_MS)` of the element's window. */
export function leaveTree(el: Element, defer?: DeferRemoval): "removed" | "deferred" | "rootless" {
  const parent = parentOf(el);
  if (!parent) return "rootless";
  // `ownerDocument` and `defaultView` are read like the rest (a field of a form covers the first, an `<img name="defaultView">` the second)
  const view = domGet<Window | null>(domGet<Document>(el, "ownerDocument"), "defaultView");
  const holdsFrame = FRAME_OWNER_TAGS.has(tagOf(el)) || domCall(el, "querySelector", FRAME_OWNER_SELECTOR) !== null;
  if (view === null || !domGet<boolean>(el, "isConnected") || !holdsFrame) {
    domCall(parent, "removeChild", el);
    return "removed";
  }
  bare(el);
  leaving.add(el);
  const remove = (): void => {
    const now = parentOf(el);   // the tree may be gone or rebuilt by then: remove from wherever the element is
    if (now) domCall(now, "removeChild", el);
  };
  if (defer) defer(remove);
  else view.setTimeout(remove, FRAME_REMOVAL_DELAY_MS);
  return "deferred";
}

export interface DefuseAndDropOptions {
  /** Takes off an element UNDER the limit what has to be gone before it leaves. */
  strip: (node: Element) => void;
  /** An element with more attributes than this is not read; what acts goes by name ({@link actsByName}). */
  maxAttributes: number;
  deferRemoval?: DeferRemoval | undefined;
  /** Takes the place of `el` instead of a plain removal (the text for a lost image), at once. A root without a parent has no place. */
  replacement?: Node | undefined;
}

/** The drop of a guard pass (`link-guard`, `remote-resources`): takes what loads or fires off `el` and its whole subtree and then takes
 *  `el` out of its parent ({@link leaveTree}, so a frame in the live document waits). **When this returns, `el` is defused and gone, or
 *  waits as a bare hidden skeleton, or is a root without a parent that is bare and empty.** An element with a parent that has more acting
 *  names than {@link MAX_NAMED_REMOVALS} leaves like any other (hidden; empty when it goes at once; a waiting one may keep `on…` names that are
 *  neither a property of it nor taken by a browser without one), so the pass can go on. Only a root without a parent in that state throws, hidden and emptied; **after a throw the tree
 *  is to be discarded.** */
export function defuseAndDrop(el: Element, opts: DefuseAndDropOptions): void {
  const defuse = (node: Element): boolean => {
    if (tooManyAttributes(node, opts.maxAttributes)) return disarmLeaving(node, actsByName, false);
    opts.strip(node);
    return true;
  };
  // the subtree first: when `el` is a root that cannot be made bare, the throw finds what is below defused
  for (const d of queryAll(el, "*")) defuse(d);
  const isBare = defuse(el);
  const parent = parentOf(el);
  if (parent !== null && opts.replacement !== undefined) {
    domCall(parent, "replaceChild", opts.replacement, el);
    if (!isBare) domCall(el, "replaceChildren");
    return;
  }
  const left = leaveTree(el, opts.deferRemoval);
  if (left === "rootless") stripAttributes(el, false, opts.maxAttributes);
  // a root `<style>` keeps its rules otherwise; an element that kept names leaves empty (a waiting one was cut by `leaveTree`)
  if (left === "rootless" || (left === "removed" && !isBare)) empty(el);
}
