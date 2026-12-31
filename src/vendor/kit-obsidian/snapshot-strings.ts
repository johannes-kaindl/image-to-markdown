// vendored from obsidian-kit@0.174.0, src/obsidian/snapshot-strings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Texte (EN/DE) für das Zurückholen von Ständen: der Dialog je Lauf (`run-restore-modal`) und „Stände dieser Datei“ (`snapshot-browser`). Muster wie `redline-strings`:
 *  `strings: { lang: "de", title: "…" }` ist ein Teil-Merge über dem Default der Sprache; `state` wird je Eintrag zusammengeführt.
 *  Die Texte des Dialogs je Lauf stammen aus settings-assistant (`restore.*`), „seit dem Anwenden“ heißt hier „seit dem Lauf“. */
import type { RunRestoreDecision } from "../kit/run-manifest";

/** Zustand einer Zeile im Dialog: die Entscheidung des Rückhol-Plans ohne `done`, dazu `blocked` (der Pfad darf nicht beschrieben werden), `not-text` (die Datei ist kein UTF-8-Text und bleibt, wie sie ist) und `linked` (eine verlinkende Notiz ist kein UTF-8, deshalb wird nicht zurückgeschoben). */
export type RunRestoreRowState = Exclude<RunRestoreDecision, "done"> | "blocked" | "unreadable" | "not-text" | "linked";

export interface RunRestoreStrings {
  title: string;
  cancel: string;
  apply: (files: number) => string;
  /** `aria-label` des Hakens. */
  select: (path: string) => string;
  state: Record<RunRestoreRowState, string>;
  /** Zusatz zur Zeile: der Lauf hat die Datei angelegt. */
  deletes: string;
  /** Zusatz zur Zeile: der Lauf hat die Datei verschoben. */
  movesBack: (to: string) => string;
  nothing: string;
  /** Ein versiegelter Lauf, der sich nicht öffnen lässt: Titel, Erklärung und Knopf der Frage. */
  sealedTitle: string;
  sealedBody: string;
  sealedDiscard: string;
  /** Versiegelter Lauf, der gerade nicht zu lesen ist (`RunUnavailableError`). */
  sealedUnavailable: string;
  restored: (files: number, left: number) => string;
  /** Angehakt, aber zwischen Dialog und Schreiben geändert: höchstens drei Namen, `more` weitere. */
  changedMeanwhile: (names: readonly string[], more: number) => string;
  failed: (message: string) => string;
}

export interface SnapshotBrowserStrings {
  title: string;
  command: string;
  button: string;
  loading: string;
  noFile: string;
  standsHeading: string;
  runsHeading: string;
  groups: { today: string; days: string; weeks: string; months: string };
  empty: string;
  back: string;
  restoreStand: string;
  restoreRun: string;
  /** Herkunft eines Sicherungslaufs vor einem Zurückholen. */
  beforeRestore: string;
  /** Beschriftung eines Stands, der einer gelöschten Datei desselben Namens gehört. */
  earlierFile: string;
  files: (n: number) => string;
  legend: string;
  /** Wie `legend`, `missingToday` und `tooLarge`, wo nur angesehen wird (`readOnly`): ohne Hinweis auf das Zurückholen. */
  legendReadOnly: string;
  same: string;
  missingToday: string;
  missingTodayReadOnly: string;
  removed: string;
  added: string;
  skipped: (characters: number) => string;
  /** Statt des Vergleichs, wenn eine Seite über `COMPARE_MAX_CHARS` liegt. */
  tooLarge: string;
  tooLargeReadOnly: string;
  restored: string;
  unchanged: string;
  stale: string;
  notText: string;
  /** `binary`: kein Vergleich, nur die Größen; Stand und heutige Datei in Bytes. Der Text nennt die Datei nicht „Binärdatei“: über diesen Weg laufen auch CSVs, die nur nicht in UTF-8 vorliegen. */
  binaryDiffers: (stand: string, today: string) => string;
  failed: (message: string) => string;
  runCreated: string;
  /** Der Lauf hat die Datei nur verschoben (`bareBinaryMoves` oder Altbestand ohne Vorabstand). */
  runMoved: string;
  runPreImage: string;
  /** Liste aller Läufe (`openRunList`): Titel, Befehlsname, Leerzustand. */
  allRuns: string;
  runsCommand: string;
  noRuns: string;
  /** Nur `openRunList` mit `discardable`: Knopf je Lauf, Knopf für alle und die beiden Fragen davor. */
  discard: string;
  discardAll: string;
  discardTitle: string;
  discardAllTitle: string;
  discardBody: string;
  /** Zeile eines versiegelten Laufs, der sich nicht öffnen lässt. */
  sealedRun: string;
  /** Lauf in der Liste, dessen Zustand unbekannt ist (`RunInfo.unavailable`). */
  sealedUnavailableRun: string;
}

export type RunRestoreStringsOverride = Partial<Omit<RunRestoreStrings, "state">> & { lang?: "en" | "de"; state?: Partial<Record<RunRestoreRowState, string>> };
export type SnapshotBrowserStringsOverride = Partial<SnapshotBrowserStrings> & { lang?: "en" | "de"; run?: RunRestoreStringsOverride };

export const RUN_RESTORE_STRINGS_EN: RunRestoreStrings = {
  title: "Restore run",
  cancel: "Cancel",
  apply: (n) => (n === 1 ? "Restore 1 file" : `Restore ${n} files`),
  select: (path) => `Restore ${path}`,
  state: {
    restore: "unchanged since the run — will be restored",
    changed: "changed since — not selected. Tick to overwrite anyway.",
    unverified: "unverified, no checksum stored — not selected. Tick to restore anyway.",
    gone: "deleted since — not selected. Tick to bring it back.",
    taken: "the old location is occupied — cannot be restored",
    missing: "no saved version — cannot be restored",
    blocked: "outside the notes of this vault — not restored",
    unreadable: "cannot be read right now — left as it is. Try again in a moment.",
    "not-text": "not a text file, so it cannot be saved first — left as it is",
    linked: "cannot be moved back — a note linking to it is not UTF-8 text and would be damaged",
  },
  deletes: "created by this run — restoring deletes it",
  movesBack: (to) => `moves back to ${to}`,
  nothing: "Nothing to restore from this run.",
  sealedTitle: "Run can no longer be read",
  sealedBody: "This run is sealed and cannot be opened: the key has been replaced since, or its data is damaged. Discarding deletes the run for good.",
  sealedDiscard: "Discard run",
  sealedUnavailable: "This sealed run cannot be read right now: try again later, or unlock the plugin first. Nothing was discarded.",
  restored: (n, left) => (left === 0 ? `Restored ${n} file(s).` : `Restored ${n} file(s), ${left} left as they are.`),
  changedMeanwhile: (names, more) => `Changed in the meantime, so nothing was overwritten there: ${names.map((n) => `“${n}”`).join(", ")}${more > 0 ? ` and ${more} more` : ""}. Restore again if you still want the earlier version.`,
  failed: (message) => `Restoring failed: ${message}`,
};

export const RUN_RESTORE_STRINGS_DE: RunRestoreStrings = {
  title: "Lauf zurückholen",
  cancel: "Abbrechen",
  apply: (n) => (n === 1 ? "1 Datei zurückholen" : `${n} Dateien zurückholen`),
  select: (path) => `${path} zurückholen`,
  state: {
    restore: "seit dem Lauf unverändert — wird zurückgeholt",
    changed: "seither geändert — nicht ausgewählt. Anhaken, um trotzdem zu überschreiben.",
    unverified: "ungeprüft, keine Prüfsumme gespeichert — nicht ausgewählt. Anhaken, um trotzdem zurückzuholen.",
    gone: "seither gelöscht — nicht ausgewählt. Anhaken, um die Datei wiederherzustellen.",
    taken: "der alte Ort ist belegt — nicht zurückholbar",
    missing: "kein gesicherter Stand — nicht zurückholbar",
    blocked: "außerhalb der Notizen dieses Vaults — wird nicht zurückgeholt",
    unreadable: "lässt sich gerade nicht lesen — bleibt, wie sie ist. Versuch es gleich noch einmal.",
    "not-text": "keine Textdatei, lässt sich nicht vorher sichern — bleibt, wie sie ist",
    linked: "lässt sich nicht zurückschieben — eine verlinkende Notiz ist kein UTF-8-Text und nähme Schaden",
  },
  deletes: "von diesem Lauf angelegt — Zurückholen löscht sie",
  movesBack: (to) => `wird nach ${to} zurückverschoben`,
  nothing: "Dieser Lauf enthält nichts zum Zurückholen.",
  sealedTitle: "Lauf nicht mehr lesbar",
  sealedBody: "Dieser Lauf ist versiegelt und lässt sich nicht öffnen: Der Schlüssel wurde seither vorgedreht, oder die Daten sind beschädigt. Verwerfen löscht den Lauf endgültig.",
  sealedDiscard: "Lauf verwerfen",
  sealedUnavailable: "Dieser versiegelte Lauf ist gerade nicht lesbar: später erneut versuchen oder erst das Plugin entsperren. Es wurde nichts verworfen.",
  restored: (n, left) => (left === 0 ? `${n} Datei(en) zurückgeholt.` : `${n} Datei(en) zurückgeholt, ${left} bleiben, wie sie sind.`),
  changedMeanwhile: (names, more) => `Inzwischen geändert, dort wurde nichts überschrieben: ${names.map((n) => `„${n}“`).join(", ")}${more > 0 ? ` und ${more} weitere` : ""}. Hol noch einmal zurück, wenn du den früheren Stand trotzdem willst.`,
  failed: (message) => `Zurückholen fehlgeschlagen: ${message}`,
};

export const SNAPSHOT_BROWSER_STRINGS_EN: SnapshotBrowserStrings = {
  title: "Versions of this file",
  command: "Versions of this file",
  button: "Versions",
  loading: "Loading…",
  noFile: "No file is open.",
  standsHeading: "Saved versions",
  runsHeading: "Runs that changed this file",
  groups: { today: "Today", days: "Days", weeks: "Weeks", months: "Months" },
  empty: "No saved versions yet. One is saved before this plugin overwrites the file.",
  back: "Back",
  restoreStand: "Restore this version",
  restoreRun: "Restore the whole run…",
  beforeRestore: "before a restore",
  earlierFile: "probably an earlier file of this name",
  files: (n) => (n === 1 ? "1 file" : `${n} files`),
  legend: "Changes since this version: underlined was added, struck through was removed. Restoring undoes them.",
  legendReadOnly: "Changes since this version: underlined was added, struck through was removed.",
  same: "The file holds exactly this version.",
  missingToday: "The file does not exist today; restoring creates it.",
  missingTodayReadOnly: "The file does not exist today.",
  removed: "Removed",
  added: "Added",
  skipped: (n) => `… ${n} unchanged characters …`,
  tooLarge: "This version or the file is too large to compare here. Restoring still works.",
  tooLargeReadOnly: "This version or the file is too large to compare here.",
  restored: "Restored. The previous state is now the newest version in the list.",
  unchanged: "Nothing to restore: the file already holds this version.",
  stale: "The file changed in the meantime; nothing was overwritten.",
  notText: "This is not a text file; the version cannot be shown or restored here.",
  binaryDiffers: (stand, today) => `This file is not compared line by line. This version: ${stand}. Today: ${today}. Restoring replaces the file with this version.`,
  failed: (message) => `Could not do that: ${message}`,
  runCreated: "This run created the file; there is no earlier version of it.",
  runMoved: "This run only moved the file; its content was not saved, so there is nothing to compare.",
  runPreImage: "The file before this run, compared with today.",
  allRuns: "Saved runs",
  runsCommand: "Restore a run",
  noRuns: "No saved runs yet. One is saved before this plugin changes several files.",
  discard: "Discard",
  discardAll: "Discard all runs",
  discardTitle: "Discard this run?",
  discardAllTitle: "Discard all runs?",
  discardBody: "The saved state from before the run is deleted for good. The notes stay as they are; the run can no longer be restored.",
  sealedRun: "no longer readable",
  sealedUnavailableRun: "not readable right now",
};

export const SNAPSHOT_BROWSER_STRINGS_DE: SnapshotBrowserStrings = {
  title: "Stände dieser Datei",
  command: "Stände dieser Datei anzeigen",
  button: "Stände",
  loading: "Lädt …",
  noFile: "Keine Datei ist geöffnet.",
  standsHeading: "Gesicherte Stände",
  runsHeading: "Läufe, die diese Datei geändert haben",
  groups: { today: "Heute", days: "Tage", weeks: "Wochen", months: "Monate" },
  empty: "Noch keine Stände. Bevor dieses Plugin die Datei überschreibt, sichert es einen.",
  back: "Zurück",
  restoreStand: "Diesen Stand zurückholen",
  restoreRun: "Ganzen Lauf zurückholen …",
  beforeRestore: "vor einem Zurückholen",
  earlierFile: "vermutlich frühere Datei dieses Namens",
  files: (n) => (n === 1 ? "1 Datei" : `${n} Dateien`),
  legend: "Änderungen seit diesem Stand: Unterstrichenes kam hinzu, Durchgestrichenes fiel weg. Zurückholen macht sie rückgängig.",
  legendReadOnly: "Änderungen seit diesem Stand: Unterstrichenes kam hinzu, Durchgestrichenes fiel weg.",
  same: "Die Datei trägt genau diesen Stand.",
  missingToday: "Die Datei gibt es heute nicht; Zurückholen legt sie an.",
  missingTodayReadOnly: "Die Datei gibt es heute nicht.",
  removed: "Entfernt",
  added: "Hinzugefügt",
  skipped: (n) => `… ${n} unveränderte Zeichen …`,
  tooLarge: "Der Stand oder die Datei ist zu groß für den Vergleich. Zurückholen geht trotzdem.",
  tooLargeReadOnly: "Der Stand oder die Datei ist zu groß für den Vergleich.",
  restored: "Zurückgeholt. Der bisherige Stand steht jetzt als neuester Stand in der Liste.",
  unchanged: "Nichts zurückzuholen: Die Datei trägt diesen Stand schon.",
  stale: "Die Datei hat sich inzwischen geändert; nichts wurde überschrieben.",
  notText: "Das ist keine Textdatei; der Stand lässt sich hier weder zeigen noch zurückholen.",
  binaryDiffers: (stand, today) => `Diese Datei wird nicht Zeile für Zeile verglichen. Dieser Stand: ${stand}. Heute: ${today}. Zurückholen ersetzt die Datei durch diesen Stand.`,
  failed: (message) => `Das ging nicht: ${message}`,
  runCreated: "Dieser Lauf hat die Datei angelegt; es gibt keinen früheren Stand.",
  runMoved: "Dieser Lauf hat die Datei nur verschoben; ihr Inhalt wurde nicht gesichert, es gibt nichts zu vergleichen.",
  runPreImage: "Die Datei vor diesem Lauf, verglichen mit heute.",
  allRuns: "Gesicherte Läufe",
  runsCommand: "Lauf zurückholen",
  noRuns: "Noch keine gesicherten Läufe. Einer wird gesichert, bevor dieses Plugin mehrere Dateien ändert.",
  discard: "Verwerfen",
  discardAll: "Alle Läufe verwerfen",
  discardTitle: "Diesen Lauf verwerfen?",
  discardAllTitle: "Alle Läufe verwerfen?",
  discardBody: "Der gesicherte Stand von vor dem Lauf wird endgültig gelöscht. Die Notizen bleiben, wie sie sind; der Lauf lässt sich nicht mehr zurückholen.",
  sealedRun: "nicht mehr lesbar",
  sealedUnavailableRun: "gerade nicht lesbar",
};

export function resolveRunRestoreStrings(override?: RunRestoreStringsOverride): RunRestoreStrings {
  const base = override?.lang === "de" ? RUN_RESTORE_STRINGS_DE : RUN_RESTORE_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, state, ...rest } = override;
  return { ...base, ...rest, state: { ...base.state, ...state } };
}

export function resolveSnapshotBrowserStrings(override?: SnapshotBrowserStringsOverride): SnapshotBrowserStrings {
  const base = override?.lang === "de" ? SNAPSHOT_BROWSER_STRINGS_DE : SNAPSHOT_BROWSER_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, run: _run, ...rest } = override;
  return { ...base, ...rest };
}
