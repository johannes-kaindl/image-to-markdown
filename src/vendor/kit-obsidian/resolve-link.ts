// vendored from obsidian-kit@0.116.0, src/obsidian/resolve-link.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Resolves a link text or an embed's `src` to a vault file the way Obsidian resolves a wikilink: relative to the note that holds the
 *  link, vault-absolute, or by the shortest path (`metadataCache.getFirstLinkpathDest`). A plugin-own lookup would differ from the
 *  rest of the vault and surprise the user (3d-codeblocks `src/obsidian/file-source.ts`, header). The split of the text is
 *  `pure/link-target` (`parseLinkTarget`); this module only asks Obsidian, and answers the outcome as a value, never by throwing.
 *
 *  Contract of {@link resolveLinkTarget}:
 *  - An empty path (`[[#Heading]]`, `#^block`) is the note at `sourcePath` (hypertext-exporter `src/obsidian/render.ts:221`).
 *  - Every entry of `target.candidates` goes to `getFirstLinkpathDest(candidate, sourcePath)` in order; the first hit counts.
 *  - `extensions` (lower case, without dot) limits what counts: a hit with another extension is `reason: "extension"`, with the file,
 *    so the caller can still name it. Without `extensions` any file counts. "No Markdown" is `extensions: ["md"]`.
 *  - No file found: a folder at a candidate's vault path is `reason: "folder"` (`getFirstLinkpathDest` never returns one), else
 *    `"not-found"`. The folder check reads vault-absolute paths only; a relative folder link is `"not-found"`.
 *  - `"empty"` for a text without a link, `"external"` for a URL (the parsed target says which one).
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

function sourceFile(app: App, sourcePath: string): TFile | null {
  const file = app.vault.getAbstractFileByPath(sourcePath);
  return file instanceof TFile ? file : null;
}

function judge(file: TFile, target: LinkTarget, options: ResolveLinkOptions): LinkResolution {
  const wanted = options.extensions;
  if (wanted !== undefined && !wanted.includes(file.extension.toLowerCase())) {
    return { ok: false, reason: "extension", target, file };
  }
  return { ok: true, file, subpath: target.subpath, target };
}

/** Resolves `text` (wikilink, Markdown link or bare `src`) from the note at `sourcePath`; see the module comment. */
export function resolveLinkTarget(app: App, text: string, sourcePath: string, options: ResolveLinkOptions = {}): LinkResolution {
  const target = parseLinkTarget(text);
  if (target === null) return { ok: false, reason: "empty", target: null };
  if (target.kind === "external") return { ok: false, reason: "external", target };

  if (options.exactPath === true) {
    const whole = exactFile(app, text.trim());
    if (whole !== null) return judge(whole, { ...target, subpath: "" }, options);
    for (const candidate of target.candidates) {
      const file = exactFile(app, candidate);
      if (file !== null) return judge(file, target, options);
    }
  }

  if (target.path === "") {
    const self = sourceFile(app, sourcePath);
    return self !== null ? judge(self, target, options) : { ok: false, reason: "not-found", target };
  }

  for (const candidate of target.candidates) {
    const file = app.metadataCache.getFirstLinkpathDest(candidate, sourcePath);
    if (file instanceof TFile) return judge(file, target, options);
  }
  for (const candidate of target.candidates) {
    const folder = app.vault.getAbstractFileByPath(normalizePath(candidate));
    if (folder instanceof TFolder) return { ok: false, reason: "folder", target, folder };
  }
  return { ok: false, reason: "not-found", target };
}
