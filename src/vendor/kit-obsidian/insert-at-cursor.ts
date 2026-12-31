// vendored from obsidian-kit@0.174.0, src/obsidian/insert-at-cursor.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Einfügen am Cursor, ohne Nutzerinhalt zu zerstören. Aus `panel-accept` herausgezogen (kuro-gamification „Statusblock einfügen“): wer nur einfügt, vendort dieses Modul und nicht das Übernehmen
// samt Schnappschüssen, Prüfdialog und Notiz-Anlegen. `panel-accept` exportiert alles weiter; die Texte stehen hier und `ACCEPT_STRINGS_*` übernimmt sie.
// `insertAtCursor` schreibt sofort und passt nur, solange seit dem Klick nichts gewartet wurde; nach jedem `await` gehört `insertIntoNote` hierher (wartet Laden und Sichern ab, sichert danach).

import { getFrontMatterInfo, type Editor, type EditorPosition, type MarkdownView, type TFile } from "obsidian";
import type { WritePorts } from "../kit/block-writer";
import { KEEP_LISTS } from "../kit/editor-write";
import type { EditFailure } from "../kit/note-edit";
import { findFenceAt, findNestedFenceAt } from "../kit/fences";
import { detectEol } from "../kit/text-window";
import { writeInView, type ViewChange } from "./write-in-view";

/** Wo `insertAtCursor` den Text hingesetzt hat. */
export type InsertWhere = "after-block-at-selection" | "after-block-at-cursor" | "after-frontmatter" | "after-selection" | "at-cursor";

/** Der Zaun am Cursor oder am Ende der Auswahl wird nie geschlossen: hinter ihm einzufügen hieße, im Zaun einzufügen. `atEnd` (seit Welle 38, K9): die Notiz endet in diesem Zaun und es sollte
 *  ans Ende angehängt werden (Lesemodus, `readingMode: "append"`); dort gibt es keinen Cursor. */
export class UnclosedFenceError extends Error {
  readonly selected: boolean;
  readonly atEnd: boolean;
  constructor(selected: boolean, atEnd = false) {
    super(atEnd ? "the note ends in a code block that is never closed" : "the cursor or selection is in a code block that is never closed");
    this.name = "UnclosedFenceError";
    this.selected = selected;
    this.atEnd = atEnd;
  }
}

/** Der Zaun am Cursor oder am Ende der Auswahl steht in einem Zitat, Callout oder Listenpunkt (Einzug ab vier Leerzeichen): `insertAtCursor` sieht dort keinen Zaun, und ein Block mitten hinein
 *  ließe den Callout zerfallen. Abgelehnt statt eingefügt (Opus-Review A3, Empfehlung „zuerst ablehnen“); der Nutzer setzt den Cursor außerhalb. */
export class NestedFenceError extends Error {
  readonly selected: boolean;
  constructor(selected: boolean) {
    super("the cursor or selection is in a code block inside a quote, callout or list");
    this.name = "NestedFenceError";
    this.selected = selected;
  }
}

/** Die Texte rund ums Einfügen; Teil von `AcceptStrings` (`panel-accept`), dort stehen die Feldbeschreibungen. */
export interface InsertStrings {
  appliedAsBlock(where: InsertWhere): string;
  unclosedFence(selected: boolean, atEnd?: boolean): string;
  nestedFence?(selected: boolean): string;
}

const WHERE_EN: Record<InsertWhere, string> = {
  "at-cursor": "Code block inserted at the cursor.",
  "after-block-at-cursor": "Code block inserted after the code block at the cursor.",
  "after-block-at-selection": "Code block inserted after the code block at the selection.",
  "after-selection": "Code block inserted after the selection.",
  "after-frontmatter": "Code block inserted after the front matter.",
};

const WHERE_DE: Record<InsertWhere, string> = {
  "at-cursor": "Codeblock am Cursor eingefügt.",
  "after-block-at-cursor": "Codeblock hinter dem Codeblock am Cursor eingefügt.",
  "after-block-at-selection": "Codeblock hinter dem Codeblock an der Auswahl eingefügt.",
  "after-selection": "Codeblock hinter der Auswahl eingefügt.",
  "after-frontmatter": "Codeblock hinter den Eigenschaften der Notiz eingefügt.",
};

export const INSERT_STRINGS_EN: Required<InsertStrings> = {
  appliedAsBlock: (where) => WHERE_EN[where],
  unclosedFence: (selected, atEnd) => (atEnd ? "The note ends in a code block that is never closed; nothing was appended."
    : selected ? "The selection ends in a code block that is never closed; nothing was inserted." : "The cursor is in a code block that is never closed; nothing was inserted."),
  nestedFence: (selected) => `${selected ? "The selection ends" : "The cursor is"} in a code block inside a quote, callout or list. Nothing was written; move the cursor outside it and try again.`,
};

export const INSERT_STRINGS_DE: Required<InsertStrings> = {
  appliedAsBlock: (where) => WHERE_DE[where],
  unclosedFence: (selected, atEnd) => (atEnd ? "Die Notiz endet in einem Codeblock, der nie geschlossen wird; nichts angehängt."
    : selected ? "Die Auswahl endet in einem Codeblock, der nie geschlossen wird; nichts eingefügt." : "Der Cursor steht in einem Codeblock, der nie geschlossen wird; nichts eingefügt."),
  nestedFence: (selected) => `${selected ? "Die Auswahl endet" : "Der Cursor steht"} in einem Codeblock innerhalb eines Zitats, Callouts oder einer Liste; nichts geschrieben. Setze den Cursor außerhalb davon und versuche es erneut.`,
};

/** Einfügen, ohne Nutzerinhalt zu zerstören: **die Frontmatter ist Sperrzone** (Cursor oder Auswahlende in ihr, auch `0:0` vor ihr: der Text steht hinter ihrer schließenden
 *  `---`-Zeile, `after-frontmatter`; eine Einfügung davor machte sie zur Nicht-Frontmatter, eine in einer YAML-Zeile zerrisse sie). Was Frontmatter ist, sagt Obsidian
 *  selbst (`getFrontMatterInfo`, gemessen 1.15.1: erste Zeile genau `---`, schließende Zeile genau `---`, ein leerer Block zählt, ohne schließende Zeile gibt es keine); `locateFrontmatter` (frontmatter.ts) liest dieselbe Regel für `patchFrontmatter` und `parseFrontmatter` (Pilot `frontmatter-leser`, 2026-11-14). Ein Zaun unter dem Cursor
 *  bzw. am Ende der Auswahl bekommt den Text dahinter (sonst entstünde ein Block im Block); eine Auswahl außerhalb von Frontmatter und Zaun bleibt (Einfügung an ihrem Ende). Ein Zaun, der nie
 *  geschlossen wird, hat kein „dahinter“: `UnclosedFenceError`, nichts geschrieben. Ein Zaun in einem Zitat, Callout oder Listenpunkt (Einzug ab vier Leerzeichen), den der flache Scanner nicht sieht,
 *  wird abgelehnt: `NestedFenceError`, nichts geschrieben (seit 0.86.0). Die Zeilenenden der Notiz bleiben einheitlich (auch beim Einfügen an der Marke und hinter einer Auswahl). Mitten in einer Tabellen-, Zitat- oder Callout-Zeile (und in der offenen `---`-Kopfzeile) fügt der Text am Zeilenende ein, nicht an der Marke; `inline: true` ist für Text, der in die Zeile gehört (ein Link in einer Tabellenzelle): er steht auch dort an der Marke. Gelesen wird nur `view.editor`: ein Befehl ohne `MarkdownView` (Canvas-Karte) übergibt `{ editor }`. */
export function insertAtCursor(view: Pick<MarkdownView, "editor">, text: string, opts?: { inline?: boolean }): InsertWhere {
  const editor = view.editor;
  const value = editor.getValue();
  const lines = value.split(/\r?\n/);
  const selected = editor.somethingSelected();
  const anchor = selected ? editor.getCursor("to") : editor.getCursor();
  const eol = detectEol(value);
  const fmEnd = frontmatterCloseLine(value);
  if (fmEnd !== null && anchor.line <= fmEnd) {
    editor.replaceRange(`${eol}${text.replace(/\r?\n/g, eol)}`, { line: fmEnd, ch: (lines[fmEnd] ?? "").length }, undefined, KEEP_LISTS);
    return "after-frontmatter";
  }
  const fence = findFenceAt(value, anchor.line);
  if (!fence && findNestedFenceAt(value, anchor.line)) throw new NestedFenceError(selected);
  if (fence) {
    if (!fence.closed) throw new UnclosedFenceError(selected);
    editor.replaceRange(`${eol}${text.replace(/\r?\n/g, eol)}`, { line: fence.closeLine, ch: (lines[fence.closeLine] ?? "").length }, undefined, KEEP_LISTS);
    return selected ? "after-block-at-selection" : "after-block-at-cursor";
  }
  // Mitten in einer Zeile, die als Ganzes gelesen wird (Tabellenzeile, Zeile eines Zitats oder Callouts, Zeile einer nie geschlossenen `---`-Kopfzeile), fügt der Text am Zeilenende ein:
  // an der Schreibmarke risse er die Zeile entzwei (die Tabelle verlöre eine Zelle, der Callout eine Zeile). Am Zeilenanfang und -ende bleibt es an der Marke.
  const at = opts?.inline !== true && splitsWholeLine(lines, anchor, fmEnd === null) ? { line: anchor.line, ch: (lines[anchor.line] ?? "").length } : anchor;
  const fitted = text.replace(/\r?\n/g, eol);
  if (selected) {
    editor.replaceRange(fitted, at, undefined, KEEP_LISTS);
    return "after-selection";
  }
  // Nicht `replaceSelection`: bei mehreren Cursorn fügt CodeMirror an jedem ein, an den Nebencursorn ohne die Prüfungen oben (gemessen in Obsidian 1.15.1, `pilot/insert-cursor.ts`:
  // zwei Cursor, zweimal der Block, einer davon mitten in einem Zaun). `replaceRange` am Hauptcursor fügt genau einmal ein, bei einem Cursor wie vorher.
  editor.replaceRange(fitted, at, undefined, KEEP_LISTS);
  return "at-cursor";
}

/** `switched`: in der Ansicht steht nicht mehr diese Notiz zum Bearbeiten. `error`: bei `busy` nennt `error.message` die Notiz. In beiden Fällen ist nichts geschrieben.
 *  `before` und `after` sind der Notiztext vor und nach dem Einfügen (LF). `persisted`: Das Eingefügte steht auf der Platte (`pure/edit-confirmed`). */
export type InsertResult =
  | { kind: "inserted"; where: InsertWhere; before: string; after: string; persisted: boolean }
  | { kind: "switched" }
  | { kind: "error"; reason: EditFailure; error: unknown };

/** `insertAtCursor` für die Zeit nach einem `await`: wartet, bis Obsidian `file` geladen und gesichert hat, fügt in genau dieser Ansicht an ihrer Schreibmarke ein und sichert sofort.
 *  Ein Zaun, der das Einfügen verbietet, wirft wie dort (`fenceRefusal`). `text` darf erst aus der Stelle entstehen (`text(editor)`, im selben Zug wie das Schreiben). */
export async function insertIntoNote(
  ports: WritePorts, view: Pick<MarkdownView, "editor" | "file" | "getMode">, file: TFile, text: string | ((editor: Editor) => string), opts?: { inline?: boolean },
): Promise<InsertResult> {
  const r = await writeInView<InsertWhere>(ports, view, file, (editor) => {
    let change: ViewChange | null = null;
    const where = insertAtCursor({
      editor: {
        getValue: () => editor.getValue(),
        somethingSelected: () => editor.somethingSelected(),
        getCursor: (which?: "from" | "to" | "head" | "anchor") => editor.getCursor(which),
        replaceRange: (piece: string, from: EditorPosition) => { change = { text: piece, from }; },
      } as unknown as Editor,
    }, typeof text === "string" ? text : text(editor), opts);
    return { outcome: where, change };
  });
  return r.kind === "done" ? { kind: "inserted", where: r.outcome, before: r.before, after: r.after, persisted: r.persisted } : r;
}

/** Steht die Marke mitten in einer Zeile, die ein Einschub zerrisse: eine Tabellenzeile (`|`), eine Zeile in Zitat oder Callout (`>`), oder eine Zeile der Kopfzeile einer Notiz, die mit `---`
 *  beginnt und sie nie schließt (`noFrontmatter`; keine Frontmatter nach Obsidians Regel, aber der Nutzer tippt sie gerade: bis zur ersten Leerzeile)? Anfang und Ende der Zeile zählen nicht. */
function splitsWholeLine(lines: string[], at: { line: number; ch: number }, noFrontmatter: boolean): boolean {
  const line = lines[at.line] ?? "";
  if (at.ch <= 0 || at.ch >= line.length) return false;
  if (/^\s*[|>]/.test(line)) return true;
  if (!noFrontmatter || lines[0] !== "---") return false;
  return lines.slice(0, at.line + 1).every((l) => l.trim() !== "");
}

/** 0-basierte Zeile der schließenden `---` der Frontmatter, `null` ohne Frontmatter (Regel und Grenzfälle: `insertAtCursor`). */
function frontmatterCloseLine(value: string): number | null {
  const info = getFrontMatterInfo(value);
  if (!info.exists) return null;
  return value.slice(0, info.contentStart).replace(/\r?\n$/, "").split("\n").length - 1;
}

/** Die Meldung zu einer Ablehnung durch einen Zaun (`UnclosedFenceError`, `NestedFenceError`), sonst `null` (dann gehört der Fehler nicht dem Zaun: weiterwerfen). Für Aufrufer von `insertAtCursor`. */
export function fenceRefusal(error: unknown, strings: Pick<InsertStrings, "unclosedFence" | "nestedFence">): string | null {
  if (error instanceof UnclosedFenceError) return strings.unclosedFence(error.selected, error.atEnd);
  if (error instanceof NestedFenceError) return (strings.nestedFence ?? INSERT_STRINGS_EN.nestedFence)(error.selected);
  return null;
}
