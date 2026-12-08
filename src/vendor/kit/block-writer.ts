// vendored from obsidian-kit@0.136.0, src/pure/block-writer.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: 3d-codeblocks `src/obsidian/block-writer.ts` (Kit-Kandidat seit 2026-07-25 laut
// Dach-REGISTRY, gehoben 2026-11-02 ins Kit nach Bibliothek-ab-Eins fuer svg-studio). Inhalt
// unveraendert uebernommen: kein obsidian-Import, die Obsidian-Seite steht in
// `../obsidian/write-ports.ts`. Der Guard (Fingerabdruck von Rumpf und Fence statt Vertrauen
// auf `getSectionInfo`) ist die Domaenen-Annahme dieses Moduls: Codeblock-Zeilen einer Notiz.
// Einzige Abweichung: Indexzugriffe tragen `?? ""`, weil das Kit `noUncheckedIndexedAccess` setzt;
// die Stellen sind durch die davor laufende Zeilenpruefung bereits im Bereich, das Verhalten bleibt.
//
// ## Seit Welle 42: der Vergleich und der neue Text kommen aus code-kit `pure/fence-body`
//
// `writeBlockBody` ruft `replaceFenceBody`, `replaceLines` ruft `replaceLinesIfUnchanged`; die eigenen Helfer (Zaunzeile, Zeilenenden, BOM) stehen jetzt dort. Neu gegen vorher, nur beim
// Rumpf: die Zeile an `lineEnd` muss den Block schliessen (oder die leere letzte Zeile eines nie geschlossenen Blocks sein), und keine Zeile des neuen Rumpfs darf ihn schliessen
// (Opus-Review Welle 42, F1: eine Modellantwort brach aus dem Block aus). Beides wirft `BlockChangedError`.
//
// Schreibt den Rumpf eines Codeblocks zurueck in die Notiz — zweigleisig.
//
// 1. Notiz in einem sichtbaren Editor offen → `replaceRange`, damit Strg+Z wirkt.
// 2. Sonst → `vault.process` (atomar, funktioniert auch im Lesemodus).
//
// Beide Wege pruefen VOR dem Schreiben, ob an der gemerkten Stelle noch der Block
// steht, den wir gerendert haben. `getSectionInfo` kann veraltet sein, wenn
// zwischenzeitlich getippt wurde — ohne diese Pruefung wuerden fremde Zeilen
// ueberschrieben. Das ist der gefaehrlichste Fehler dieses Features und wird
// durch Vergleich statt durch Vertrauen ausgeschlossen.

// ## Seit der Aufnahme von K9 Etappe 2 ueber `editAtomic` (`./note-edit`)
//
// `writeBlockBody` und `replaceLines` tragen die Zweigleisigkeit (Editor, sonst `vault.process`) nicht mehr selbst: beide uebergeben `editAtomic` eine `decide`, die den Fingerabdruck
// prueft und den ganzen neuen Text liefert. Die Signaturen sind unveraendert, beide werfen `BlockChangedError`, wenn die Stelle nicht mehr passt; ein
// Wurf von `vault.process` kommt unveraendert beim Aufrufer an (wie vorher). Aufrufer ausserhalb des Kits: `3d-codeblocks` (`block-child.ts`, `shapes-convert.ts`), `json-editor`
// (`repair-flow.ts`), siehe MIGRATION.
//
// Vier Verhaltensaenderungen, jede mit Grund (Schreibvertrag `editAtomic`, Zusagen Z1 bis Z8):
// 1. **Differenzspanne statt Rumpfspanne (Z4).** Auf dem Editorweg ersetzt ein `replaceRange` nur die Spanne, in der sich alter und neuer Text unterscheiden, nicht den ganzen Rumpf:
//    Schreibmarke und Auswahl ausserhalb der Aenderung bleiben, es entsteht ein Undo-Schritt. Grund: derselbe Schreiber wie fuer jede andere Nutzernotiz; ein eigener Weg haette
//    keine andere Aufgabe.
// 2. **Kein Vorlesen auf dem Vault-Weg (Z1).** Vorher las `writeBlockBody` erst `vault.read`, pruefte, und pruefte im `process` ein zweites Mal. Jetzt gibt es nur die Pruefung
//    im `process`-Callback (die zweite war die, die zaehlte). Grund: ein Lesen ohne Schreiben im selben Zug ist ein Fenster, kein Schutz.
// 3. **`\r` im Editortext fuehrt auf den Vault-Weg (Z2).** Enthaelt `getValue()` ein `\r`, stimmen Editor-Offsets und Rohtext nicht sicher ueberein; `editAtomic` schreibt dann ueber
//    `vault.process`. Im echten Obsidian kommt der Fall nicht vor (`getValue()` liefert immer LF, Pilot `note-edit` P5); die Fake-Editoren der Tests liefern ihn.
// 4. **Dieselbe Zeilenende-Regel auf beiden Wegen.** Vorher gaben der Editor- und der Vault-Weg von `replaceLines` der letzten Ersatzzeile verschiedene Zeilenenden (Editor: nie ein `\r`,
//    Vault: das `\r` bleibt, solange hinter dem Bereich noch Text steht). Jetzt gilt die Regel des Vault-Wegs, weil `decide` einen Weg nicht kennt. Der Test
//    „editor path: lone \r …“ erwartet deshalb `"Y\r"` statt `"Y"`.
//
// `persistWaitMs: 0`: Weder `writeBlockBody` noch `replaceLines` wartet darauf, dass Obsidian den Editor auf die Platte speichert (rund 2 s). Die Aufrufer melden sofort, und sie haben
// keine `opts`; wer danach von der Platte liest, wartet selbst.
//
// **Undo-Abstand (Pilot `note-edit` P9, Obsidian 1.15.1, siehe Kopf von `note-edit.ts`):** Folgt das Schreiben ueber den Editorweg etwa 100 ms auf eine Tastatureingabe, nimmt Strg+Z das
// Getippte mit zurueck; bei 600 ms und 2000 ms Abstand nur die Aenderung des Kits. Wo dazwischen die Grenze liegt, ist ungemessen. Ein Klick auf Uebernehmen liegt in der Regel ueber 600 ms
// nach der letzten Tastatureingabe, ein Block-Ersatz aus `block-child.ts` (3d-codeblocks, Speichern-Knopf) ebenso: keine Bauaenderung, nur benannt.
// Dazu: `vault.process` arbeitet auf dem Text der PLATTE; ein Block-Ersatz ueber `vault.process` landete bei ungespeicherter Eingabe neben dem Getippten in falscher Reihenfolge
// (7 von 7 Laeufen, kein Verlust). Das ist ein zusaetzlicher Grund fuer den Editorweg.
//
// **Wohin `beforeWrite` gehoert:** nicht hierher. `editAtomic` kennt keinen asynchronen Haken (er brauchte ein `await` im einen Zug); den Schnappschuss vor dem Ueberschreiben setzt
// `acceptIntoBlock` in `panel-accept` davor, mit dem Stand von `locateBlock`.

import { replaceFenceBody, replaceLinesIfUnchanged } from "./fence-body";
import { editAtomic, type EditDecision, type EditResult } from "./note-edit";

/** Zeilen des Blocks: `lineStart` ist die ```-Zeile, `lineEnd` die schliessende. */
export interface BlockLocation {
  path: string;
  lineStart: number;
  lineEnd: number;
  // Sprache der eroeffnenden Fence (z. B. "3d"). Zusatzpruefung neben dem Rumpf:
  // bei einem leeren Rumpf ist der Fingerabdruck sonst fuer JEDEN Block an dieser
  // Zeile identisch (die leere Zeichenkette) -- eine veraltete Position, die
  // zufaellig auf einen fremden ```python- oder ```mermaid-Block zeigt, wuerde den
  // Guard sonst passieren.
  fence: string;
}

export interface EditorHandle {
  getValue(): string;
  replaceRange(
    text: string,
    from: { line: number; ch: number },
    to: { line: number; ch: number },
  ): void;
}

export interface VaultPort {
  read(path: string): Promise<string>;
  process(path: string, fn: (text: string) => string): Promise<void>;
}

export interface WritePorts {
  /** Editor der Datei, wenn sie in einem sichtbaren Blatt offen ist — sonst `null`. */
  editorFor(path: string): EditorHandle | null;
  vault: VaultPort;
}

export class BlockChangedError extends Error {
  constructor() {
    super("Note changed — view not saved");
    this.name = "BlockChangedError";
  }
}

type Verdict = "ok" | "changed";

/** Der ganze neue Text oder die Ablehnung, wie `editAtomic` sie erwartet. */
function decided(next: string | null): EditDecision<Verdict> {
  return next === null ? { outcome: "changed", next: null } : { outcome: "ok", next };
}

/** Ergebnis von `editAtomic` in die Zusage der Schreiber uebersetzen: Fehler des Schreibens kommen unveraendert an, eine nicht mehr passende Stelle ist `BlockChangedError`. */
function settle(r: EditResult<Verdict>): void {
  if (r.kind === "error") throw r.error;
  if (r.outcome === "changed") throw new BlockChangedError();
}

/** Rumpf des Blocks ersetzen. Wirft `BlockChangedError`, wenn code-kit `replaceFenceBody` ablehnt: Zaunsprache oder Rumpf passen nicht mehr, `loc.lineEnd` schliesst den Block
    nicht, oder eine Zeile von `nextBody` wuerde ihn schliessen. Wer das Letzte ehrlich melden will, fragt vorher code-kit `fences` `closesFence`. */
export async function writeBlockBody(
  ports: WritePorts,
  loc: BlockLocation,
  expectedBody: string,
  nextBody: string,
): Promise<void> {
  settle(
    await editAtomic<Verdict>(
      ports,
      loc.path,
      // Geprueft wird gegen den Text, ueber den geschrieben wird (Z1): kein Fenster zwischen Pruefen und Schreiben.
      (content) => decided(replaceFenceBody(content, loc, expectedBody, nextBody)),
      { persistWaitMs: 0 },
    ),
  );
}

/** Ganze Zeilen `from..to` (0-basiert, inklusive) ersetzen — fürs Umwandeln Block ↔ Datei,
    wo sich die Sprache des Zauns ändert und `writeBlockBody` deshalb nicht reicht. Dieselbe
    Vorsicht wie dort: stimmt der Bereich nicht mehr, wird nichts geschrieben. Eine leere
    Ersetzung ergibt EINE leere Zeile (kein Zeilenverlust). Zeilen ausserhalb des Bereichs
    bleiben byte-identisch; die Ersatzzeilen tragen den dominanten Stil der Notiz
    (irgendwo \r\n → CRLF, sonst LF). */
export async function replaceLines(
  ports: WritePorts,
  path: string,
  from: number,
  to: number,
  expected: string,
  replacement: string,
): Promise<void> {
  settle(await editAtomic<Verdict>(ports, path, (current) => decided(replaceLinesIfUnchanged(current, from, to, expected, replacement)), { persistWaitMs: 0 }));
}
