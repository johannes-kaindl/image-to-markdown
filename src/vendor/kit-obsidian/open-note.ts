// vendored from obsidian-kit@0.171.1, src/obsidian/open-note.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** open-note — eine Notiz im Arbeitsbereich zeigen: Datei, Pfad oder Linktext, ein Aufruf (Welle 38, Divergenz-Lauf).
 *
 *  Vertrag: `openNote(app, target, opts?) → Promise<OpenNoteResult>`.
 *  - `target`: eine `TFile`, ein Vault-Pfad (`Ordner/Notiz.md`) oder ein Linktext (`Notiz`, `Notiz#Überschrift`, `Notiz#^block`). Ein String wird zuerst als genauer Pfad gesucht (ganz, dann ohne Unterpfad), dann über `metadataCache.getFirstLinkpathDest(pfad, sourcePath)` wie ein Wikilink aufgelöst; die Auflösung ist `resolveLinkTarget(…, { exactPath: true })`, also gehen auch `[[Notiz|Alias]]`, `#Überschrift` (die Notiz an `sourcePath`), ein Markdown-Link und ein Pfad mit `%20`.
 *  - Wohin: `where` (`"current"` Standard, `"tab"`, `"split"`, `"window"`) — `"current"` ist `getLeaf(false)`: das aktive Blatt des Arbeitsbereichs, ein angeheftetes wird nicht ersetzt, eine Seitenleisten-Ansicht auch nicht (im Pilot gemessen, `pilot/oeffnen.ts`). Ein `event` mit Modifikator gewinnt vor `where` und folgt der Obsidian-Gewohnheit über `Keymap.isModEvent` (Strg/Cmd-Klick oder Mittelklick → neuer Tab, mit Alt → Split, mit Alt+Umschalt → Fenster); ohne Modifikator gilt `where`.
 *  - `reuse: true`: ist die Datei schon in einem Markdown-Blatt offen (auch in einem noch nicht geladenen Tab), wird dieses Blatt genommen und aufgedeckt statt ein zweites zu öffnen.
 *  - `subpath` (`#Überschrift`, `#^block`; Standard der Unterpfad aus dem Linktext), `line` (0-basiert), `mode` (`"preview"`, `"live"`, `"source"`), `active` (Standard `true`; `false` öffnet im Hintergrund, ohne den Fokus zu nehmen).
 *  - Fehler als Wert, nie als Wurf: `{ ok: false, reason: "not-found" }`, wenn keine Datei passt (Ordner zählen nicht), `{ ok: false, reason: "failed", message }`, wenn Obsidian beim Öffnen wirft. Die Träger, die heute schlucken (local-image-generator `src/main.ts:1289`), ignorieren das Ergebnis weiter, die anderen können eine Notice zeigen.
 *
 *  Grenzen: öffnet nur Dateien, legt keine an (`createNote`), und nimmt bei einem mehrdeutigen Linktext die Datei, die Obsidian bei einem Klick nähme. Die Auflösung selbst ist `resolveLinkTarget` (`resolve-link.ts`, Welle 38, kw38c), `resolveTarget` unten ist nur noch deren Hülle für `TFile | string` (Nahttest `tests/open-note-resolve-naht.test.ts` hält die frühere eigene Fassung dagegen); die Suche nach der Hauptansicht ist `mainMarkdownView`.
 *
 *  Herkunft: koda-agent `src/obsidian/view.ts:334` (Modifikator aus dem Ereignis, bestes Exemplar), neurovim-obsidian `src/main.ts:330` (vorhandenes Blatt aufdecken statt verdoppeln), lingotuner `src/main.ts:171` und audio-interface `src/main.ts:345` (neuer Tab), vault-rag `src/main.ts:288` und weitere elf Stellen mit `getLeaf(false).openFile`, finance-ledger `src/views/LedgerPanel.ts:295` und weitere mit `openLinkText(pfad, "", false)`, local-image-generator `src/main.ts:1289` (Öffnen ist Komfort, ein Fehler darf das Ergebnis nicht entwerten). */
import { Keymap, MarkdownView, TFile, type App, type OpenViewState, type PaneType, type UserEvent, type WorkspaceLeaf } from "obsidian";
import { errorMessage } from "../kit/error-message";
import { resolveLinkTarget } from "./resolve-link";

/** Wohin eine Notiz geht: das aktive Blatt (`"current"`) oder ein neues Blatt der gegebenen Art. */
export type OpenNoteWhere = "current" | PaneType;

export interface OpenNoteOptions {
  /** Standard `"current"` (`getLeaf(false)`). */
  where?: OpenNoteWhere;
  /** Klick- oder Tastenereignis; trägt es einen Modifikator, gewinnt `Keymap.isModEvent` vor `where`. */
  event?: UserEvent | null;
  /** Ist die Datei schon offen, dieses Blatt aufdecken statt ein neues zu öffnen. Standard `false`. */
  reuse?: boolean;
  /** Bezugsdatei für die Linktext-Auflösung; Standard `""`. */
  sourcePath?: string;
  /** `#Überschrift` oder `#^block`; überschreibt den Unterpfad aus dem Linktext. */
  subpath?: string;
  /** Zeile, 0-basiert. */
  line?: number;
  /** Lesemodus, Live-Vorschau oder Quelltext. Ohne Angabe gilt der Standard des Nutzers. */
  mode?: "preview" | "live" | "source";
  /** Standard `true`; `false` öffnet im Hintergrund. */
  active?: boolean;
}

export type OpenNoteResult =
  | { ok: true; file: TFile; leaf: WorkspaceLeaf; reused: boolean }
  | { ok: false; reason: "not-found"; target: string }
  | { ok: false; reason: "failed"; target: string; message: string };

/** Die Datei zu einem Ziel und der Unterpfad aus dem Linktext; `null`, wenn keine Datei passt. Eine dünne Hülle um `resolveLinkTarget(…, { exactPath: true })` (`resolve-link.ts`): eine Auflösung im Kit, nicht zwei. */
export function resolveTarget(app: App, target: TFile | string, sourcePath = ""): { file: TFile; subpath: string } | null {
  if (target instanceof TFile) return { file: target, subpath: "" };
  const r = resolveLinkTarget(app, target, sourcePath, { exactPath: true });
  return r.ok ? { file: r.file, subpath: r.subpath } : null;
}

/** Ein Markdown-Blatt, das die Datei schon zeigt; auch ein noch nicht geladener Tab (dort steht der Pfad nur im View-State). */
export function findOpenLeaf(app: App, file: TFile): WorkspaceLeaf | null {
  for (const leaf of app.workspace.getLeavesOfType("markdown")) {
    const shown = (leaf.view as { file?: TFile | null } | null)?.file?.path;
    const state = (leaf.getViewState().state as { file?: unknown } | undefined)?.file;
    if (shown === file.path || state === file.path) return leaf;
  }
  return null;
}

/** Die geladene Markdown-Ansicht, die `target` (Datei oder genauer Vault-Pfad) schon zeigt, sonst `null` (Welle 47, F14). Öffnet nichts und deckt nichts auf; wer das Blatt braucht, auch ein noch nicht geladenes, nimmt {@link findOpenLeaf}. Ein ungeladener Tab hat keinen Editor und zählt deshalb hier nicht. Bei mehreren gilt die Reihenfolge des Arbeitsbereichs.
 *
 *  Gesucht wird überall (Hauptbereich, Seitenleisten, Popouts). Träger: drawpad `obsidian/app.ts:242` (alle Blätter), transmute `obsidian/editor-io.ts:12` (`iterateRootLeaves`). Keine Option „nur Hauptbereich“: in Obsidian 1.15.1 läuft `iterateRootLeaves` nur über `rootSplit`, eine Notiz im Popout gälte so als nicht offen, und ein Grund, die Seitenleisten auszunehmen, steht bei transmute nicht. */
export function openMarkdownView(app: Pick<App, "workspace">, target: TFile | string): MarkdownView | null {
  const path = typeof target === "string" ? target : target.path;
  for (const leaf of app.workspace.getLeavesOfType("markdown")) {
    if (leaf.view instanceof MarkdownView && leaf.view.file?.path === path) return leaf.view;
  }
  return null;
}

/** Der View-State für `openFile`: Modus, Unterpfad, Zeile, aktiv. */
export function openViewState(opts: Pick<OpenNoteOptions, "mode" | "line" | "active">, subpath: string): OpenViewState {
  const vs: OpenViewState = { active: opts.active ?? true };
  if (opts.mode === "preview") vs.state = { mode: "preview" };
  else if (opts.mode === "live") vs.state = { mode: "source", source: false };
  else if (opts.mode === "source") vs.state = { mode: "source", source: true };
  const eState: Record<string, unknown> = {};
  if (subpath !== "") eState.subpath = subpath;
  if (opts.line !== undefined) eState.line = opts.line;
  if (Object.keys(eState).length > 0) vs.eState = eState;
  return vs;
}

/** Öffnet `target` nach `opts`; wirft nie. */
export async function openNote(app: App, target: TFile | string, opts: OpenNoteOptions = {}): Promise<OpenNoteResult> {
  const name = typeof target === "string" ? target : target.path;
  const found = resolveTarget(app, target, opts.sourcePath ?? "");
  if (found === null) return { ok: false, reason: "not-found", target: name };
  const subpath = opts.subpath ?? found.subpath;
  try {
    const open = opts.reuse === true ? findOpenLeaf(app, found.file) : null;
    let leaf: WorkspaceLeaf;
    if (open !== null) {
      leaf = open;
    } else {
      const mod = opts.event ? Keymap.isModEvent(opts.event) : false;
      const where = opts.where ?? "current";
      leaf = app.workspace.getLeaf(mod !== false ? mod : where === "current" ? false : where);
    }
    await leaf.openFile(found.file, openViewState(opts, subpath));
    if (open !== null && opts.active !== false) await app.workspace.revealLeaf(leaf);
    return { ok: true, file: found.file, leaf, reused: open !== null };
  } catch (e) {
    return { ok: false, reason: "failed", target: name, message: errorMessage(e) };
  }
}
