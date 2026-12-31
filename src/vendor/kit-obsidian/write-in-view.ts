// vendored from obsidian-kit@0.174.0, src/obsidian/write-in-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ein Schreibzug an einer Stelle genau EINER Ansicht (Schreibmarke, Markierung), für die Zeit nach einem `await`: wartet, bis Obsidian die Notiz geladen und gesichert hat, schreibt und sichert sofort.
// `editNote` ändert die Notiz, egal wo sie offen ist; hier zählt die Ansicht, denn eine Schreibmarke gibt es nur in ihr. Steht dort inzwischen etwas anderes, wird nichts geschrieben, auch nicht in die Datei.
// Herkunft: `insertIntoNote` und koda-agent `edit_active_note` (Welle 50, Schreibweg).
import type { Editor, EditorPosition, MarkdownView, TFile } from "obsidian";
import type { WritePorts } from "../kit/block-writer";
import { editConfirmed } from "../kit/edit-confirmed";
import { KEEP_LISTS } from "../kit/editor-write";
import type { EditFailure } from "../kit/note-edit";
import { offsetOfPos } from "../kit/editor-span";

/** `text` ersetzt die Spanne von `from` bis `to`; ohne `to` wird eingefügt. `select: "end"`: Die Schreibmarke steht danach hinter dem Text; sonst bleibt sie, wo CodeMirror sie lässt, und eine ersetzte
 *  Markierung bleibt markiert. */
export interface ViewChange { text: string; from: EditorPosition; to?: EditorPosition; select?: "end" }

/** `switched`: In der Ansicht steht diese Notiz nicht mehr zum Bearbeiten. `error`: bei `busy` nennt `error.message` die Notiz. In beiden Fällen ist nichts geschrieben, bei `write-failed` vielleicht schon.
 *  `before` und `after` sind der Notiztext vor und nach dem Schreiben (LF). `persisted`: Die Änderung steht auf der Platte (`pure/edit-confirmed`). */
export type ViewWrite<T> =
  | { kind: "done"; outcome: T; changed: boolean; before: string; after: string; persisted: boolean }
  | { kind: "switched" }
  | { kind: "error"; reason: EditFailure; error: unknown };

const lf = (text: string): string => text.replace(/\r\n/g, "\n");

/** `place` sagt im selben Zug wie das Schreiben, was wohin kommt (`change: null`: nichts), und darf mehrmals laufen. Ein Wurf darin schreibt nichts und kommt unverändert an. */
export async function writeInView<T>(
  ports: WritePorts, view: Pick<MarkdownView, "editor" | "file" | "getMode">, file: TFile, place: (editor: Editor, before: string) => { outcome: T; change: ViewChange | null },
): Promise<ViewWrite<T>> {
  const here = (): boolean => view.file === file && view.getMode() === "source";
  let put = (): void => undefined;
  // Nur diese Ansicht, auch wenn die Notiz noch in einer anderen steht. Der Pfad kommt jedes Mal von der Datei, sie kann beim Warten umbenannt werden.
  const own: WritePorts = {
    editorFor: () => (here() ? { getValue: () => lf(view.editor.getValue()), replaceRange: () => { put(); } } : null),
    settled: () => ports.settled?.(file.path) ?? null,
    ...(ports.busyText === undefined ? {} : { busyText: ports.busyText.bind(ports) }),
    ...(ports.isUtf8 === undefined ? {} : { isUtf8: () => ports.isUtf8?.(file.path) ?? Promise.resolve(true) }),
    ...(ports.notUtf8Text === undefined ? {} : { notUtf8Text: ports.notUtf8Text.bind(ports) }),
    ...(ports.alteredText === undefined ? {} : { alteredText: ports.alteredText.bind(ports) }),
    ...(ports.setText === undefined ? {} : { setText: (_path: string, _editor: unknown, next: string) => { ports.setText?.(file.path, view.editor, next); } }),
    ...(ports.save === undefined ? {} : { save: () => ports.save?.(file.path, view.editor) ?? Promise.resolve() }),
    // Steht die Notiz nicht mehr hier, wird auch über die Datei nichts geschrieben.
    vault: { read: () => ports.vault.read(file.path), process: (_path, fn) => { fn(""); return Promise.resolve(); } },
  };
  const r = await editConfirmed<{ outcome: T; before: string; after: string } | null>(own, file.path, (before) => {
    if (!here()) return { outcome: null, next: null };
    const { editor } = view;
    const { outcome, change } = place(editor, before);
    if (change === null) return { outcome: { outcome, before, after: before }, next: null };
    const from = offsetOfPos(before, change.from) ?? before.length;
    const to = change.to === undefined ? from : offsetOfPos(before, change.to) ?? before.length;
    const text = lf(change.text);
    const after = before.slice(0, from) + text + before.slice(to);
    put = () => {
      editor.replaceRange(change.text, change.from, change.to, KEEP_LISTS);
      if (change.select === "end") editor.setCursor(editor.offsetToPos(from + text.length));
    };
    return { outcome: { outcome, before, after }, next: after };
  });
  if (r.kind === "error") return r;
  return r.outcome === null ? { kind: "switched" } : { kind: "done", ...r.outcome, changed: r.changed, persisted: r.persisted };
}
