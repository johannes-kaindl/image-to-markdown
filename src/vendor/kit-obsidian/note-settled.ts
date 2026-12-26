// vendored from obsidian-kit@0.171.2, src/obsidian/note-settled.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Steht die Notiz noch fertig geladen in ihrer Ansicht? Wer nach einem `await` (Anhang geschrieben, Anfrage beantwortet) in den Editor schreibt, fragt das zuerst.
// Gelesen an Obsidian 1.16.2: Beim Wechsel sichert die Ansicht erst die alte Notiz und leert dann den Editor, und bis dahin nennt `view.file` noch die alte. Wer in dieser Zeit einfügt, verliert den Text
// ohne Meldung, und Obsidian reicht den geleerten oder fremden Editorinhalt an andere Ansichten der neuen Notiz weiter, die ihn sichern. `view.file` und `getMode()` allein genügen deshalb nicht.
// Herkunft: local-image-generator (Welle 50, Review-Urteil 51, bild-1 und bild-7).

import { MarkdownView, type App, type TFile } from "obsidian";

const ROUNDS = 20;

/**
 * Wartet, bis in `view` nichts mehr geladen oder gesichert wird, und sagt, ob dort `file` steht. `false` auch, wenn die Notiz nicht lesbar ist oder die Ansicht nicht zur Ruhe kommt.
 * Danach `view.file` und `getMode()` prüfen und OHNE weiteres `await` schreiben.
 *
 * Eine Runde ist ein `vault.read`: Der Vault arbeitet der Reihe nach, was vorher begann, ist danach fertig. Was erst während der Runde begann, zeigt sich an `data` (geladen, geleert) oder an `saving`
 * (Sichern vor dem Wechsel). `saving` steht nicht in Obsidians Typen; fehlt es einmal, zählt nur ein Text, der schon auf der Platte steht.
 */
export async function noteSettled(app: App, view: MarkdownView, file: TFile): Promise<boolean> {
  for (let i = 0; i < ROUNDS && view.file === file; i++) {
    const before = view.data;
    const { path } = file;
    let saved: string;
    // Umbenannt, während das Lesen wartete: Unter dem alten Pfad liegt nichts mehr, die Notiz ist aber dieselbe.
    try { saved = await app.vault.read(file); } catch { if (file.path !== path) continue; return false; }
    const { saving } = view as { saving?: unknown };
    if (view.file === file && view.data === before && (saving === false || (saving === undefined && before === saved))) return true;
  }
  return false;
}

/** Reicht den Text von `view` an die anderen Bereiche derselben Notiz weiter. Obsidian tut das 10 ms nach einer Änderung, ein Sichern davor hebt es aber auf (`save` setzt `data`, danach sieht die Weitergabe keine
 *  Änderung mehr): Der andere Bereich zeigt dann den alten Text, bis das Schreiben fertig ist, und wer solange dort tippt, sichert ihn zurück. Obsidian ruft in `saveFrontmatter` selbst erst `onInternalDataChange`,
 *  dann `save`. Die Methode steht nicht in seinen Typen; fehlt sie, bleibt es bei Obsidians Takt. Nicht, solange die Ansicht lädt oder wechselt: Dann gehört ihr Text nicht sicher zu dieser Notiz. */
function passOn(view: MarkdownView): void {
  const { saving, onInternalDataChange } = view as { saving?: unknown; onInternalDataChange?: unknown };
  if (typeof onInternalDataChange === "function" && saving !== true && (view.data as unknown) !== null) onInternalDataChange.call(view);
}

/** Sichert `view` sofort, aber erst, wenn sie den Stand auf der Platte kennt. Hat gerade jemand anders die Datei geändert (`vault.process`, `processFrontMatter`, der Abgleich), lädt die Ansicht das erst
 *  einige Millisekunden später nach, und ein Sichern dazwischen überschriebe die Änderung ohne Meldung. Kommt der Stand nicht an, bleibt der Text ungesichert stehen und Obsidian mischt ihn selbst.
 *  Grenze: Schreibt ein anderes Programm an Obsidian vorbei in die Datei, bleiben zwischen Lesen und Sichern wenige Millisekunden offen. `lastSavedData` und `TFile.saving` stehen nicht in Obsidians Typen;
 *  fehlt eines, sichert Obsidian in seinem Takt. Befund und Weg: Review-Urteil 70 (Welle 50). */
export async function saveSeen(app: App, view: MarkdownView): Promise<void> {
  const { file } = view;
  passOn(view);
  for (let i = 0; file !== null && i < ROUNDS && view.file === file; i++) {
    let disk: string;
    try { disk = await app.vault.read(file); } catch { return; }
    if (view.file !== file) return;
    const { saving, lastSavedData } = view as { saving?: unknown; lastSavedData?: unknown };
    // Ab hier ohne `await`: Niemand schreibt, und die Ansicht kennt die Platte. Wer jetzt noch dazukommt, stellt sich hinter dem Sichern an und liest dessen Stand.
    if ((file as { saving?: unknown }).saving === 0 && saving !== true && lastSavedData === disk) { passOn(view); await view.save(); return; }
  }
}

/** So lange wird höchstens gewartet (ms), auch wenn ein Lesen oder Sichern gar nicht zurückkommt. */
const QUIET_LIMIT_MS = 10_000;

interface OpenNote { view: MarkdownView; file: TFile; busy: boolean; unsaved: boolean }

function openNotes(app: App, path: string): OpenNote[] {
  const out: OpenNote[] = [];
  for (const leaf of app.workspace.getLeavesOfType("markdown")) {
    const { view } = leaf;
    if (!(view instanceof MarkdownView) || view.file?.path !== path) continue;
    // `saving`, `dirty` und `working` (der Reiter wechselt gerade) stehen nicht in Obsidians Typen; `data` ist `null`, solange die Notiz lädt.
    const state = view as { saving?: unknown; dirty?: unknown };
    const busy = state.saving === true || (view.data as unknown) === null || (leaf as { working?: unknown }).working === true;
    out.push({ view, file: view.file, busy, unsaved: state.dirty === true });
  }
  // Ungesicherter Text stört nicht, wenn die Notiz nur in einem Bereich im Bearbeitungsmodus steht: Geschrieben wird in denselben Editor. In mehreren Bereichen und im Lesemodus schriebe Obsidian beim
  // Wechsel den alten Stand über das, was inzwischen dazukam.
  const [only, ...more] = out;
  return only !== undefined && more.length === 0 && only.view.getMode() === "source" ? [{ ...only, unsaved: false }] : out;
}

const quiet = (open: OpenNote[]): boolean => !open.some((o) => o.busy || o.unsaved);

/** `null`, wenn keine Ansicht der Notiz `path` lädt, sichert oder wechselt; sonst das Warten darauf: `true` = ruhig, `false` = kam nicht zur Ruhe, dann nichts schreiben.
 *  Steht die Notiz in mehreren Bereichen, wird ungesicherter Text dabei zuerst gesichert. */
export function noteQuiet(app: App, path: string, limitMs = QUIET_LIMIT_MS): Promise<boolean> | null {
  if (quiet(openNotes(app, path))) return null;
  return new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => { resolve(false); }, limitMs);
    void untilQuiet(app, path).catch(() => false).then((done) => { window.clearTimeout(timer); resolve(done); });
  });
}

async function untilQuiet(app: App, path: string): Promise<boolean> {
  for (let i = 0; i < ROUNDS; i++) {
    const open = openNotes(app, path);
    if (quiet(open)) return true;
    // Eine Ansicht nach der anderen, und nie, während eine andere sichert: Jede muss den Stand der vorigen erst nachladen, sonst überschreibt sie ihn.
    const unsaved = open.some((o) => o.busy) ? undefined : open.find((o) => o.unsaved);
    if (unsaved !== undefined) await saveSeen(app, unsaved.view);
    await Promise.all(open.map((o) => noteSettled(app, o.view, o.file)));
  }
  return false;
}
