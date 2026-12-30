// vendored from obsidian-kit@0.172.0, src/obsidian/panel-accept.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: 3d-codeblocks `src/obsidian/panel-accept.ts:20-287` (Übernehmen im Prompt-Panel, Spec Modell per Prompt § 6.3/§ 5), dazu
// `json-editor/src/obsidian/repair-flow.ts:70-76` (Anhangpfad nie überschreiben, Text und binär) — Kit-Kandidat aus der Extraktionsprüfung SVG Studio
// (2026-11-02, Gegenleser K6). Das Format steckt in `AcceptSpec` (Zaun-Sprache, Berechnung, Prüfung, Haken vor dem Schreiben), die Texte in
// `AcceptStrings`; das Kit hat kein `t()`.
//
// ## Was das Modul tut
//
// `acceptPanel(env, spec, target, kind, where?)` schreibt das Ergebnis eines Prompt-Panels dorthin, wo es hingehört: in einen Codeblock einer Notiz
// (`target.kind === "block"`), in eine Datei (`"file"`) oder, für das Ziel `new`, in einen neuen Block am Cursor oder in eine neue Anhangdatei samt
// Verweis. Es **wirft nie**; jede Unsicherheit ist eine Ablehnung mit Meldung und ohne Schreibversuch (Datenschutz vor Komfort, die Nutzernotiz ist
// fremder Inhalt). Alles oder nichts: `compute` liefert den ganzen Text oder ein Problem.
//
// - **Block:** der Block wird nur geschrieben, wenn seine Zeilen, seine Sprache UND sein Rumpf noch die sind, die der Nutzer angeklickt hat
//   (`locateBlock`, Fingerabdruck wie in REGISTRY „Zeilenbasiertes Ziel braucht einen Inhalts-Fingerabdruck“): Zeilennummern allein treffen nach
//   einer Änderung darüber einen anderen Block. Geschrieben wird über `editAtomic` (Editor mit Strg+Z, sonst `vault.process`), das den Rumpf
//   ein zweites Mal vor dem Schreiben prüft. **Vor dem Ersetzen läuft `spec.beforeWrite(path, alterNotiztext)` (K9 Etappe 2a, siehe „Schnappschuss-Regel“).** **Wiederfinden (0.80.1):** steht der Block unverändert woanders (der Nutzer tippt während des Laufs eine Zeile
//   darüber), findet `locateBlock` ihn nach Inhalt, aber nur bei **genau einem** Zaun gleicher Sprache, Länge und gleichen Rumpfs; die neue Lage kommt als
//   `retarget` zurück (auch bei `unchanged`). Zwei gleiche Blöcke bleiben `blockMoved`, ein geänderter Rumpf bleibt `blockChanged`.
//   **Im echten Obsidian gemessen (1.15.1, Live Preview, `pilot/insert-cursor.ts`, 2026-11-12):** ein getippte Zeile über dem Block (`Input.insertText`) steht sofort im Editor (`editorFor(path).getValue()`), die Datei im Vault erst später: deshalb liest `readNoteText` zuerst den Editor. Der Block wird wiedergefunden (`retarget` +1 Zeile), Cmd+Z (und `editor.undo()`) stellt den Rumpf wieder her; zwei gleiche Blöcke bleiben `blockMoved`; ein Block in Callout oder Zitat wird abgelehnt (`blockMoved`, nichts geschrieben). Messfalle: `executeCommandById("editor:undo")` nahm im Treiber nicht einmal ein einfaches Tippen zurück, die Taste und die Editor-API schon.
// - **Datei:** lesen, `compute(aktueller Text)`, `checkWrite`, dann `beforeWrite(path, alterText)` (der Haken für den Schnappschuss, `file-snapshot`),
//   dann `vault.process`, das nur schreibt, wenn die Datei seit dem Lesen unverändert ist. Wirft `beforeWrite`, wird nichts geschrieben: ein
//   Schreibvorgang ohne Rückweg findet nicht statt.
// - **Prüfung vor dem Schreiben (Welle 42, K-B):** trägt der Spec `review` (etwa `createChangeReviewHook` aus `change-review`), prüft der Nutzer jede Änderung, bevor etwas überschrieben wird, an denselben drei
//   Stellen wie der Haken (Block, Datei, Markierung), nach den Ablehnungen und VOR `beforeWrite`. Geschrieben wird das Ergebnis des Hakens (`apply`), das dieselben Prüfungen (`checkWrite`, Zaun) noch einmal besteht;
//   nach dem Dialog wird das Ziel neu gelesen, der Schnappschuss trägt den Stand von dann, und eine Änderung dazwischen schreibt nichts. `revise` und `cancel` schreiben nichts (`ok: false`); die Rückmeldung steht
//   in jedem Ausgang in `AcceptOutcome.feedback`. Beim reinen Hinzufügen (neuer Block, neue Datei, neue Notiz) wird nicht geprüft: dort wird nichts überschrieben. Seit K-C bekommt der Haken `scope` (Datei, Block, Markierung) und `savesBefore` (`spec.beforeWrite` gesetzt); für „In der Notiz prüfen“ (`in-note-review`) ist das Geschriebene der Text mit Marken, und `message` des Urteils ersetzt die Erfolgsmeldung.
// - **Neu:** der Schreibweg ist ausdrücklich (`where`, siehe unten) oder, für Aufrufer aus dem Altbestand, `acceptAs` der Einstellung (`block`, `file`, `ask` → `env.choose()`); ein Spec ohne `newFile` kennt ohne `where` nur den Block und fragt nie.
//
// ## Seit K9 Etappe 2a (Welle 36): Schnappschuss-Regel, `where`, `retarget` für Neues
//
// - **Schnappschuss-Regel.** `spec.beforeWrite(path, alterText)` läuft vor **jedem Überschreiben von vorhandenem Inhalt**: beim Ersetzen einer Datei (schon vorher) und beim Ersetzen eines Blocks (neu), mit dem **ganzen alten Notiztext**,
//   nach allen Ablehnungen (`compute`, `checkWrite`/`refuse`, `closesFence`, Fingerabdruck) und direkt vor dem Schreiben: ein Schnappschuss ohne Schreiben wäre Platzverbrauch. Wirft der Haken, wird nichts geschrieben, und die Meldung kommt über
//   `couldNotApply`. **Kein Haken** beim reinen Hinzufügen: Einfügen an der Schreibmarke, neue Datei, und `appendToNote` im Lesemodus (es hängt nur an und überschreibt nichts; ein Schnappschuss entfiele also; das `retarget` auf den angehängten Block liefert es trotzdem, siehe „`retarget` für Neues“). Den Haken setzt der Rahmen ein: `snapshotBeforeWrite(app, pluginId, failed)` macht aus `snapshotFile` einen Haken, dessen `ok: false` ein Wurf ist; ein Plugin kann ihn so nicht auslassen. Der Fingerabdruck des Blocks bleibt der Rumpf:
//   Tippen außerhalb des Blocks zwischen Haken und Schreiben verhindert das Schreiben nicht, der Schnappschuss trägt dann den Stand von `locateBlock` (sicher den alten Rumpf, den Rest im Stand von dort).
// - **CRLF-Notiz offen im Editor.** `locateBlock` liest mit `readNoteText`; ist die Notiz im Quellmodus offen, ist das der Editorstand (LF, gegebenenfalls ungespeichert), nicht die Bytes der Platte. Der Schnappschuss trägt dann diesen Stand: gewollt, denn überschrieben
//   wird der Editorstand; eine geschlossene CRLF-Notiz sichert die Platte mit ihrem CRLF. (Obsidian speichert eine offene CRLF-Notiz ohnehin als LF, siehe Kopf von `note-edit.ts`, P5.)
// - **`where`.** `acceptPanel(env, spec, target, kind, where?)`: für das Ziel `new` legt `where` (`"block"` am Cursor, `"file"` als Anhang) den Schreibweg ausdrücklich fest; mit `where` werden `env.settings` und `env.choose` nie gerufen. Beide sind optional und nur noch für Aufrufer
//   ohne `where`; fehlen sie dort, gilt `"block"`. Der Rahmen kennt die Einstellung seines Plugins nicht und übergibt `where` immer.
// - **`retarget` für Neues.** Eine neue Datei liefert `retarget: { kind: "file", path, label: <Dateiname> }` in jedem `ok`-Ausgang nach dem Anlegen (auch ohne gesetzten Verweis: das Panel arbeitet auf der Datei weiter, statt eine zweite anzulegen); ein neuer Block liefert
//   `retarget` auf den eingefügten Zaun, **auch im Lesemodus mit `readingMode: "append"`** (der Text wird aus dem Pfad der Notiz gelesen, in die angehängt wurde, vorher und nachher; wechselt die aktive Notiz währenddessen, bleibt das Ziel in der beschriebenen; ohne diese Zeile sprang der Halter auf „neu“ und die nächste Runde legte ein zweites Bild an; verlorene Fähigkeit gegenüber svg-studio `d67cfd4`) (`blockAfterInsert`, aus `svg-studio/src/obsidian/accept.ts` hierher verschoben; Text vorher und nachher mit `readNoteText`, kein Treffer heißt kein `retarget`, nichts geraten). Die Beschriftung des Blocks kommt von
//   `spec.blockLabel?(path, openLine, body)`, Standard `<Notizname ohne .md>:<Zeile + 1>` (nicht formatneutral: svg-studio zeigt `Notiz:Zeile`, 3d-codeblocks den Titel der Form). Grund: svg-studio erfuhr den Pfad einer neuen Datei bisher nur, indem es die Meldungstexte des Bausteins abfing.
// - **Frontmatter ist Sperrzone (0.79.2):** `insertAtCursor` setzt den Text hinter die schließende `---`-Zeile, wenn der Cursor (bei einer Auswahl: deren Ende) in oder vor der Frontmatter
//   steht (`0:0`, eine YAML-Zeile). Was Frontmatter ist, sagt Obsidians `getFrontMatterInfo`; gemessen in 1.15.1: Obsidian öffnet eine Notiz mit Frontmatter mit dem Cursor auf der ersten Zeile
//   DAHINTER, `0:0` ist der Ausnahmefall (Strg+Pos1, Klick in den YAML-Text). Entscheidung „dahinter einfügen statt ablehnen“: Begründung im CHANGELOG 0.79.2.
// - **Lesemodus:** `view.editor` ist dort nicht der Puffer, den Obsidian zeigt; ein `replaceRange` verpuffte lautlos. `readingMode: "refuse"` lehnt ab,
//   `"append"` hängt den Text am Notizende an (`editAtomic`: über den Editor, wenn die Notiz daneben zum Bearbeiten offen steht, sonst `vault.process`) und sagt das in der Meldung.
// - **Notizwechsel:** Die Notiz ist die vom Klick. Bis dort etwas eingefügt wird, kann im selben Tab eine andere stehen, oder Obsidian sichert die alte noch und leert danach den Editor. Im Quellmodus wartet das Modul
//   deshalb alle Ansichten der Notiz ab (`insertIntoNote`, `note-settled`) und schreibt nur, wenn sie dann noch in der vom Klick zum Bearbeiten steht. Sonst wird nichts eingefügt: Ein Block endet als `ok: false` (`noteSwitched`, die Runden bleiben),
//   eine neue Datei bleibt bestehen, und die Meldung nennt ihren Pfad ohne Verweis (`savedFileNoReference`, `note-changed`).
// - **Nur Text in UTF-8 (Welle 50, Urteil 56):** Jeder Weg in eine vorhandene Datei schreibt sie im Ganzen neu, auch Block, Markierung, Anhängen und das Einfügen in den offenen Editor. Eine Datei in Latin-1 oder UTF-16
//   liest Obsidian mit Ersatzzeichen, und die stünden danach statt der Umlaute in der Datei und im Stand davor. Deshalb gehen vor allem anderen ihre Bytes durch `strictText`: Kein UTF-8 heißt Ablehnung (`notText`), ohne
//   Dialog, ohne Schnappschuss, ohne Schreiben. Lassen sich die Bytes nicht lesen, wird auch nichts geschrieben (`couldNotApply`).
// - **Erfolg heißt „gesichert“ (Welle 50):** Nach jedem Schreiben wird die Notiz sofort gesichert, und das Panel wartet, bis der Text auf der Platte steht (im Normalfall ein Schreiben und ein Lesen, gemessen im Nachbau
//   4 bis 16 ms; nur wenn das Sichern scheitert, bis zu 3 s). Kommt er nicht nachweislich dort an, ist das kein Erfolg (`notSaved`, `ok: false`, die Runden bleiben): Obsidian zeigt den Text dann nur noch im Editor, und beim
//   Schließen wäre er weg. Lädt oder sichert Obsidian die Notiz auch nach dem Warten noch, wird nichts geschrieben, und die Meldung nennt sie (`NoteBusyError`).
// - **`compute` und die Meldungen:** `problem` aus `compute` (etwa aus `acceptChain` von code-kit `panel-session`, dessen Probleme englisch sind) geht
//   unverändert durch `strings.notApplied(problem)`; das Modul übersetzt oder verändert es nicht.
//
// - **Grenzen, die der Aufrufer kennt (Opus-Review 2026-11-04):** (1) **Keine Sperre gegen einen zweiten Aufruf.** Block und Datei lehnen einen gleichzeitigen zweiten
//   Aufruf ab (`noteChanged`: der Fingerabdruck bzw. der Datei-Stand trägt), das Ziel `new` schreibt aber zweimal. Der Aufrufer sperrt den Knopf während des Laufs und
//   leert die Runden nach einem Erfolg. (2) **Leser und Schreiber lesen nicht dasselbe (seit code-kit 0.78.0).** `locateBlock` liest mit `listFences` flach und sieht seit 0.78.0 auch einen Zaun auf der Zeile eines Listenmarkers
//   (`- ```svg`, `1. ```svg`, Tilde); sein Rumpf trägt den Einzug des Punkts nicht. `Fence` hat dafür kein Feld, und der Schreiber (`writeBlockBody`, `replaceLines`) prüft die Öffnungszeile mit `FENCE_LINE` und kennt nur eine
//   Zeile, die mit dem Zaun beginnt. Schriebe `acceptPanel` dorthin, läge der Schnappschuss schon, und `writeBlockBody` würfe `BlockChangedError`, übersetzt in die irreführende Meldung `noteChanged`. Deshalb lehnt
//   `acceptIntoBlock` einen Block, dessen Öffnungszeile (gelesen aus dem Notiztext) nach dem Leerraum nicht mit dem Zaun beginnt, ausdrücklich ab (`strings.blockInList`, Standard `BLOCK_IN_LIST_TEXT`): vor `compute`,
//   `checkWrite` und `beforeWrite`, ohne Schnappschuss, ohne Schreiben. Lesen darf der Rahmen den Block weiter (`readBlockText`, `retarget`, Vorschau). Ein späterer Schreibweg für Listenblöcke bräuchte den Einzug
//   des Punkts als Wert, den `Fence` trägt. Ein Zaun in einem **Zitat oder Callout** (`> ```js`, `> - ```js`) sieht `locateBlock` weiterhin nicht (`blockMoved`, nichts geschrieben), ebenso einen mit vier und mehr
//   Leerzeichen Einzug ohne Listenpunkt; Einfügen am Cursor dort lehnt `insertAtCursor` seit 0.86.0 ab (`NestedFenceError`, `findNestedFenceAt`), statt im Zaun des Zitats zu landen.
//   (3) Bei mehreren Cursorn (Mehrfachauswahl) fügt `insertAtCursor` seit 0.86.0 nur am Hauptcursor ein (`replaceRange` statt `replaceSelection`; gemessen 1.15.1: `replaceSelection` fügte an jedem Cursor ein).
// Nicht Teil des Bausteins: **ungespeicherte Puffer einer Plugin-eigenen Dateiansicht** (etwa eine `.shapes`-Ansicht mit nicht gespeichertem Stand; der Aufrufer speichert sie vor `acceptPanel`, im Rahmen über `prepare`), die
// Zwei-Wege-Wahl bei `ask` (`env.choose`, das Kit-`confirm` ist Ja/Nein) und das Zeichnen des Panels.

import { MarkdownView, TFile, type App } from "obsidian";
import type { ChangeFeedback, ChangeReviewHook, ChangeReviewRequest } from "../kit/change-review";
import { resolveAll } from "../kit/critic-markup";
import type { ProposalScope } from "../kit/critic-proposal";
import { quietMarks, quietNewMarks, unquietMarks } from "../kit/quiet-marks";
import { checkBlockWrite, placeSection, provesPlace, type BlockLocation, type BlockVerdict, type WritePorts } from "../kit/block-writer";
import { replaceFenceBody } from "../kit/fence-body";
import { editConfirmed, isOnDisk, swapConfirmed } from "../kit/edit-confirmed";
import { editAtomic, NoteBusyError, NoteNotUtf8Error, readNoteText, sameNoteText, type EditFailure } from "../kit/note-edit";
import { ensureDir } from "../kit/ensure-dir";
import { firstFreeNameAsync } from "../kit/filename-policy";
import { visibleVaultPath } from "../kit/visible-path";
import { createNote } from "./create-note";
import { newNoteText, type NoteOrigin } from "./foreign-note";
import { fenceRefusal, insertIntoNote, UnclosedFenceError, type InsertWhere } from "./insert-at-cursor";
import { pathReserved, reservePath } from "./path-reservation";
import { ACCEPT_STRINGS_DE, ACCEPT_STRINGS_EN } from "./panel-accept-strings";
import { locateSpan, offsetOfPos, replaceSpan, type EditorPos } from "../kit/editor-span";
import { obsidianWritePorts } from "./write-ports";
import { closesFence, listFences, type Fence } from "../kit/fences";
import { errorMessage } from "../kit/error-message";
import { noteName } from "../kit/rel-path";
import { snapshotFile, strictText } from "./file-snapshot";
import { detectEol } from "../kit/text-window";
import type { Target } from "../kit/panel-session";

export { fenceRefusal, insertAtCursor, insertIntoNote, NestedFenceError, UnclosedFenceError, type InsertWhere } from "./insert-at-cursor";

/** Ein Block als Ziel. `seen` ist der Notiztext, aus dem die Zeilen stammen (`getSectionInfo(el).text` oder der Editorstand): steht derselbe Block zweimal in der Notiz, sagt nur er, welcher gemeint ist.
 *  Ohne ihn wird bei zwei gleichen Blöcken nichts geschrieben (wie in `block-writer`). Er bleibt in der Sitzung; der Verlauf speichert ihn nicht. */
export type BlockTarget = Extract<Target, { kind: "block" }> & { seen?: string | undefined };
export type SelectionTarget = Extract<Target, { kind: "selection" }>;


/** Die Meldung, wenn der Block hinter einem Listenmarker steht (`AcceptStrings.blockInList`): Folge, nicht Mechanismus. Zum Übernehmen in die eigenen Texte. */
export const BLOCK_IN_LIST_TEXT = { en: ACCEPT_STRINGS_EN.blockInList, de: ACCEPT_STRINGS_DE.blockInList } as const;

/** Öffnungszeile eines Blocks, in den geschrieben werden darf: nach dem Leerraum steht der Zaun (dieselbe Regel wie `FENCE_LINE` in `pure/block-writer`, deren Schreiber sonst mit `BlockChangedError` ablehnt). */
const OPENS_WITH_FENCE = /^\s*(?:`{3,}|~{3,})/;

export interface AcceptStrings {
  unsupported(label: string): string;
  /** Umschlag um ein Problem aus `compute`/`checkWrite` („… — nothing was applied.“). Das Problem selbst kommt unverändert an. */
  notApplied(problem: string): string;
  unchanged: string;
  /** `create` auf ein bestehendes Ziel (Block oder Datei): würde dessen Inhalt kommentarlos ersetzen. */
  cannotReplace: string;
  blockMoved: string;
  blockChanged: string;
  noteChanged: string;
  /** Eine Zeile des neuen Rumpfs würde den Zaun des Blocks schließen. */
  closesFence: string;
  cancelled: string;
  noNoteOpen: string;
  noteInReadingView: string;
  /** Optional: Beim Einfügen als Block steht die Notiz vom Klick nicht mehr zum Bearbeiten in ihrer Ansicht. Nichts geschrieben. Standard: `ACCEPT_STRINGS_EN.noteSwitched`. */
  noteSwitched?: string;
  appliedTo(label: string): string;
  appliedAsBlock(where: InsertWhere): string;
  /** Lesemodus mit `readingMode: "append"`: Block am Ende der Notiz angehängt. */
  appendedToNote: string;
  fileGone(path: string): string;
  fileExists(path: string): string;
  couldNotCreate(path: string, reason: string): string;
  savedFileWithReference(path: string): string;
  savedFileNoReference(path: string, why: "reading" | "no-note" | "note-changed"): string;
  /** Lesemodus mit `readingMode: "append"`: Datei angelegt, Verweis am Ende der Notiz angehängt. */
  savedFileAppended(path: string): string;
  savedFileReferenceFailed(path: string, reason: string): string;
  /** Seit Welle 50, optional: die Datei ist angelegt, aber Obsidian lädt oder sichert die Notiz `note` noch, deshalb kein Verweis. Standard: `ACCEPT_STRINGS_EN.savedFileNoteBusy`. */
  savedFileNoteBusy?(path: string, note: string): string;
  /** Seit Welle 50, optional: die Datei ist angelegt und der Verweis eingefügt, aber die Notiz `note` nicht nachweislich gesichert. Standard: `ACCEPT_STRINGS_EN.savedFileLinkUnsaved`. */
  savedFileLinkUnsaved?(path: string, note: string): string;
  /** Seit Welle 50, optional: geschrieben, aber der Text kam nicht nachweislich auf die Platte (`persisted: false`); `note` ist der Name der Notiz. Standard: `ACCEPT_STRINGS_EN.notSaved`. */
  notSaved?(note: string): string;
  /** `atEnd` (seit Welle 38, K9): beim Anhängen ans Notizende im Lesemodus endet die Notiz in einem offenen Zaun; es gibt keinen Cursor. Ein Plugin, das nur `(selected)` liest, bekommt dann `selected: false`. */
  unclosedFence(selected: boolean, atEnd?: boolean): string;
  /** Seit Welle 38, optional: dem Spec fehlt der Teil für den gewählten Schreibweg (`newNote` für eine neue Notiz, `newFile` für eine Datei); ein Fehler des Plugins, nicht des Nutzers. Fehlt der Text, gilt der englische Standard. */
  missingSpec?(what: "note" | "file"): string;
  /** Seit 0.86.0, optional: Cursor oder Auswahlende liegt in einem Zaun in Zitat, Callout oder Liste (`NestedFenceError`). Fehlt der Text, gilt ein englischer Standard. */
  nestedFence?(selected: boolean): string;
  /** Seit 0.98.0, optional: der Block, in den geschrieben werden soll, öffnet nicht mit dem Zaun, sondern hinter einem Listenmarker (`- ```svg`). Das Panel liest ihn (Vorschau), schreibt aber nicht hinein; nichts wurde
   *  geschrieben, kein Schnappschuss gemacht. Fehlt der Text, gilt der englische Standard (`BLOCK_IN_LIST_TEXT.en`); `BLOCK_IN_LIST_TEXT.de` ist die deutsche Fassung zum Übernehmen. */
  blockInList?: string;
  /** Seit 0.111.0, optional: der markierte Text steht weder an seiner Stelle noch sonst in der Notiz (Ziel `selection`). Nichts geschrieben. Standard: `ACCEPT_STRINGS_EN.selectionChanged`. */
  selectionChanged?: string;
  /** Seit 0.111.0, optional: der markierte Text steht nicht mehr an seiner Stelle und kommt mehrfach vor, die Stelle ist nicht eindeutig. Nichts geschrieben. Standard: `ACCEPT_STRINGS_EN.selectionMoved`. */
  selectionMoved?: string;
  /** Seit Welle 38 (K2), optional: ein Block-Ziel (Block ersetzen, als Block einfügen), aber der Spec beschreibt keinen Zaun (`fenceLang` oder `wrap` fehlt). Nichts geschrieben. Standard: `ACCEPT_STRINGS_EN.noFence`. */
  noFence?: string;
  /** Seit 0.111.0, optional: `where: "note"`, die neue Notiz ist angelegt. Standard: `ACCEPT_STRINGS_EN.savedNote`. */
  savedNote?(path: string): string;
  couldNotApply(reason: string): string;
  /** Seit 0.170.0, optional: Die vorhandene Datei ist nicht in UTF-8 gespeichert; Schreiben machte aus Umlauten Ersatzzeichen. Nichts geschrieben. Standard: `ACCEPT_STRINGS_EN.notText`. */
  notText?(path: string): string;
  /** Seit Welle 42 (K-B), optional: die Prüfung (`spec.review`) wurde abgebrochen oder nahm nichts an; nichts geschrieben. Standard: `ACCEPT_STRINGS_EN.reviewCancelled`. */
  reviewCancelled?: string;
  /** Seit Welle 42 (K-B), optional: die Prüfung verlangt eine neue Runde; nichts geschrieben. Standard: `ACCEPT_STRINGS_EN.reviewRevise`. */
  reviewRevise?: string;
}



export interface AcceptSpec {
  /** Sprache des Zauns, in dem der Block steht (`"svg"`); der Fingerabdruck prüft sie mit. Seit Welle 38 (K2) optional: ein Spec, der nur Datei, Markierung oder neue Notiz beschreibt (lingotuner), braucht
   *  keinen Zaun. Für ein Block-Ziel (Block ersetzen, `where: "block"`) bleibt er Pflicht: fehlt er dort (oder `wrap`), schreibt `acceptPanel` nichts und meldet `strings.noFence` (kein Schreiben ohne Zaun). */
  fenceLang?: string;
  /** Der Block, wie er in die Notiz kommt (Zaun samt Sprache). `text` ist schon durch `quiet-marks` gegangen, darum kümmert sich kein Spec. Seit Welle 38 optional, wie `fenceLang` (für Block-Ziele Pflicht). */
  wrap?(text: string): string;
  /** Seit 0.111.0, für `where: "note"`: die neue Notiz. `folder` vault-relativ (`""` = Wurzel, `.` und `..` werden abgelehnt), `name` ohne `.md`; ein belegter Name bekommt ` 2`, ` 3` … (`createNote`). Kein Verweis, kein Schnappschuss. */
  newNote?: (text: string) => { folder: string; name: string; content: string; origin?: NoteOrigin };
  /** Seit 0.111.0: Kennung des Plugins für `filename-sanitizer` beim Benennen der neuen Notiz (`where: "note"`). Standard `"obsidian-kit"`. */
  caller?: string;
  /** Seit 0.111.0: nach dem Anlegen der neuen Notiz (`where: "note"`) mit ihrem endgültigen Pfad (samt ` 2`), etwa zum Öffnen in einem neuen Tab. Ein Wurf hier ändert nichts am Ergebnis (die Notiz besteht). */
  onCreated?(path: string): void | Promise<void>;
  /** Neue Anhangdatei für das Ziel `new`; fehlt sie, kennt der Spec nur den Block. `reference` baut den Verweis aus dem Linktext. */
  newFile?: (text: string) => { name: string; content: string | ArrayBuffer; reference: (linktext: string) => string };
  /** Der Text, den die Übernahme schreibt, aus dem Text des Ziels JETZT (`null` für das Ziel `new`). Alles oder nichts. `around` (nur Ziel `selection`): was in der Notiz vor und hinter der
   *  Markierung steht, ohne BOM und mit LF. */
  compute(current: string | null, around?: { before: string; after: string }): { ok: true; text: string } | { ok: false; problem: string };
  /** Nur bestehende Ziele (`file`, `block`, `selection`), nur wenn die Prüfung etwas anderes zurückgibt als den Vorschlag (einzelne Änderungen abgelehnt): der gemischte Text, `current` und `around` wie bei
   *  `compute`. Für Regeln, die am ganzen Text hängen und die `compute` nur für den Vorschlag anwenden konnte. Läuft vor `checkWrite` und vor dem Schreiben; ein ganz angenommener Vorschlag
   *  bleibt Zeichen für Zeichen, was `compute` lieferte, ebenso einer, der mit Änderungsmarken in die Notiz geht. */
  settle?(text: string, current: string, around?: { before: string; after: string }): string;
  /** Letzte Prüfung des fertigen Textes; ein Problem verhindert das Schreiben. */
  checkWrite?(text: string): string | null;
  /** Vor dem Überschreiben einer bestehenden Datei (`file-snapshot`); wirft → nichts wird geschrieben. */
  beforeWrite?(path: string, oldText: string): Promise<void>;
  /** Welle 42 (K-B): prüft den Vorschlag vor dem Überschreiben (Block-Rumpf, Datei, Markierung), siehe Kopf. */
  review?: ChangeReviewHook;
  /** Beschriftung eines neu eingefügten Blocks im `retarget` (nicht formatneutral: svg-studio `Notiz:Zeile`, 3d-codeblocks der Titel der Form). `openLine` ist die 0-basierte Öffnungszeile. Standard: `<Notizname ohne .md>:<openLine + 1>`. */
  blockLabel?(path: string, openLine: number, body: string): string;
}

export interface AcceptEnv {
  app: App;
  ports: WritePorts;
  /** Seit K9 Etappe 2a optional: nur noch für Aufrufer ohne `where` (Altbestand). Fehlt es, gilt `"block"`. */
  settings?(): { acceptAs: "block" | "file" | "ask" };
  /** Die zuletzt bediente Notiz (Quell- oder Lesemodus), sonst `null`. */
  lastEditor(): MarkdownView | null;
  /** Seit K9 Etappe 2a optional, wie `settings`: die Zwei-Wege-Wahl bei `acceptAs: "ask"`. Fehlt sie, gilt `"block"`. */
  choose?(): Promise<"block" | "file" | null>;
  strings: AcceptStrings;
  readingMode: "append" | "refuse";
}

/** `retarget`: nach einem erfolgreichen Block-Apply das neue Ziel (geschriebener Rumpf, neue Schlusszeile), damit das Panel weiterarbeiten kann. */
/** `feedback`: die Rückmeldung aus `spec.review` (abgelehnte Änderungen und Kommentare), in jedem Ausgang. `review`: nichts geschrieben, weil die Prüfung abgebrochen oder nichts angenommen hat
 *  (`"cancel"`) oder eine neue Runde verlangt (`"revise"`); eine Entscheidung des Nutzers, kein Fehler. */
export type AcceptOutcome =
  | { ok: true; message: string; retarget?: Target; feedback?: ChangeFeedback[] }
  | { ok: false; message: string; feedback?: ChangeFeedback[]; review?: "cancel" | "revise" };


/** Vergleichsform eines Rumpfs: CRLF → LF, ein Zeilenende am Ende zählt nicht. */
const normBody = (t: string): string => t.replace(/\r\n/g, "\n").replace(/\n$/, "");

/* ── Anhang anlegen ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export type CreateAttachmentResult =
  | { ok: true; file: TFile; path: string }
  | { ok: false; code: "exists" | "invalid-folder" | "error"; path: string; message: string };

/** Legt eine Anhangdatei an und überschreibt nie: der Pfad kommt von Obsidian (`getAvailablePathForAttachment`, Anhangordner der Notiz oder der
 *  Standardordner bei `notePath: null`), und ein Pfad, den Vault oder Adapter schon kennen (auch in anderer Schreibweise), wird abgelehnt, falls die
 *  Pfadvergabe ihn übersieht. `ArrayBuffer` geht über `createBinary`. Wirft nie.
 *  Gleichzeitige Aufrufe (seit Welle 38, B2): Obsidians `create`/`createBinary` überschreiben bei zwei gleichzeitigen Aufrufen mit demselben Pfad still (Pilot `auswahl-notiz` B2, erster Lauf: beide ok,
 *  ein Inhalt verloren). Der Pfad wird darum zwischen Prüfung und Anlegen reserviert (`path-reservation`); legt ein anderer Aufruf ihn gerade an, wird auf dessen Ende gewartet und Obsidian neu nach dem
 *  Pfad gefragt (dann gibt es `Name 1.ext`). Ein Pfad, der danach immer noch reserviert ist (mehr als acht Runden), wird mit `exists` abgelehnt.
 *  `folder` (seit Welle 50, DrawPad Skizzen-Ordner; leer oder fehlend = wie oben): die Datei entsteht in diesem Ordner statt im Anhangordner, fehlende Ordner werden angelegt, ein belegter Name weicht auf
 *  `Name 2.ext` aus. Der Ordner muss ein sichtbarer, vault-relativer Pfad sein (`visibleVaultPath`: nicht absolut, kein `.`/`..`, nichts Verstecktes) und `name` darf dann keinen Trenner tragen, sonst `invalid-folder`. */
export async function createAttachmentFile(
  app: App,
  o: { name: string; notePath: string | null; content: string | ArrayBuffer; folder?: string },
): Promise<CreateAttachmentResult> {
  let folder: string | null = null;
  if (o.folder !== undefined && o.folder !== "") {
    folder = /^\s*([\\/]|[A-Za-z]:)/.test(o.folder) || o.folder.split(/[\\/]/).some((part) => part.trim() === ".") ? null : visibleVaultPath(o.folder.replace(/\\/g, "/"));
    if (folder === null || /[\\/]/.test(o.name)) return { ok: false, code: "invalid-folder", path: o.folder, message: `invalid folder: ${o.folder}` };
  }
  let path = "";
  let release: (() => void) | null = null;
  const onDisk = async (p: string): Promise<boolean> => app.vault.getAbstractFileByPath(p) !== null || (await app.vault.adapter.exists(p));
  try {
    for (let i = 0; ; i++) {
      path = folder === null
        ? await app.fileManager.getAvailablePathForAttachment(o.name, o.notePath ?? "")
        : await firstFreeNameAsync(`${folder}/${o.name}`, "file", async (p) => pathReserved(app, p) !== null || (await onDisk(p)));
      // Reservieren ohne `await` nach der Pfadvergabe; danach erst auf der Platte nachsehen (der zweite Gurt, falls die Pfadvergabe einen belegten Pfad übersieht).
      release = reservePath(app, path);
      if (release !== null) break;
      if (i + 1 >= 8) return { ok: false, code: "exists", path, message: `${path} already exists` };
      await pathReserved(app, path);
    }
    if (await onDisk(path)) return { ok: false, code: "exists", path, message: `${path} already exists` };
    if (folder !== null) await ensureDir(app.vault.adapter, folder);
    const file = typeof o.content === "string" ? await app.vault.create(path, newNoteText(path, o.content)) : await app.vault.createBinary(path, o.content);
    // Obsidian liefert `null`, wenn die geschriebene Datei nicht im Index steht. Sie liegt dann auf der Platte: `exists`, damit niemand daneben eine zweite anlegt.
    if (!file) return { ok: false, code: "exists", path, message: `${path} was written but is not indexed` };
    return { ok: true, file, path };
  } catch (error) {
    return { ok: false, code: "error", path, message: errorMessage(error) };
  } finally {
    release?.();
  }
}

/** Die zuletzt bediente Notiz im Quellmodus (`{ view }`), im Lesemodus (`{ reading }`) oder keine (`{ none }`: keine Ansicht oder ohne Datei). */
export function sourceViewOf(last: MarkdownView | null): { view: MarkdownView } | { reading: MarkdownView } | { none: true } {
  if (!last?.file) return { none: true };
  return last.getMode() === "source" ? { view: last } : { reading: last };
}

/** Die Notiz beim Klick. `file` steht hier eigens, weil `view.file` nach einem Wechsel eine andere nennt. */
interface ClickedNote { view: MarkdownView; file: TFile; reading: boolean }

function clickedNote(env: AcceptEnv): ClickedNote | null {
  const view = env.lastEditor();
  return view?.file ? { view, file: view.file, reading: view.getMode() !== "source" } : null;
}

/* ── Was nach dem Schreiben gilt ────────────────────────────────────────────────────────────────────────────────────────────────────── */

// Das Panel wartet auf das Sichern (`pure/edit-confirmed`): Scheitert es (Platte voll, keine Rechte), steht der Text nur im Editor, und „Übernommen“ wäre falsch.

/** Geschrieben, aber nicht nachweislich auf der Platte; der Text steht schon in der Sprache der Oberfläche und nennt die Notiz. */
class NotSavedError extends Error {}

/** Ein Fehler in der Meldung: Diese drei sind fertige Sätze mit dem Namen der Notiz und bekommen keinen Umschlag. */
const failure = (strings: AcceptStrings, error: unknown): string =>
  (error instanceof NoteBusyError || error instanceof NoteNotUtf8Error || error instanceof NotSavedError ? error.message : strings.couldNotApply(errorMessage(error)));

/** Wirft, wenn ein Schreiben nicht sicher in der Notiz steht. Der Aufrufer macht daraus die Meldung (`acceptPanel`, beim Verweis auf eine neue Datei `createAsFile`). */
function mustStand<R extends { persisted: boolean }>(env: AcceptEnv, path: string, r: R | { kind: "error"; reason: EditFailure; error: unknown }): asserts r is R {
  if ("error" in r) throw r.error;
  if (!r.persisted) throw new NotSavedError((env.strings.notSaved ?? ACCEPT_STRINGS_EN.notSaved)(noteName(path)));
}

/** Nichts zu ändern: Trägt nur der offene Editor den Text (das Sichern des letzten Versuchs ist gescheitert), wird jetzt gesichert; gelingt das nicht, wirft es wie nach einem Schreiben. */
async function unchanged(env: AcceptEnv, path: string, text: string): Promise<AcceptOutcome & { ok: true }> {
  mustStand(env, path, { persisted: await isOnDisk(env.ports, path, text) });
  return { ok: true, message: env.strings.unchanged };
}

/* ── Schreiben mit Wächter ──────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Dünne Hülle über `editAtomic` (`pure/note-edit`) für Aufrufer mit `App` und `TFile`: `fn` liefert den neuen Text, oder `null` (und denselben Text) für „nichts schreiben“; ein Wurf in `fn` schreibt
 *  nichts und kommt als `ok: false` zurück (die Hülle sagt „wirft nie“ zu, und Aufrufer melden eine Ablehnung per Wurf; `editAtomic` selbst lässt ihn durch).
 *  Ist die Notiz im Quellmodus offen, sieht `fn` den Editorstand (LF, auch ungespeichert) und geschrieben wird dort (Strg+Z wirkt, 0.93.0); die Hülle wartet dann bis zu drei Sekunden, bis die Platte den Text
 *  trägt, `ok` heißt weiter „steht auf der Platte“ und `persisted` sagt, ob das gelang. */
export async function processGuarded(
  app: App,
  file: TFile,
  fn: (current: string) => string | null,
): Promise<{ ok: true; changed: boolean; persisted: boolean } | { ok: false; message: string }> {
  try {
    const r = await editAtomic<null>(obsidianWritePorts(app), file.path, (current) => ({ outcome: null, next: fn(current) }));
    return r.kind === "error" ? { ok: false, message: errorMessage(r.error) } : { ok: true, changed: r.changed, persisted: r.persisted };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/* ── Block finden ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** `relocated`: der Block stand nicht mehr auf den gemerkten Zeilen und wurde an `fence.openLine`/`closeLine` wiedergefunden (0.80.1). */
export type Located = { fence: Fence; text: string; relocated: boolean } | { problem: "moved" | "changed" };

/** Zaun des Blocks finden UND prüfen, dass es noch der Block ist, den der Nutzer angeklickt hat: gleiche Öffnungs- und Schlusszeile, gleiche Sprache,
 *  gleicher Rumpf (Fingerabdruck `t.body`). Zeilennummern allein tragen nicht: nach dem Löschen eines Blocks darüber trifft eine veraltete Position
 *  einen anderen. `moved`: an der Stelle steht kein Block dieser Sprache mit diesen Zeilen; `changed`: es ist derselbe Ort, aber ein anderer Rumpf.
 *
 *  **Wiederfinden (0.80.1):** Tippt der Nutzer während eines Panel-Laufs eine Zeile über den Block, steht er unverändert eine Zeile tiefer, und die gemerkten
 *  Zeilen zeigen ins Leere. Das ist kein `moved`: steht auf den gemerkten Zeilen KEIN Block dieser Sprache und Länge, wird der Block nach Inhalt gesucht
 *  (Sprache, Länge in Zeilen, Rumpf, der Zaun muss geschlossen sein) und genau dann wiedergefunden (`relocated: true`), wenn es **genau einen** solchen Zaun gibt.
 *  Zwei oder mehr gleiche Blöcke bleiben `moved`: eine falsche Zuordnung überschriebe einen fremden Block, ein verlorener Lauf kostet nur eine Runde
 *  (REGISTRY „Zeilenbasiertes Ziel braucht einen Inhalts-Fingerabdruck“). Ebenso bleibt `changed`, wenn auf den gemerkten Zeilen ein Block gleicher Sprache und
 *  Länge mit anderem Rumpf steht: ob der Nutzer ihn geändert hat oder ein Nachbar nachgerutscht ist, sagt der Text nicht, und die Umlenkung träfe im ersten Fall
 *  eine Kopie. Mit `t.seen` zählen auch die Kopien von damals: gab es zwei und ist eine übrig, kann es die andere sein (Urteil 47, Welle 50). Welcher Zaun die Zeilen schließt (Backtick, Tilde), ist für das Wiederfinden gleich: der Schreiber ersetzt nur Zeilen zwischen den Zäunen. */
export async function locateBlock(ports: WritePorts, t: BlockTarget, lang: string): Promise<Located> {
  const text = await readNoteText(ports, t.path);
  const want = lang.toLowerCase();
  const fences = listFences(text);
  const here = fences.find((f) => f.openLine === t.lineStart && f.lang === want && f.closeLine === t.lineEnd);
  // Eine Kopie des Blocks, damals oder jetzt: Zeilen und Rumpf passen dann auch auf den anderen. Es gilt nur, was der Text von damals belegt.
  const copies = (found: readonly Fence[]): number => found.filter((f) => f.lang === want && normBody(f.body) === normBody(t.body)).length;
  const singleThen = t.seen === undefined || copies(listFences(t.seen)) === 1;
  if (here) {
    if (normBody(here.body) !== normBody(t.body)) return { problem: "changed" };
    if (!(singleThen && copies(fences) === 1) && !provesPlace(t.seen, text, t.lineStart, t.lineEnd)) return { problem: "moved" };
    return { fence: here, text, relocated: false };
  }
  const span = t.lineEnd - t.lineStart;
  const same = fences.filter((f) => f.lang === want && f.closeLine - f.openLine === span && f.closed && normBody(f.body) === normBody(t.body));
  const only = same.length === 1 && singleThen ? same[0] : undefined;
  return only ? { fence: only, text, relocated: true } : { problem: "moved" };
}

/** Ein eben aus `getSectionInfo` gebautes Ziel mit den Zeilen in der ganzen Notiz (in einer Einbettung zählen sie im Ausschnitt). Gehört an die Stelle, an der das Ziel ins Panel kommt, nicht in den
 *  späteren Schreibschritt. `null`: Der Ausschnitt steht mehrmals da. */
export async function anchorTarget(ports: WritePorts, target: BlockTarget): Promise<BlockTarget | null> {
  if (target.seen === undefined) return target;
  const place = await placeSection(ports, target.path, { lineStart: target.lineStart, lineEnd: target.lineEnd, text: target.seen });
  if (place === null) return null;
  const suffix = `:${String(target.lineStart + 1)}`;
  const label = target.label.endsWith(suffix) ? `${target.label.slice(0, -suffix.length)}:${String(place.lineStart + 1)}` : target.label;
  return { ...target, ...place, label };
}

/** Der Rumpf des Blocks jetzt (LF-normalisiert) für das Panel; `null`, wenn Block oder Notiz nicht (mehr) auffindbar oder verändert sind. Wirft nie. */
export async function readBlockText(ports: WritePorts, t: BlockTarget, lang: string): Promise<string | null> {
  try {
    const found = await locateBlock(ports, t, lang);
    return "fence" in found ? unquietMarks(found.fence.body) : null;
  } catch {
    return null;
  }
}

/** Der Text eines Panel-Ziels JETZT (jede Runde setzt auf dem aktuellen Text auf, nicht auf einem gespeicherten): ein Block über Fingerabdruck und
 *  Wiederfinden ({@link readBlockText}), eine Datei aus `buffer(path)` (eigene Ansicht mit ungespeichertem Stand), sonst von der Platte. `null`: das
 *  Ziel hat keinen Text (neu, Markierung, Anzeige) oder ist weg bzw. verändert. Wirft nie.
 *
 *  Träger: svg-studio `obsidian/read-target.ts` (Vorlage, fängt Würfe) und three-d-codeblocks `obsidian/accept.ts` (liest den Puffer seiner
 *  `.shapes`-Ansicht: mit Grund, deshalb der Haken). Angeglichen ohne Grund zur Abweichung: die 3D-Fassung konnte werfen. `ports` nur für Aufrufer,
 *  die ihre Schreib-Ports selbst halten (Vorgabe `obsidianWritePorts(app)`). */
export async function readTargetText(
  app: App,
  target: Target,
  fenceLang: string,
  options: { ports?: WritePorts; buffer?: (path: string) => string | null | undefined } = {},
): Promise<string | null> {
  try {
    if (target.kind === "block") return await readBlockText(options.ports ?? obsidianWritePorts(app), target, fenceLang);
    if (target.kind !== "file") return null;
    const file = app.vault.getAbstractFileByPath(target.path);
    if (!(file instanceof TFile)) return null;
    return options.buffer?.(target.path) ?? (await app.vault.read(file));
  } catch {
    return null;
  }
}

/** Der Block, den ein Einfügen neu in die Notiz gesetzt hat: der erste Zaun der Sprache `spec.fenceLang` mit diesem Rumpf ab der ersten Zeile, in der sich die Notiz geändert hat.
 *  Was davor steht, ist unverändert (auch ein gleicher Block weiter oben); der neue steht an der Änderung oder dahinter, vor einem gleichen weiter unten. `null`: nichts Passendes,
 *  dann gibt es kein `retarget` (nichts geraten). Die Beschriftung kommt von `spec.blockLabel`, Standard `<Notizname ohne .md>:<Öffnungszeile + 1>`.
 *  Herkunft: `svg-studio/src/obsidian/accept.ts` (`blockAfterInsert`, Review C4), dort mit fester Sprache und `Notiz:Zeile` als einziger Beschriftung; hier verschoben, damit der
 *  Baustein den Pfad einer neuen Datei und die Lage eines neuen Blocks selbst liefert, statt dass der Aufrufer die Meldungstexte abfängt. */
export function blockAfterInsert(spec: Pick<AcceptSpec, "fenceLang" | "blockLabel">, notePath: string, before: string, after: string, body: string): BlockTarget | null {
  const lines = (text: string): string[] => text.split(/\r?\n/);
  const was = lines(before);
  const now = lines(after);
  let changed = 0;
  while (changed < was.length && changed < now.length && was[changed] === now[changed]) changed++;
  if (spec.fenceLang === undefined) return null;
  const lang = spec.fenceLang.toLowerCase();
  const hit = listFences(after).find((f) => f.openLine >= changed && f.lang === lang && normBody(f.body) === normBody(body));
  if (hit === undefined) return null;
  const name = notePath.split("/").pop() ?? notePath;
  const label = spec.blockLabel?.(notePath, hit.openLine, hit.body) ?? `${name.replace(/\.md$/i, "")}:${String(hit.openLine + 1)}`;
  return { kind: "block", path: notePath, lineStart: hit.openLine, lineEnd: hit.closeLine, label, body: hit.body, seen: after };
}

/** Der Haken, den der Rahmen als `AcceptSpec.beforeWrite` einsetzt: `snapshotFile` mit der `pluginId` des Plugins (`file-snapshot`); ein `ok: false` wird ein Wurf mit dem Text aus `failed(path, Grund)`,
 *  und `acceptPanel` schreibt dann nicht. Ein Plugin kann den Schnappschuss so nicht auslassen. */
export function snapshotBeforeWrite(app: App, pluginId: string, failed: (path: string, reason: string) => string): (path: string, oldText: string) => Promise<void> {
  return async (path, oldText) => {
    const r = await snapshotFile(app, { pluginId, path, content: oldText });
    if (!r.ok) throw new Error(failed(path, r.message));
  };
}

/* ── Übernehmen ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Schreibt das Ergebnis des Panels in `target`. Wirft nie; `kind: "create"` verweigert ein bestehendes Ziel. `where` legt für das Ziel `new` den Schreibweg ausdrücklich fest
 *  (`"block"` am Cursor, `"file"` als Anhang); mit `where` werden `env.settings` und `env.choose` nie gerufen. Für Block und Datei als Ziel gibt es nichts zu wählen. */
export async function acceptPanel(env: AcceptEnv, spec: AcceptSpec, target: Target, kind: "create" | "refine", where?: "block" | "file" | "note"): Promise<AcceptOutcome> {
  // Was die Prüfung zurückgab, überlebt auch einen Wurf danach (Schnappschuss, Lesen, Schreiben).
  const heard: ChangeFeedback[] = [];
  try {
    // `where: "note"` legt immer eine neue Notiz an, gleich auf welchem Ziel die Sitzung steht: ein Weg „Neue Notiz“ ohne eigenes `target` überschriebe sonst still die Markierung (Gegenlesung B2, Befund 2).
    if (where === "note") return await acceptAsNew(env, spec, "note");
    if (target.kind === "other") return { ok: false, message: env.strings.unsupported(target.label) };
    // Ein `create` baut aus dem Nichts: auf einem bestehenden Block, einer Datei oder einer Markierung würde es deren Inhalt kommentarlos ersetzen.
    if (kind === "create" && (target.kind === "block" || target.kind === "file" || target.kind === "selection")) return { ok: false, message: env.strings.cannotReplace };
    const foreign = target.kind === "new" ? null : await foreignBytes(env, target.path);
    if (foreign !== null) return { ok: false, message: foreign };
    if (target.kind === "block") return await acceptIntoBlock(env, spec, target, heard);
    if (target.kind === "file") return await acceptIntoFile(env, spec, target, heard);
    if (target.kind === "selection") return await acceptIntoSelection(env, spec, target, heard);
    return await acceptAsNew(env, spec, where);
  } catch (error) {
    return withFeedback({ ok: false, message: failure(env.strings, error) }, heard);
  }
}

/** Die Meldung, wenn die Datei `path` nicht in UTF-8 gespeichert ist (siehe Kopf), sonst `null`. Gibt es sie nicht (mehr), sagt das der Weg danach. */
async function foreignBytes(env: AcceptEnv, path: string): Promise<string | null> {
  return (await isNotUtf8(env.app, path)) ? (env.strings.notText ?? ACCEPT_STRINGS_EN.notText)(path) : null;
}

/** Gibt es die Datei `path`, und sind ihre Bytes kein gültiges UTF-8? Dann lehnt jedes Übernehmen in sie ab; der Rahmen fragt es schon beim Ziel (`prompt-panel`). */
export async function isNotUtf8(app: App, path: string): Promise<boolean> {
  const { vault } = app;
  return vault.getAbstractFileByPath(path) instanceof TFile && strictText(await vault.adapter.readBinary(path)) === null;
}

/** Die letzte Prüfung vor jedem Schreiben; `null` = darf geschrieben werden. */
function refuse(env: AcceptEnv, spec: AcceptSpec, text: string): AcceptOutcome | null {
  const problem = spec.checkWrite?.(text) ?? null;
  return problem === null ? null : { ok: false, message: env.strings.notApplied(problem) };
}

/** Ein Block-Ziel braucht beide Teile des Zauns (K2): fehlt einer, wird nichts geschrieben, mit eigener Meldung, nie still ohne Zaun. */
function fenceOf(spec: AcceptSpec): { lang: string; wrap: (text: string) => string } | null {
  return spec.fenceLang === undefined || spec.wrap === undefined ? null : { lang: spec.fenceLang, wrap: spec.wrap.bind(spec) };
}
const noFence = (env: AcceptEnv): AcceptOutcome => ({ ok: false, message: env.strings.noFence ?? ACCEPT_STRINGS_EN.noFence });

/** Die Prüfung vor dem Schreiben (`spec.review`). `asked: false`: ohne Haken, `text` ist der Vorschlag. `stop`: nichts schreiben. */
type Reviewed = { stop: AcceptOutcome } | { stop?: undefined; asked: boolean; text: string; feedback: ChangeFeedback[]; message?: string };

async function reviewProposal(env: AcceptEnv, spec: AcceptSpec, request: Omit<ChangeReviewRequest, "check" | "savesBefore">, check: (text: string) => AcceptOutcome | null, heard: ChangeFeedback[]): Promise<Reviewed> {
  if (spec.review === undefined) return { asked: false, text: request.after, feedback: [] };
  const verdict = await spec.review({ ...request, savesBefore: spec.beforeWrite !== undefined, check: (text) => check(text)?.message ?? null });
  heard.push(...verdict.feedback);
  if (verdict.action === "apply") return { asked: true, text: verdict.text, feedback: verdict.feedback, ...(verdict.message === undefined ? {} : { message: verdict.message }) };
  const message = verdict.action === "revise" ? (env.strings.reviewRevise ?? ACCEPT_STRINGS_EN.reviewRevise) : (env.strings.reviewCancelled ?? ACCEPT_STRINGS_EN.reviewCancelled);
  return { stop: { ok: false, message, feedback: verdict.feedback, review: verdict.action } };
}

const withFeedback = (outcome: AcceptOutcome, feedback: ChangeFeedback[]): AcceptOutcome => (feedback.length === 0 ? outcome : { ...outcome, feedback });

/** Die Prüfung nahm nichts an: das Ziel bleibt, die Runden auch (`ok: false`, sonst verwürfe der Halter sie). */
const nothingTaken = (env: AcceptEnv, feedback: ChangeFeedback[]): AcceptOutcome => withFeedback({ ok: false, message: env.strings.reviewCancelled ?? ACCEPT_STRINGS_EN.reviewCancelled, review: "cancel" }, feedback);

/** Der geprüfte Text, wie er geschrieben wird: gemischt aus Altem und Neuem geht er noch einmal durch den Spec (`settle`). */
function settled(spec: AcceptSpec, text: string, proposal: string, current: string, around?: { before: string; after: string }): string {
  if (spec.settle === undefined || sameNoteText(text, proposal)) return text;
  // „In der Notiz prüfen“ gibt den ganzen Vorschlag mit Änderungsmarken zurück. Entschieden wird dort erst in der Notiz, und „Ablehnen“ muss genau den alten Text ergeben.
  if (sameNoteText(resolveAll(text, "accept"), proposal)) return text;
  return spec.settle(text, current, around);
}

async function acceptIntoBlock(env: AcceptEnv, spec: AcceptSpec, t: BlockTarget, heard: ChangeFeedback[]): Promise<AcceptOutcome> {
  const { strings } = env;
  const fenceSpec = fenceOf(spec);
  if (fenceSpec === null) return noFence(env);
  const found = await locateBlock(env.ports, t, fenceSpec.lang);
  if ("problem" in found) return { ok: false, message: found.problem === "moved" ? strings.blockMoved : strings.blockChanged };
  const { fence, text } = found;
  // Ein Block hinter einem Listenmarker (`- ```svg`) wird gelesen (Vorschau, `retarget`), aber nicht beschrieben: `Fence` trägt den Einzug des Punkts nicht, der Schreiber prüft die Öffnungszeile und
  // würfe `BlockChangedError`, nachdem der Schnappschuss schon liegt. Die Prüfung steht vor `compute`, `checkWrite` und `beforeWrite`: kein Schnappschuss, kein Schreiben, eine ehrliche Meldung.
  if (!OPENS_WITH_FENCE.test(text.split(/\r?\n/)[fence.openLine] ?? "")) return { ok: false, message: strings.blockInList ?? BLOCK_IN_LIST_TEXT.en };
  const computed = spec.compute(unquietMarks(fence.body));
  if (!computed.ok) return { ok: false, message: strings.notApplied(computed.problem) };
  // Was dazukam, bleibt Text, auch wenn das Plugin auf einem anderen Gerät aus ist und der Block als Quelltext dasteht. Eigene Befehle des Nutzers bleiben.
  // Zeilenenden zuerst: der Schreiber nimmt ein einzelnes CR heraus, danach stünde eine Marke da, die hier noch keine war.
  const plain = computed.text.replace(/\r\n?/g, "\n");
  const result = { text: quietNewMarks(plain, fence.body) };
  // Wiedergefundener Block: auch ohne Schreiben bekommt der Aufrufer die neue Lage, sonst sucht das Panel in der nächsten Runde wieder an der alten Stelle.
  const moved: BlockTarget | undefined = found.relocated ? { ...t, lineStart: fence.openLine, lineEnd: fence.closeLine, body: fence.body, seen: text } : undefined;
  if (normBody(result.text) === normBody(fence.body)) { const same = await unchanged(env, t.path, text); return moved ? { ...same, retarget: moved } : same; }
  const opening = text.split(/\r?\n/)[fence.openLine] ?? "";
  // Einrückung beliebig, wie die Prüfung im Schreiber (code-kit `fence-body`): `closesFence` allein ließe eine tief eingerückte Zaunzeile durch, die erst nach dem Schnappschuss abgelehnt würde.
  const closes = (next: string): boolean => closesFence(opening.trimStart(), next.split("\n").map((l) => l.trimStart()).join("\n"));
  const check = (next: string): AcceptOutcome | null => refuse(env, spec, next) ?? (closes(next) ? { ok: false, message: strings.closesFence } : null);
  const refused = check(result.text);
  if (refused) return refused;
  // Die Prüfung sieht den Vorschlag mit demselben Zeilenende am Schluss wie den Rumpf (sonst wäre ein bloßer Schlussumbruch eine eigene Änderung).
  const end = fence.body.endsWith("\n") ? "\n" : "";
  const proposal = quietNewMarks(normBody(plain) + end, fence.body);
  const reviewed = await reviewProposal(env, spec, { before: unquietMarks(fence.body), after: normBody(plain) + end, label: t.label, path: t.path, scope: { kind: "block" } }, check, heard);
  if (reviewed.stop) return reviewed.stop;
  // Nach einer Prüfung wird geschrieben, was sie zeigte; ohne sie derselbe Vorschlag (Schluss-Umbruch wie der Rumpf, nie eine Leerzeile vor dem Zaun), damit beide Wege dieselbe Datei erzeugen.
  // Geschützt wird das Ergebnis der Prüfung, nicht der Vorschlag: Nimmt der Nutzer nur einen Teil an, stünde sonst der Anfang seines Befehls vor fremdem Inhalt.
  const written = reviewed.asked ? quietNewMarks(settled(spec, reviewed.text, normBody(plain) + end, unquietMarks(fence.body)), fence.body) : proposal;
  let current = { fence, text };
  if (reviewed.asked) {
    if (normBody(written) === normBody(fence.body)) return nothingTaken(env, reviewed.feedback);
    const again = check(written);
    if (again) return withFeedback(again, reviewed.feedback);
    // Der Dialog dauert: der Block wird neu gesucht und muss derselbe Rumpf sein; der Schnappschuss trägt den Stand von jetzt.
    const now = await locateBlock(env.ports, { ...t, lineStart: fence.openLine, lineEnd: fence.closeLine, body: fence.body, seen: text }, fenceSpec.lang);
    if ("problem" in now) return withFeedback({ ok: false, message: now.problem === "moved" ? strings.blockMoved : strings.blockChanged }, reviewed.feedback);
    current = now;
  }
  // Der Rückweg zuerst, erst nach allen Ablehnungen oben (ein Schnappschuss ohne Schreiben wäre Platzverbrauch): wirft der Haken, wird nichts geschrieben, und `acceptPanel` meldet es über `couldNotApply`.
  // Der Haken bekommt den ganzen alten Notiztext aus `locateBlock` (Editorstand, siehe Kopf); der Fingerabdruck bleibt der Rumpf, ein Tippen außerhalb des Blocks zwischen Haken und Schreiben verhindert das Schreiben nicht.
  await spec.beforeWrite?.(t.path, current.text);
  // `current.fence.body` ist der Text, gegen den im Schreibzug noch einmal geprüft wird (Rumpf unverändert, `seen` trennt zwei gleiche Blöcke).
  const place: BlockLocation = { path: t.path, lineStart: current.fence.openLine, lineEnd: current.fence.closeLine, fence: fenceSpec.lang, seen: current.text };
  const r = await editConfirmed<BlockVerdict>(env.ports, t.path, (cur) => {
    const outcome = checkBlockWrite(cur, place, current.fence.body, written);
    return { outcome, next: outcome === "ok" ? replaceFenceBody(cur, place, current.fence.body, written) : null };
  });
  if (r.kind === "done" && r.outcome !== "ok") return withFeedback({ ok: false, message: strings.noteChanged }, reviewed.feedback);
  mustStand(env, t.path, r);
  // Schlusszeile = Öffnungszeile + Rumpfzeilen + 1.
  const lineStart = current.fence.openLine;
  const lineEnd = lineStart + written.split("\n").length + 1;
  // Der Text nach dem Schreiben, aus demselben Stand wie die Zeilen: die nächste Runde sucht den Block damit.
  const seen = replaceFenceBody(current.text, { lineStart, lineEnd: current.fence.closeLine, fence: fenceSpec.lang }, current.fence.body, written) ?? undefined;
  const retarget: BlockTarget = { ...t, lineStart, lineEnd, body: written, seen };
  return withFeedback({ ok: true, message: reviewed.message ?? strings.appliedTo(t.label), retarget }, reviewed.feedback);
}

async function acceptIntoFile(env: AcceptEnv, spec: AcceptSpec, t: Extract<Target, { kind: "file" }>, heard: ChangeFeedback[]): Promise<AcceptOutcome> {
  const { strings, app } = env;
  const file = app.vault.getAbstractFileByPath(t.path);
  if (!(file instanceof TFile)) return { ok: false, message: strings.fileGone(t.path) };
  // `readNoteText`, nicht `vault.read`: ist die Notiz im Quellmodus offen, gilt der Editorstand (auch ungespeichert), derselbe, über den `swapNote` schreibt.
  const seen = await readNoteText(env.ports, t.path);
  const result = spec.compute(seen);
  if (!result.ok) return { ok: false, message: strings.notApplied(result.problem) };
  // Nur BOM oder Zeilenenden verschieden: `swapNote` schriebe nichts, also wird auch nichts gefragt und nichts gesichert.
  if (sameNoteText(result.text, seen)) return await unchanged(env, t.path, seen);
  const check = (next: string): AcceptOutcome | null => refuse(env, spec, next);
  const refused = check(result.text);
  if (refused) return refused;
  const reviewed = await reviewProposal(env, spec, { before: seen, after: result.text, label: t.label, path: t.path, scope: { kind: "file" } }, check, heard);
  if (reviewed.stop) return reviewed.stop;
  let next = reviewed.text;
  let current = seen;
  if (reviewed.asked) {
    if (sameNoteText(next, seen)) return nothingTaken(env, reviewed.feedback);
    next = settled(spec, next, result.text, seen);
    const again = check(next);
    if (again) return withFeedback(again, reviewed.feedback);
    // Der Dialog dauert: ein inzwischen geändertes Ziel wird nicht überschrieben, und der Schnappschuss trägt den Stand von jetzt.
    current = await readNoteText(env.ports, t.path);
    if (!sameNoteText(current, seen)) return withFeedback({ ok: false, message: strings.noteChanged }, reviewed.feedback);
  }
  // Der Rückweg zuerst: wirft der Haken, wird nichts geschrieben. Der Schnappschuss trägt damit genau den Text, der überschrieben wird.
  await spec.beforeWrite?.(t.path, current);
  // Geschrieben wird nur, wenn die Notiz noch der Text ist, von dem der Schnappschuss und `compute` ausgingen (Vergleich ohne BOM, `\r\n` als `\n`); sonst entsteht höchstens ein Schnappschuss zu viel.
  const written = await swapConfirmed(env.ports, t.path, current, next);
  if (written.kind === "stale") return withFeedback({ ok: false, message: strings.noteChanged }, reviewed.feedback);
  mustStand(env, t.path, written);
  if (written.kind === "same") return withFeedback({ ok: true, message: strings.unchanged }, reviewed.feedback);
  return withFeedback({ ok: true, message: reviewed.message ?? strings.appliedTo(t.label) }, reviewed.feedback);
}

/** Die Markierung als Stelle für eine Prüfung in der Notiz (`critic-proposal`): die Notiz in der Form des Editors (ohne BOM, LF) und die Offsets darin. */
function selectionScope(note: string, from: EditorPos, to: EditorPos): Extract<ProposalScope, { kind: "selection" }> | undefined {
  const plain = (note.startsWith("\uFEFF") ? note.slice(1) : note).replace(/\r\n/g, "\n");
  const a = offsetOfPos(plain, from);
  const b = offsetOfPos(plain, to);
  return a === null || b === null ? undefined : { kind: "selection", note: plain, from: a, to: b };
}

const aroundOf = (scope: ReturnType<typeof selectionScope>): { before: string; after: string } | undefined =>
  scope === undefined ? undefined : { before: scope.note.slice(0, scope.from), after: scope.note.slice(scope.to) };

/** Was in der Notiz `note` vor und hinter der Markierung `t` steht, wie `compute` es für das Ziel `selection` als zweites bekommt. Für eine Vorschau, die vor dem Übernehmen schon das Geschriebene zeigt.
 *  `undefined`: die Markierung steht dort nicht mehr. */
export function aroundSelection(note: string, t: Pick<SelectionTarget, "from" | "to" | "text" | "noteLines">): { before: string; after: string } | undefined {
  const found = locateSpan(note, t.from, t.to, t.text, t.noteLines);
  return "problem" in found ? undefined : aroundOf(selectionScope(note, found.from, found.to));
}

/** Ziel `selection` (seit 0.111.0, B1): die markierte Spanne ersetzen. Reihenfolge wie beim Block: Lesemodus, Datei, Fingerabdruck (an der Stelle, sonst genau einmal woanders:
 *  `relocated`, nur wenn ganze Zeilen darüber dazukamen oder wegfielen und `t.noteLines` gesetzt ist: code-kit `locateSpan`), `compute(markierter Text)`, `checkWrite`, Schnappschuss mit dem ganzen Notiztext, dann `editAtomic` (offener Quell-Editor mit Strg+Z, sonst `vault.process`) mit einer
 *  zweiten Prüfung der Spanne im selben Zug: hat sie sich dazwischen geändert, `noteChanged`, nichts geschrieben. `compute` bekommt die Markierung, als zweites den Rest der Notiz zum Lesen, und liefert den Text für
 *  die Spanne; Leerraum an den Rändern bewahrt der Aufrufer (`splitSelectionAffix`, code-kit `editor-span`). Lesemodus lehnt auch bei `readingMode: "append"` ab: eine Markierung im
 *  Lesemodus gibt es nicht (geprüft über alle Blätter und noch einmal im Schreibzug). `retarget`: die Spanne des geschriebenen Textes, er selbst als Fingerabdruck, die neue Zeilenzahl
 *  (die nächste Runde arbeitet auf ihm weiter); ein leeres Ergebnis löscht die Markierung und hat kein `retarget`.
 *
 *  Grenzen, jede mit Grund:
 *  - Eine geschlossene Notiz mit gemischten Zeilenenden kommt durchgehend als CRLF zurück. Grund: geschrieben wird über `editAtomic`, das eine Notiz in einer Form liest und schreibt; die Mischung zeilenweise zu bewahren, wäre
 *    ein zweiter Schreibweg neben dem geprüften.
 *  - Ein einzelnes `\r` zählt hier nicht als Zeilenende, CodeMirror zählt es. Gemessen in 1.15.1 (`pilot/auswahl-cr.ts`, 2026-12-10): der offene Editor liefert die Notiz mit `\n`, geschrieben wird an der markierten Stelle; ist die
 *    Notiz inzwischen geschlossen, passen die Zeilen nicht und es kommt `selectionChanged`, nichts wird geschrieben. Grund, es dabei zu lassen: die Folge ist eine Ablehnung, nie ein Schreiben an falscher Stelle. Ein BOM stört weder offen
 *    noch geschlossen (dieselbe Messung).
 *  - Steht nach einer Zeile darüber ein anderes Vorkommen genau an der alten Stelle, gilt es als „an der Stelle“ (wie beim Block). Grund: der Fingerabdruck ist der markierte Text selbst; zwei gleiche Texte unterscheidet er nicht. */
async function acceptIntoSelection(env: AcceptEnv, spec: AcceptSpec, t: SelectionTarget, heard: ChangeFeedback[]): Promise<AcceptOutcome> {
  const { strings, app } = env;
  if (onlyInReadingView(env, t.path)) return { ok: false, message: strings.noteInReadingView };
  if (!(app.vault.getAbstractFileByPath(t.path) instanceof TFile)) return { ok: false, message: strings.fileGone(t.path) };
  const seen = await readNoteText(env.ports, t.path);
  const found = locateSpan(seen, t.from, t.to, t.text, t.noteLines);
  if ("problem" in found) return { ok: false, message: found.problem === "moved" ? (strings.selectionMoved ?? ACCEPT_STRINGS_EN.selectionMoved) : (strings.selectionChanged ?? ACCEPT_STRINGS_EN.selectionChanged) };
  const scope = selectionScope(seen, found.from, found.to);
  const around = aroundOf(scope);
  const result = spec.compute(t.text, around);
  if (!result.ok) return { ok: false, message: strings.notApplied(result.problem) };
  const moved: Target | undefined = found.relocated ? { ...t, from: found.from, to: found.to } : undefined;
  const lf = (x: string): string => x.replace(/\r\n/g, "\n");
  if (lf(result.text) === lf(t.text)) { const same = await unchanged(env, t.path, seen); return moved ? { ...same, retarget: moved } : same; }
  const check = (next: string): AcceptOutcome | null => refuse(env, spec, next);
  const refused = check(result.text);
  if (refused) return refused;
  const reviewed = await reviewProposal(env, spec, { before: t.text, after: result.text, label: t.label, path: t.path, ...(scope === undefined ? {} : { scope }) }, check, heard);
  if (reviewed.stop) return reviewed.stop;
  let next = reviewed.text;
  let current = seen;
  if (reviewed.asked) {
    if (lf(next) === lf(t.text)) return nothingTaken(env, reviewed.feedback);
    next = settled(spec, next, result.text, t.text, around);
    const again = check(next);
    if (again) return withFeedback(again, reviewed.feedback);
    // Der Dialog dauert: eine inzwischen geänderte Notiz wird nicht beschrieben, und der Schnappschuss trägt den Stand von jetzt.
    current = await readNoteText(env.ports, t.path);
    if (!sameNoteText(current, seen)) return withFeedback({ ok: false, message: strings.noteChanged }, reviewed.feedback);
  }
  // Der Rückweg zuerst, nach allen Ablehnungen: wirft der Haken, wird nichts geschrieben (`acceptPanel` meldet es über `couldNotApply`).
  await spec.beforeWrite?.(t.path, current);
  // Der Lesemodus wird im Schreibzug noch einmal geprüft (synchron, ohne `await` bis zum Schreiben): wer während des Schnappschusses umschaltet, bekommt keinen Schreibweg ohne Strg+Z.
  const r = await editConfirmed<{ to: { line: number; ch: number }; lines: number } | "reading" | null>(env.ports, t.path, (cur) => {
    if (onlyInReadingView(env, t.path)) return { outcome: "reading", next: null };
    const done = replaceSpan(cur, found.from, found.to, t.text, next);
    return done === null ? { outcome: null, next: null } : { outcome: { to: done.to, lines: done.lines }, next: done.next };
  });
  if (r.kind === "error" && r.reason === "not-found") return withFeedback({ ok: false, message: strings.fileGone(t.path) }, reviewed.feedback);
  mustStand(env, t.path, r);
  if (r.outcome === "reading") return withFeedback({ ok: false, message: strings.noteInReadingView }, reviewed.feedback);
  if (r.outcome === null) return withFeedback({ ok: false, message: strings.noteChanged }, reviewed.feedback);
  const written = lf(next);
  // Ein leeres Ergebnis löscht die Markierung; eine leere Spanne ist kein Ziel mehr (jede nächste Übernahme meldete „geändert“), also kein `retarget` (Gegenlesung B1, Befund 4).
  if (written === "") return withFeedback({ ok: true, message: reviewed.message ?? strings.appliedTo(t.label) }, reviewed.feedback);
  return withFeedback({ ok: true, message: reviewed.message ?? strings.appliedTo(t.label), retarget: { ...t, from: found.from, to: r.outcome.to, text: written, noteLines: r.outcome.lines } }, reviewed.feedback);
}

/** Steht die Notiz in einem Blatt im Lesemodus und in keinem im Quellmodus? Geprüft über alle Markdown-Blätter (nicht nur die zuletzt bediente Ansicht: in einer geteilten Ansicht ist
 *  die bediente oft die andere Notiz) und über die zuletzt bediente Ansicht (Tests und Aufrufer ohne `workspace`). Eine nirgends offene Notiz steht nicht im Lesemodus. */
function onlyInReadingView(env: AcceptEnv, path: string): boolean {
  if (env.ports.editorFor(path) !== null) return false;
  const src = sourceViewOf(env.lastEditor());
  if ("reading" in src && src.reading.file?.path === path) return true;
  const leaves = (env.app as { workspace?: { getLeavesOfType?(t: string): Array<{ view: unknown }> } }).workspace?.getLeavesOfType?.("markdown") ?? [];
  return leaves.some((l) => l.view instanceof MarkdownView && l.view.file?.path === path && l.view.getMode() !== "source");
}

async function acceptAsNew(env: AcceptEnv, spec: AcceptSpec, whereGiven?: "block" | "file" | "note"): Promise<AcceptOutcome> {
  const { strings } = env;
  const result = spec.compute(null);
  if (!result.ok) return { ok: false, message: strings.notApplied(result.problem) };
  const refused = refuse(env, spec, result.text);
  if (refused) return refused;
  if (whereGiven === "note") return createAsNote(env, spec, result.text);
  // Vor dem ersten `await`: Danach kann im selben Tab eine andere Notiz stehen.
  const note = clickedNote(env);
  let where: "block" | "file" | null = "block";
  if (whereGiven !== undefined) {
    where = whereGiven;
  } else if (spec.newFile) {
    // Altbestand ohne `where`: die Einstellung und die Rückfrage des Aufrufers. Fehlen beide, gilt `"block"` (wie für einen Spec ohne `newFile`).
    const setting = env.settings?.().acceptAs ?? "block";
    where = setting === "ask" ? (env.choose ? await env.choose() : "block") : setting;
    if (where === null) return { ok: false, message: strings.cancelled };
  }
  return where === "block" ? insertAsBlock(env, spec, quietMarks(result.text.replace(/\r\n?/g, "\n")), note) : createAsFile(env, spec, result.text, note);
}

/** Text ans Ende der Notiz hängen (Lesemodus), mit Leerzeile davor, in den Zeilenenden der Notiz; wie jeder Schreibweg erst, wenn Obsidian sie geladen und gesichert hat, und über den Editor, wenn
 *  sie daneben noch zum Bearbeiten offen steht. `before` und `after`: die Notiz vorher und nachher. Wirft, wenn der Text nicht sicher in der Notiz steht. Endet die Notiz in einem nie geschlossenen Zaun, würde der
 *  Text zu dessen Inhalt und unser Schlusszaun schlösse den Zaun des Nutzers: `UnclosedFenceError`, nichts geschrieben (derselbe Wächter wie `insertAtCursor`).
 *  „Endet in“ heißt: der letzte Zaun ist offen UND reicht bis zur letzten Zeile. Seit code-kit 0.88.0 endet ein offener Zaun unter einem Listenpunkt mit dem
 *  Punkt (`- a` / `  ```js` / `b`: Zaun auf Zeile 1 bis 1, `closed: false`); der Text dahinter ist kein Code, Anhängen ist sicher (Welle 37, kw37c, Teil B,
 *  Task „Zaun-Leser — drei Reste nach 0.88.0“, Rest 3). */
async function appendToNote(env: AcceptEnv, path: string, text: string): Promise<{ before: string; after: string }> {
  const r = await editConfirmed(env.ports, path, (cur) => {
    const last = listFences(cur).at(-1);
    if (last && !last.closed && last.closeLine === cur.split(/\r?\n/).length - 1) throw new UnclosedFenceError(false, true);
    const eol = detectEol(cur);
    const gap = cur === "" ? "" : cur.endsWith("\n") ? eol : eol + eol;
    const next = `${cur}${gap}${text.replace(/\r?\n/g, eol)}${eol}`;
    return { outcome: { before: cur, after: next }, next };
  });
  mustStand(env, path, r);
  return r.outcome;
}

async function insertAsBlock(env: AcceptEnv, spec: AcceptSpec, text: string, note: ClickedNote | null): Promise<AcceptOutcome> {
  const { strings } = env;
  const fenceSpec = fenceOf(spec);
  if (fenceSpec === null) return noFence(env);
  if (note === null) return { ok: false, message: strings.noNoteOpen };
  const { path } = note.file;
  if (note.reading && env.readingMode === "refuse") return { ok: false, message: strings.noteInReadingView };
  const foreign = await foreignBytes(env, path);
  if (foreign !== null) return { ok: false, message: foreign };
  try {
    if (note.reading) {
      // Angehängt wird an die Notiz vom Klick, auch wenn die zuletzt aktive inzwischen eine andere ist (svg-studio d67cfd4). Kein Treffer heißt kein `retarget`, nichts geraten.
      const added = await appendToNote(env, path, fenceSpec.wrap(text));
      const appended = blockAfterInsert(spec, path, added.before, added.after, text);
      return appended !== null ? { ok: true, message: strings.appendedToNote, retarget: appended } : { ok: true, message: strings.appendedToNote };
    }
    const done = await insertIntoNote(env.ports, note.view, note.file, `\n${fenceSpec.wrap(text)}\n`);
    if (done.kind === "switched") return { ok: false, message: strings.noteSwitched ?? ACCEPT_STRINGS_EN.noteSwitched };
    mustStand(env, note.file.path, done);
    // Nur der Vergleich vorher/nachher findet den neuen Block.
    const block = blockAfterInsert(spec, note.file.path, done.before, done.after, text);
    return block !== null ? { ok: true, message: strings.appliedAsBlock(done.where), retarget: block } : { ok: true, message: strings.appliedAsBlock(done.where) };
  } catch (error) {
    const refusal = fenceRefusal(error, strings);
    if (refusal !== null) return { ok: false, message: refusal };
    throw error;
  }
}

async function createAsFile(env: AcceptEnv, spec: AcceptSpec, text: string, note: ClickedNote | null): Promise<AcceptOutcome> {
  const { strings, app } = env;
  const make = spec.newFile;
  if (!make) return { ok: false, message: (strings.missingSpec ?? ACCEPT_STRINGS_EN.missingSpec)("file") };
  const spec1 = make(text);
  const created = await createAttachmentFile(app, { name: spec1.name, notePath: note?.file.path ?? null, content: spec1.content });
  if (!created.ok) {
    return { ok: false, message: created.code === "exists" ? strings.fileExists(created.path) : strings.couldNotCreate(created.path, created.message) };
  }
  const { path } = created;
  // Ab hier besteht die Datei: nichts darf mehr als `ok: false` („nichts angewendet“) enden, sonst legt der nächste Versuch `bild 1.svg` daneben an.
  // Jedes dieser Ergebnisse trägt `retarget` auf die Datei, auch wenn der Verweis nicht gesetzt wurde: das Panel arbeitet auf der Datei weiter, statt eine zweite neu anzulegen.
  const retarget: Target = { kind: "file", path, label: path.split("/").pop() ?? path };
  const done = (message: string): AcceptOutcome => ({ ok: true, message, retarget });
  try {
    if (note === null) return done(strings.savedFileNoReference(path, "no-note"));
    const foreign = await foreignBytes(env, note.file.path);
    if (foreign !== null) return done(strings.savedFileReferenceFailed(path, foreign));
    const reference = spec1.reference(app.metadataCache.fileToLinktext(created.file, note.file.path, false));
    // Das Anlegen hatte `await`s: die zuletzt aktive Notiz kann inzwischen eine andere sein oder im Lesemodus stehen. Der Verweis geht nur dorthin, wo er gebaut wurde.
    const now = clickedNote(env);
    if (now?.file !== note.file || now.reading !== note.reading) return done(strings.savedFileNoReference(path, "note-changed"));
    if (now.reading) {
      if (env.readingMode === "refuse") return done(strings.savedFileNoReference(path, "reading"));
      await appendToNote(env, note.file.path, reference);
      return done(strings.savedFileAppended(path));
    }
    const inserted = await insertIntoNote(env.ports, now.view, note.file, `\n${reference}\n`);
    if (inserted.kind === "switched") return done(strings.savedFileNoReference(path, "note-changed"));
    mustStand(env, note.file.path, inserted);
    return done(strings.savedFileWithReference(path));
  } catch (error) {
    if (error instanceof NoteBusyError) return done((strings.savedFileNoteBusy ?? ACCEPT_STRINGS_EN.savedFileNoteBusy)(path, noteName(error.path)));
    if (error instanceof NotSavedError) return done((strings.savedFileLinkUnsaved ?? ACCEPT_STRINGS_EN.savedFileLinkUnsaved)(path, noteName(note?.file.path ?? "")));
    const reason = fenceRefusal(error, strings) ?? errorMessage(error);
    return done(strings.savedFileReferenceFailed(path, reason));
  }
}

/** `where: "note"` (seit 0.111.0, B2): das Ergebnis als neue Notiz im Ordner des Specs (`createNote`), ohne Verweis in eine andere Notiz und ohne Schnappschuss (nichts wird überschrieben);
 *  der Lesemodus spielt keine Rolle, das Ziel der Sitzung auch nicht. Danach `spec.onCreated(path)`. `retarget` auf die neue Datei. Fehlt `spec.newNote`, wird nichts geschrieben. */
async function createAsNote(env: AcceptEnv, spec: AcceptSpec, text: string): Promise<AcceptOutcome> {
  const { strings, app } = env;
  const make = spec.newNote;
  if (!make) return { ok: false, message: (strings.missingSpec ?? ACCEPT_STRINGS_EN.missingSpec)("note") };
  const n = make(text);
  const created = await createNote(app, { folder: n.folder, name: n.name, content: n.content, caller: spec.caller ?? "obsidian-kit", ...(n.origin === undefined ? {} : { origin: n.origin }) });
  if (!created.ok) return { ok: false, message: strings.couldNotCreate(created.path, created.message) };
  const { path } = created;
  try { await spec.onCreated?.(path); } catch { /* die Notiz besteht; ein Fehler beim Öffnen macht das Anlegen nicht ungeschehen */ }
  return { ok: true, message: (strings.savedNote ?? ACCEPT_STRINGS_EN.savedNote)(path), retarget: { kind: "file", path, label: path.split("/").pop() ?? path } };
}
