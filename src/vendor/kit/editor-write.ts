// vendored from obsidian-kit@0.171.0, src/pure/editor-write.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// In einen Editor schreiben, ohne Zeilen anzufassen, die das Plugin nicht ändern will. Zwei Teile: der Anlass, mit dem geschrieben wird, und das Ersetzen der kleinsten Spanne.
//
// Der Anlass (`origin`, in CodeMirror `userEvent`) ist der letzte Wert von `editor.replaceRange`, `editor.replaceSelection` und `editor.transaction`. Ohne ihn zählt Obsidian bei „Intelligente Listen“ (ab Werk an)
// die nummerierten Zeilen in und direkt hinter der Änderung neu, auch solche, die das Plugin nicht anfasst: Aus „24. Dezember“ wurde beim Einfügen darüber „6. Dezember“, und das Plugin meldete Erfolg
// (gemessen in Obsidian 1.16.2, Welle 50). Beide Namen stehen nicht in Obsidians Doku, sie sind in `app.js` 1.16.2 gelesen und stehen nur hier. Kennt eine spätere Fassung sie nicht mehr, zählt sie wieder;
// `note-edit` vergleicht deshalb nach dem Schreiben.
import type { EditorHandle } from "./block-writer";

/** Für jeden Schreibzug eines Plugins in einen Editor. So nennt Obsidian sein eigenes Neuzählen, deshalb zählt es danach nicht noch einmal. Es sichert die Notiz wie nach einer Eingabe. Steht die Schreibmarke
 *  direkt hinter `[[` oder `#`, kann dabei die Vorschlagsliste aufgehen. */
export const KEEP_LISTS = "input.renumber";

/** Nur für den Schreiber in `note-edit`: So setzt Obsidian einen Text von der Platte in die Ansicht. Kein eigener Filter Obsidians schreibt mit, aber es merkt die Notiz auch nicht zum Sichern vor. */
export const FROM_DISK = "set";

const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/** Position `offset` im Text als Zeile/Zeichen (UTF-16, wie CodeMirror/Obsidian). */
function posAt(text: string, offset: number): { line: number; ch: number } {
  let line = 0;
  let last = -1;
  for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1)) { line++; last = i; }
  return { line, ch: offset - (last + 1) };
}

/** Ersetzt im Editor nur die Spanne, in der `cur` und `next` sich unterscheiden: Cursor, Auswahl und Undo-Verlauf der übrigen Notiz bleiben. Die Grenzen
 *  liegen nie mitten in einem Surrogatpaar (ein `replaceRange` dorthin zerrisse das Zeichen). */
export function replaceDiff(editor: EditorHandle, cur: string, next: string, origin: string): void {
  let a = 0;
  const max = Math.min(cur.length, next.length);
  while (a < max && cur.charCodeAt(a) === next.charCodeAt(a)) a++;
  // Der gemeinsame Anfang endet zwischen hohem und niedrigem Teil eines Paars: das Paar gehört ganz in die Spanne.
  if (a > 0 && isHigh(cur.charCodeAt(a - 1))) a--;
  let b = 0;
  while (b < max - a && cur.charCodeAt(cur.length - 1 - b) === next.charCodeAt(next.length - 1 - b)) b++;
  // Der gemeinsame Schluss beginnt mit dem niedrigen Teil eines Paars, dessen hoher Teil in der Spanne liegt.
  if (b > 0 && isLow(cur.charCodeAt(cur.length - b))) b--;
  editor.replaceRange(next.slice(a, next.length - b), posAt(cur, a), posAt(cur, cur.length - b), origin);
}
