// vendored from obsidian-kit@0.149.0, src/obsidian/resolve-link.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Resolves a link text or an embed's `src` to a vault file the way Obsidian resolves a wikilink: relative to the note that holds the
 *  link, vault-absolute, or by the shortest path (`metadataCache.getFirstLinkpathDest`). A plugin-own lookup would differ from the
 *  rest of the vault and surprise the user (3d-codeblocks `src/obsidian/file-source.ts`, header). The split of the text is
 *  `pure/link-target` (`parseLinkTarget`); this module only asks Obsidian, and answers the outcome as a value, never by throwing.
 *
 *  Contract of {@link resolveLinkTarget}:
 *  - An empty path (`[[#Heading]]`, `#^block`) is the note at `sourcePath` (hypertext-exporter `src/obsidian/render.ts:221`).
 *  - Every entry of `target.candidates` goes to `getFirstLinkpathDest(candidate, sourcePath)` in order; the first hit counts.
 *  - **Unicode form.** Obsidian keeps vault paths in NFC; a link written by a Linux tool or copied from an HFS+ volume can be NFD, and
 *    `getFirstLinkpathDest` compares the bytes (measured in Obsidian 1.15.1, pilot `pilot/resolve-nfd.ts`). So after the candidates as
 *    written, the ones whose NFC form differs are tried in NFC (also for `exactPath` and the folder check). The form as written wins.
 *  - `extensions` (lower case, without dot) limits what counts: a hit with another extension is `reason: "extension"`, with the file,
 *    so the caller can still name it. Without `extensions` any file counts. "No Markdown" is `extensions: ["md"]`.
 *  - No file found: a folder at a candidate's vault path is `reason: "folder"` (`getFirstLinkpathDest` never returns one), else
 *    `"not-found"`. The folder check reads vault-absolute paths only; a relative folder link is `"not-found"`.
 *  - `"empty"` for a text without a link, `"external"` for a URL (the parsed target says which one), with one exception: the resource
 *    URL of a vault file.
 *  - A resource URL (`app:`, `capacitor:`, what a rendered picture carries in `src`) resolves to the file whose own
 *    `vault.getResourcePath` it is, query and fragment aside; a fragment becomes the `subpath`, `target` stays the parsed URL
 *    (`kind: "external"`). The file name in the URL only narrows the search (`getFirstLinkpathDest`, then the files of that name),
 *    the resource URL decides, so equal names in different folders stay apart. A URL no file claims stays `"external"`: unlike
 *    epub-exporter `src/obsidian/deps.ts:28` (best copy, `fileBehindResourceUrl`) this never falls back to the name, which would put
 *    another picture in place of a file outside the vault.
 *    Measured in Obsidian 1.15.1, desktop and mobile emulation (pilot `pilot/ressourcen-url.ts`):
 *    `app://<id>/<absolute path, percent-encoded per segment>?<mtime>` (`#`, `?` and `%` in a name are encoded, `&=+;,@()'` are
 *    not), and the `src` in the DOM equals `getResourcePath`. Not measured: a real iPhone or Android device. A resource URL under
 *    another scheme than `app:` or `capacitor:` stays `"external"`.
 *  - Both hits and findings carry `target`, the parsed link, so a caller reads the alias, the size and the subpath from the same
 *    call. The subpath is not checked against the headings of the file (hypertext-exporter does that with its own finding).
 *
 *  - `exactPath: true` tries the text as a vault path first: the whole text (a file name may hold `#`), then each candidate, each through
 *    `getAbstractFileByPath(normalizePath(…))`, and only then `getFirstLinkpathDest`. For a caller whose input is a vault path, not a
 *    link written in a note: `openNote` (obsidian-kit `src/obsidian/open-note.ts`, `resolveTarget`, Welle 38 kw38b) resolves in exactly
 *    this order. Off by default, because a link in a note resolves the way Obsidian resolves it on a click.
 *
 *  Measured in the real Obsidian: pilot `pilot/notiz-ziel.ts` (part A). */

import { TFile, TFolder, normalizePath, type App } from "obsidian";
import { parseLinkTarget, type LinkTarget } from "../kit/link-target";

export type LinkResolveReason = "empty" | "external" | "not-found" | "folder" | "extension";

export type LinkResolution =
  | { ok: true; file: TFile; subpath: string; target: LinkTarget }
  | { ok: false; reason: "empty"; target: null }
  | { ok: false; reason: "external" | "not-found"; target: LinkTarget }
  | { ok: false; reason: "folder"; target: LinkTarget; folder: TFolder }
  | { ok: false; reason: "extension"; target: LinkTarget; file: TFile };

export interface ResolveLinkOptions {
  /** Extensions that count, lower case without dot (`["md"]`, `["png", "jpg"]`). Absent: every file counts. */
  extensions?: readonly string[];
  /** Try the text and each candidate as an exact vault path before `getFirstLinkpathDest` (the order of `openNote`). Default `false`. */
  exactPath?: boolean;
}

function exactFile(app: App, path: string): TFile | null {
  const file = app.vault.getAbstractFileByPath(normalizePath(path));
  return file instanceof TFile ? file : null;
}

/** The candidates as written, then those that differ in NFC; see "Unicode form" in the module comment. */
function withNfc(candidates: readonly string[]): string[] {
  return [...new Set([...candidates, ...candidates.map((c) => c.normalize("NFC"))])];
}

function sourceFile(app: App, sourcePath: string): TFile | null {
  const file = app.vault.getAbstractFileByPath(sourcePath);
  return file instanceof TFile ? file : null;
}

const RESOURCE_SCHEME = /^(?:app|capacitor):\/\//i;

/** A resource URL without query and fragment; both characters are percent-encoded where a file name holds them. */
function bareUrl(url: string): string {
  const cut = url.search(/[?#]/);
  return cut < 0 ? url : url.slice(0, cut);
}

function decodeSafely(text: string): string {
  try { return decodeURIComponent(text); } catch { return text; }
}

/** The vault file whose own resource URL `url` is, or `null`; see the module comment. */
function fileOfResourceUrl(app: App, url: string, sourcePath: string): TFile | null {
  if (!RESOURCE_SCHEME.test(url)) return null;
  const wanted = bareUrl(url);
  const name = decodeSafely(wanted.slice(wanted.lastIndexOf("/") + 1));
  if (name === "") return null;
  const claims = (file: TFile): boolean => bareUrl(app.vault.getResourcePath(file)) === wanted;
  const named = app.metadataCache.getFirstLinkpathDest(name, sourcePath);
  if (named instanceof TFile && claims(named)) return named;
  return app.vault.getFiles().find((file) => file.name === name && claims(file)) ?? null;
}

function fragmentOf(url: string): string {
  const hash = url.indexOf("#");
  return hash < 0 ? "" : decodeSafely(url.slice(hash));
}

function judge(file: TFile, target: LinkTarget, options: ResolveLinkOptions, subpath: string = target.subpath): LinkResolution {
  const wanted = options.extensions;
  if (wanted !== undefined && !wanted.includes(file.extension.toLowerCase())) {
    return { ok: false, reason: "extension", target, file };
  }
  return { ok: true, file, subpath, target };
}

/** Resolves `text` (wikilink, Markdown link or bare `src`) from the note at `sourcePath`; see the module comment. */
export function resolveLinkTarget(app: App, text: string, sourcePath: string, options: ResolveLinkOptions = {}): LinkResolution {
  const target = parseLinkTarget(text);
  if (target === null) return { ok: false, reason: "empty", target: null };
  if (target.kind === "external") {
    const file = fileOfResourceUrl(app, target.path, sourcePath);
    return file !== null ? judge(file, target, options, fragmentOf(target.path)) : { ok: false, reason: "external", target };
  }

  const candidates = withNfc(target.candidates);
  if (options.exactPath === true) {
    for (const path of withNfc([text.trim()])) {
      const whole = exactFile(app, path);
      if (whole !== null) return judge(whole, { ...target, subpath: "" }, options);
    }
    for (const candidate of candidates) {
      const file = exactFile(app, candidate);
      if (file !== null) return judge(file, target, options);
    }
  }

  if (target.path === "") {
    const self = sourceFile(app, sourcePath);
    return self !== null ? judge(self, target, options) : { ok: false, reason: "not-found", target };
  }

  for (const candidate of candidates) {
    const file = app.metadataCache.getFirstLinkpathDest(candidate, sourcePath);
    if (file instanceof TFile) return judge(file, target, options);
  }
  for (const candidate of candidates) {
    const folder = app.vault.getAbstractFileByPath(normalizePath(candidate));
    if (folder instanceof TFolder) return { ok: false, reason: "folder", target, folder };
  }
  return { ok: false, reason: "not-found", target };
}
