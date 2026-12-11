// vendored from obsidian-kit@0.149.0, src/obsidian/run-snapshot.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: obsidian-transmute `src/obsidian/snapshot-io.ts:21` (`writeSnapshot`, `finalizeSnapshot`, `restoreSnapshot`, `rotateSnapshots`; bestes Exemplar), settings-assistant
// `src/obsidian/snapshots.ts:34` (`beginSnapshot` mit `existed`, `pruneSnapshots` mit `protect`, `freeDirName`), vault-crews `src/obsidian/snapshot-store.ts:19` (`capture` je Schreibvorgang,
// `captureMove`, `finalize`, GFS mit `keepNewest`). Divergenz-Lauf 2026-11-25, Task „Schnappschuss je Lauf mit Manifest und Rückholen“, gebaut Welle 39 (kw39c). Der reine Teil (Format,
// Altformate, Hash, Rückhol-Plan) ist code-kit `pure/run-manifest`; hier liegen Ordner, Schreiben, Lesen und Anwenden.
//
// Ein Schnappschuss JE LAUF: Ein Lauf ändert, legt an, löscht oder verschiebt mehrere Dateien, und als Ganzes wird er zurückgeholt. Das Gegenstück zu `file-snapshot`, das einen Stand je
// Datei hält und ausdünnt. Die Stände eines Laufs liegen NICHT in `by-file/`, weil dort die Staffelung je Datei einen Stand löschen kann, auf den ein Manifest noch zeigt.
//
// ── Ablage ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `<configDir>/plugins/<pluginId>/snapshots/by-run/<Stempel>/manifest.json` und `files/<Pfad vor dem Lauf>` (der Vorabstand behält seinen Namen und öffnet im Dateimanager).
// Der Stempel ist UTC mit Millisekunden (`stampedName`). Zwei gleichzeitige Läufe bekommen verschiedene Ordner: Der Name wird vor dem Prüfen reserviert (`reservePath`, synchron),
// danach geprüft und angelegt, ein belegter Name rückt eine Millisekunde weiter. `freeDirName` (settings-assistant, `-2`, `-3`) ist damit unnötig.
//
// ── Zwei Phasen ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 1. `capture(paths)` VOR der ersten Änderung an einem Pfad: Der Vorabstand wird gesichert, falls die Datei existiert (sonst gilt sie als vom Lauf angelegt), danach wird das
//    Manifest geschrieben (write-ahead). Scheitert das Sichern, wirft `capture`, und der Aufrufer schreibt nichts. Ein Pfad wird nur beim ersten Mal gesichert (first-write-wins).
//    `captureMove(from, to)` VOR dem Umbenennen sichert den Vorabstand von `from` mit.
// 2. `finish()` NACH dem Lauf: Für jeden Pfad wird der Hash dessen nachgetragen, was der Lauf hinterlassen hat (`afterHash`, bei einer gelöschten Datei `afterAbsent`).
// Ohne Argument liest `finish` dafür die Dateien. Mit `finish(left)` sagt der Aufrufer, was sein Lauf hinterlassen hat (`entry.path` → Text, `null`: fehlt): Gelesen wird keine Datei
// des Laufs, und ein nicht genannter Pfad gilt als vom Lauf unverändert (Vorabstand; eine Datei, die es vorher nicht gab, als abwesend). So zählt eine fremde Änderung während des
// Laufs nie als sein Ergebnis (obsidian-transmute und settings-assistant bogen dafür `io.read` um). Schlüssel ohne Eintrag werden übergangen.
// Bricht der Lauf zwischen den Phasen ab, reicht das Manifest der ersten Phase zum Rückholen; seine Einträge sind `unverified` und brauchen die Freigabe des Aufrufers (`force`).
//
// ── Scheitert das Sichern ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ein Pfad gilt erst als gesichert, wenn das Manifest mit ihm geschrieben ist. Wirft `capture` oder `captureMove`, solange der Lauf noch keinen Eintrag hat, wird sein Ordner
// entfernt, damit kein leerer Lauf in der Liste steht; `finish` tut dann nichts. Sichert derselbe Lauf danach weiter, entsteht der Ordner neu, und wirft, wenn ihn inzwischen
// ein anderer Lauf belegt. Ebenso räumt `startRunSnapshot` ab, wenn schon das erste Manifest nicht zu schreiben ist.
//
// ── Rückholen (`restoreRun`) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ohne `force` nur Einträge, deren Datei noch genau das enthält, was der Lauf hinterlassen hat. Eine fremde Änderung dazwischen meldet den Pfad (`changed`) und holt ihn nicht zurück.
// Eine angelegte Datei wird gelöscht, eine verschobene zurückgeschoben; eine fremde Datei am Herkunftspfad wird nie überschrieben (`taken`). Entscheidungen: `pure/run-manifest`.
// Mit `dryRun` gibt es nur den Plan, etwa für einen Bestätigungsdialog (vault-crews).
// `only` wählt Einträge aus (`entry.path`): Die übrigen werden weder gelesen noch geplant noch gemeldet; ein Pfad, der nicht im Lauf steht, wird abgelehnt. `only` gibt nichts frei,
// das tut allein `force`. Mit `stopOnError` läuft nach dem ersten Fehler keine Aktion mehr; Einträge, die dadurch nicht (oder nur halb, etwa erst zurückgeschoben) liefen, stehen in
// `skipped`, ein zweiter Aufruf holt sie nach. Ohne `stopOnError` betrifft ein Fehler nur seinen Eintrag. Was je Datei um den Schreibvorgang gehört (ein Plugin aus- und wieder
// einschalten), liegt im `io` des Aufrufers.
//
// ── Altbestand der Träger: nur lesen, nie umschreiben ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `legacy: { format, dir }` liest die Läufe, die ein Träger vor der Umstellung geschrieben hat, an ihrem Ort (`<configDir>/plugins/<pluginId>/<dir>/<Ordner>/manifest.json`):
// transmute `{ format: "transmute", dir: "snapshots" }`, settings-assistant `{ format: "settings-assistant", dir: "snapshots" }`, vault-crews `{ format: "vault-crews", dir: "undo" }`.
// Diese Läufe werden gelistet, zurückgeholt und mit den neuen zusammen ausgedünnt; kein Ordner wird umbenannt und kein Manifest umgeschrieben. Die Zeit eines Laufs steht im Manifest
// (`at`), nicht im Ordnernamen, deshalb werden auch transmute-Ordner von vor 0.14 (Stempel ohne Millisekunden) gelesen. Ein Ordner ohne lesbares Manifest bleibt liegen (unbekannt
// heißt behalten) und wird als `unreadable` gezählt.
//
// ── Ausdünnen (`pruneRuns`, und am Ende von `finish`) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Kit-GFS (`selectGfsRetention`, Vorgabe `DEFAULT_GFS_POLICY`) über alle Läufe des Plugins, neue und alte zusammen. Der jüngste Lauf bleibt immer (`keepNewest`), der eben
// abgeschlossene auch (`protect`), dazu was der Träger über `keep` nennt. Ein Fehler beim Ausdünnen macht den Lauf nicht ungültig.
//
// ── Schreibwege ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `io` liest und schreibt die Dateien des Laufs (nicht die Schnappschüsse). Die Vorgabe `vaultRunIo(app)` nimmt für Dateien im Vault-Index die Vault-API (`modify`, `create`,
// `fileManager.renameFile` zieht Links nach, `fileManager.trashFile` folgt der Papierkorb-Einstellung) und für Dateien außerhalb des Index (`configDir`) den Adapter.
// settings-assistant gibt eigene Wege mit (Konfig-Dateien und Plugin-Neustart).
// vault-crews nutzt den Baustein noch nicht (Welle 39, Dach-Task „Schnappschuss je Lauf“): Es behandelt `gone` anders, adressiert Läufe über die `runId` seines Orchestrators, und sein
// `SnapshotStore` ist ein Port des obsidian-freien Kerns; `legacy` liest seinen Altbestand schon heute.
//
// ── Wem das Manifest gehört ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Manifest und Vorabstände liegen unter `configDir`; ändern kann sie, wer dort schreibt (Sync, geteilter Vault, ein anderes Plugin). Sie sind Eingaben (Opus-Review 2026-12-05:
// ein zwischen Lauf und Rückgängig getauschtes Manifest schrieb `file:/…` außerhalb des Vaults und die `main.js` eines anderen Plugins). `restoreRun` sichert sich dreifach:
// 1. Läufe dieser Sitzung: Wer den Lauf geschrieben hat, merkt sich Manifest und SHA-256 jedes Vorabstands. Weicht etwas davon ab, wirft `restoreRun` und schreibt nichts.
//    Ein so geprüfter Lauf ist keine fremde Eingabe: Zurückholen macht nur rückgängig, was der Aufrufer selbst gesichert hat.
// 2. Pfadregel an der Schreibstelle für jeden anderen Lauf (frühere Sitzung, untergeschoben): ohne `allowPath` nur sichtbarer Vault-Inhalt (`isVaultContentPath`), geprüft je Eintrag
//    (`path` und `movedFrom`). Ein gesperrter Eintrag wird weder gelesen noch geschrieben und steht in `failed`; die übrigen laufen (ein einzelner Name darf keinen Lauf unbrauchbar machen).
//    Ein ausdrückliches `allowPath` gilt für jeden Lauf; `file:` am Anfang bleibt auch damit gesperrt (der Desktop-Adapter schriebe den absoluten Pfad, und ein Träger kann einen älteren
//    Manifest-Leser vendoren).
// 3. `checked`: Ein Aufrufer, der den Lauf vorher gelesen, geprüft und gezeigt hat, reicht genau diesen Stand herein; Manifest und Vorabstände werden dann nicht neu gelesen.
// Grenze: Für einen Lauf aus einer früheren Sitzung ohne `checked` bleibt nur die Pfadregel; eine getauschte Notiz im sichtbaren Vault ist dann nicht zu erkennen.
// **Entschieden (Welle 46): Das gilt auch für Binärdateien, sie verlangen keinen eigenen oder geprüften Lauf.** Ein untergeschobenes Manifest kann eine fremde Binärdatei im sichtbaren Vault in den Papierkorb legen, wenn es
// den SHA-256 ihrer Bytes nennt (gemessen an 1.15.1). Gründe: Parität mit Text (dort genügt der Text-Hash), nur Papierkorb statt endgültigem Löschen, `configDir` und `.git` sind gesperrt, und wer das Manifest schreiben kann,
// muss die Bytes vorher kennen. Strenger nur mit eigenem Beleg; „nur eigene Läufe“ nähme das Zurückholen nach einem Neustart (mailstone: „Letzten Import zurücknehmen“). Test: `run-snapshot-binaer`, „Entscheid (Welle 46)“.
//
// ── Binärdateien ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ein Vorabstand ist Text: Eine Datei, deren Bytes kein UTF-8 sind, wird weder gesichert (`capture` wirft) noch überschrieben noch verschoben. Hinterlässt ein Lauf aber eine
// Binärdatei, die er selbst angelegt hat (ein Anhang, eine `.eml`), trägt Phase 2 ihren Hash über die Bytes ein (`afterHash: "sha256:<hex>"`, nie über ein Text-Lesen, das
// verschiedene Bytes zu denselben Ersatzzeichen macht). `restoreRun` löscht sie (Papierkorb) nur, wenn ihre Bytes noch genau diese sind; `force` gibt sie nicht frei.
// Ein älterer Manifest-Leser (code-kit `matchesStoredHash`) liest die Form nie als „unverändert“, sondern als `changed`.
//
// Mit `bareBinaryMoves` holt das Zurückholen einen REINEN Zug einer Binärdatei durch Umbenennen auf einen freien Platz zurück (Welle 42, Altläufe von vault-crews). Neu erfasst wird ein
// solcher Zug nicht: `fileManager.renameFile` kann die Datei beim Verschieben neu schreiben (nachgezogener Link, gemessen an 1.15.1), ohne Vorab-Abbild wären die Bytes verloren.
// Nur der Sicherungslauf davor hält den Zug fest (`holdBareMoves`). Beim Zurückholen selbst gilt dasselbe (zurück in einen tieferen Ordner mit relativem Link): die Bytes werden vor dem
// Umbenennen gelesen und als Kopie in den Lauf-Ordner gelegt, danach verglichen und bei Abweichung zurückgeschrieben. Gelingt das nicht, steht der Eintrag in `failed` und nennt die Kopie.
//
// Auch das Zurückschieben zieht Verweise nach: `restoreRun` schiebt eine Datei nicht, wenn eine Notiz mit Verweis auf sie (`metadataCache.resolvedLinks`) kein gültiges UTF-8 ist (`non-utf8-linkers`);
// der Eintrag steht in `failed` und nennt die Pfade, nichts ist verschoben. Der Plan (`dryRun`) nennt es vorher: derselbe Eintrag in `failed` und in `linkerBlocked`, der Dialog zeigt ihn ohne Haken (`linked`).
//
// Grenzen: Gesichert und verglichen wird Text, Binärdateien nur als vom Lauf angelegte und rein verschobene (s. o.). Ein Rückholen ist selbst kein Lauf; wer es rückgängig machen will, startet davor einen eigenen Lauf über dieselben Pfade
// (wie settings-assistant mit `origin: "restore:<id>"`).

import type { App, DataAdapter } from "obsidian";
import { TFile } from "obsidian";
import { isLinkRetarget, isLinkRetargetByMoves, linksToFile } from "../kit/link-retarget";
import { isValidPluginId } from "../kit/plugin-id";
import { isVaultContentPath } from "../kit/vault-write-guard";
import { nonUtf8Linkers } from "./non-utf8-linkers";
import { errorMessage } from "../kit/error-message";
import { ensureDir } from "../kit/ensure-dir";
import { DEFAULT_GFS_POLICY, type GfsCalendar, type GfsPolicy, selectGfsRetention, stampedName } from "../kit/rotation";
import { sha256Hex, sha256HexUtf8 } from "../kit/sha256";
import {
  type LegacyRunFormat, type RunManifest, type RunRestoreStep, RUN_MANIFEST_VERSION, finishRunManifest, isRestorable, isSafeRunPath, matchesStoredHash, parseRunManifest,
  planRunRestore, readLegacyRunManifest, recordRunMove, runTextHash, serializeRunManifest,
} from "../kit/run-manifest";
import { RUN_TREE, strictText } from "./file-snapshot";
import { reservePath } from "./path-reservation";

/** Wie die Dateien eines Laufs gelesen und geschrieben werden. `read` liefert `null`, wenn es die Datei nicht gibt. */
export interface RunSnapshotIo {
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

export interface RunLegacy {
  format: LegacyRunFormat;
  /** Ordner unter `<configDir>/plugins/<pluginId>/`, in dem die alten Läufe liegen (`snapshots`, `undo`). */
  dir: string;
}

export interface RunSnapshotOptions {
  pluginId: string;
  legacy?: RunLegacy;
  io?: RunSnapshotIo;
  policy?: GfsPolicy;
  calendar?: GfsCalendar;
  /**
   * Läufe (`id`), die das Ausdünnen zusätzlich zur Staffelung behält, etwa solche, die etwas gelöscht haben. Gefragt bei jedem Ausdünnen (`pruneRuns`, `finish`) mit dem Stand von
   * da, neueste zuerst. Der Aufrufer begrenzt die Zahl selbst; ohne `keep` ändert sich nichts. Wirft es, wird nichts gelöscht (`pruneError`).
   */
  keep?: (runs: readonly RunInfo[]) => readonly string[];
  /**
   * Nur die Rückhol-Seite: `restoreRun` und der Dialog schieben einen REINEN Zug ohne Vorab-Abbild, dessen Datei kein UTF-8 ist, per Umbenennen zurück (Altläufe von vault-crews).
   * Jeder Schritt, der schreibt oder löscht, bleibt gesperrt; `captureMove` wirft bei solchen Dateien weiter.
   */
  bareBinaryMoves?: boolean;
  /** Nur für den Sicherungslauf vor einem Zurückholen (`run-restore-modal`): `captureMove` hält bei einer Nicht-UTF-8-Datei nur den Zug fest. Kein Schreibweg eines Plugins setzt das. */
  holdBareMoves?: boolean;
}

export interface RunInfo {
  /** Ordner relativ zu `<configDir>/plugins/<pluginId>/`: `snapshots/by-run/<Stempel>` oder ein Ordner des Altbestands. */
  id: string;
  manifest: RunManifest;
  legacy: boolean;
  time: number;
}

export interface RunHandle {
  id: string;
  /** Phase 1 für Pfade, die der Lauf gleich ändert, anlegt oder löscht. Wirft, wenn ein Vorabstand nicht gesichert werden kann; ein Lauf ohne Eintrag verliert dabei seinen Ordner. */
  capture(paths: readonly string[]): Promise<void>;
  /** Phase 1 für ein Umbenennen, VOR `rename`. */
  captureMove(from: string, to: string): Promise<void>;
  /**
   * Phase 2, danach Ausdünnen. `pruneError`: das Ausdünnen scheiterte, der Lauf liegt trotzdem vollständig da.
   * `left`: was der Lauf je `entry.path` hinterlassen hat (`null`: die Datei fehlt; Bytes für eine Datei, die er binär angelegt hat); nicht genannte Pfade gelten als unverändert.
   * Ohne `left` werden die Dateien gelesen. Bytes, die kein UTF-8 sind, bekommen einen Hash über die Bytes (`sha256:…`), UTF-8-Bytes zählen als ihr Text.
   */
  finish(left?: ReadonlyMap<string, string | ArrayBuffer | null>): Promise<{ dropped: string[]; pruneError?: string }>;
  /** Verwirft den Lauf samt Ordner: für einen Lauf, der nichts bewirkt hat (das Schreiben danach scheiterte). Ein solcher Lauf nähme sonst beim Ausdünnen einem echten den Platz.
   *  Danach tut `finish` nichts. Wirft, wenn der Ordner nicht zu entfernen ist. */
  discard(): Promise<void>;
  manifest(): RunManifest;
  /** Je Dateipfad, was dieser Lauf vor der ersten Änderung gesehen hat (`null`: dort war keine Datei). Für `restoreRun({ secured })`: nur über genau diesem Stand wird geschrieben. */
  secured(): ReadonlyMap<string, string | null>;
}

export interface RestoreRunResult {
  steps: RunRestoreStep[];
  /** Pfade (`entry.path`), deren Schritt ausgeführt wurde. */
  restored: string[];
  /** Pfade, deren Schritt nicht lief, mit Entscheidung (`changed`, `unverified`, `gone`, `taken`, `missing`). */
  refused: { path: string; decision: RunRestoreStep["decision"] }[];
  failed: { path: string; message: string }[];
  /** Nur mit `stopOnError`: Pfade, die wegen eines früheren Fehlers nicht oder nur halb liefen. */
  skipped: string[];
  /** Nur mit `dryRun`: Einträge, deren Zug das Zurückholen abweisen wird, weil eine verlinkende Notiz kein UTF-8 ist (`non-utf8-linkers`); jeder steht auch in `failed`. */
  linkerBlocked?: { path: string; linkers: string[] }[];
}

/** Ein gelesener Lauf, wie ihn der Aufrufer geprüft und gezeigt hat: das Manifest (auch nur ein Teil der Einträge) und die Vorabstände, Schlüssel `entry.saved`. */
export interface CheckedRun {
  manifest: RunManifest;
  /** Die Vorabstände wie `io.read` sie liefert, also ohne BOM. */
  saved: ReadonlyMap<string, string>;
  /** Die Schlüssel von `saved`, deren Datei einen BOM trug; das Zurückholen schreibt ihn wieder davor. */
  bom?: ReadonlySet<string>;
}

const pluginDir = (app: App, pluginId: string): string => `${app.vault.configDir}/plugins/${pluginId}`;

/** Was diese Sitzung zu einem Lauf geschrieben hat: das Manifest als Text und der SHA-256 jedes Vorabstands (Schlüssel `entry.saved`). Je `App` und Lauf-Ordner, nur im Speicher. */
interface Written { text: string; saved: ReadonlyMap<string, string> }
const sessions = new WeakMap<App, Map<string, Written>>();
function writtenRuns(app: App): Map<string, Written> {
  let runs = sessions.get(app);
  if (!runs) { runs = new Map(); sessions.set(app, runs); }
  return runs;
}

/** Wirft, wenn ein Eintrag von `manifest` nicht so in dem steht, was diese Sitzung geschrieben hat. `whole`: es darf auch keiner fehlen (das Manifest kommt von der Platte). */
function assertAsWritten(own: Written, manifest: RunManifest, whole: boolean, id: string): void {
  const entries = new Map(parseRunManifest(own.text)?.entries.map((e) => [e.path, JSON.stringify(e)]));
  if ((whole && manifest.entries.length !== entries.size) || manifest.entries.some((e) => entries.get(e.path) !== JSON.stringify(e))) {
    throw new Error(`run ${JSON.stringify(id)} changed on disk since this session wrote it; nothing restored`);
  }
}

function checkOptions(o: RunSnapshotOptions): void {
  if (!isValidPluginId(o.pluginId)) throw new Error(`not a safe plugin id: ${JSON.stringify(o.pluginId)}`);
  if (o.legacy && !isSafeRunPath(o.legacy.dir)) throw new Error(`not a safe legacy dir: ${JSON.stringify(o.legacy.dir)}`);
}

async function exists(adapter: DataAdapter, path: string): Promise<boolean> {
  try { return await adapter.exists(path); } catch { return false; }
}

/** Wirft, wenn unter `path` eine Datei liegt, deren Bytes kein UTF-8 sind. Gelesen wird die Platte, nicht `io`: ein Text-Leseweg liefert schon Ersatzzeichen, und die zurückzuschreiben zerstörte die Datei. Ein Lesefehler wirft ebenfalls. */
async function requireText(adapter: DataAdapter, path: string, name: string = path): Promise<ArrayBuffer | null> {
  if (!(await adapter.exists(path))) return null;
  const data = await adapter.readBinary(path);
  if (strictText(data) === null) throw new Error(`${name} is not a text file; it cannot be saved or restored as text`);
  return data;
}

const linkerRefusal = (from: string, bad: readonly string[]): string =>
  `${from} was not moved back: Obsidian would rewrite the notes that link to it as UTF-8, and their bytes are not valid UTF-8: ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}`;

const BOM = "\uFEFF";
/** `vault.read` zieht einen BOM ab (gemessen an 1.15.1); jeder Vergleich und jeder Hash über `io.read` gilt deshalb dem Text OHNE BOM. */
const stripBom = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text);
const startsWithBom = (data: ArrayBuffer): boolean => { const b = new Uint8Array(data, 0, Math.min(3, data.byteLength)); return b.length === 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf; };

/** Vorsilbe des Byte-Hashes in `afterHash`. Ohne `-`: code-kit `matchesStoredHash` liest ihn sonst als Text-Hash mit Länge (und er passt nie auf einen Text). */
const BYTES_HASH = "sha256:";
/** Wie eine Binärdatei im Plan steht (`current`). Ob dort Bytes liegen, entscheidet nie dieser Wert (ein Text könnte ihn enthalten), sondern `binaryHash`. */
const binaryToken = (hash: string): string => `\uFFFF${hash}`;
const bytesHash = (data: ArrayBuffer): string => `${BYTES_HASH}${sha256Hex(new Uint8Array(data))}`;

/**
 * Löscht dieser Schritt nur eine Binärdatei, die der Lauf selbst angelegt hat (Byte-Hash im Manifest) und deren Bytes der Plan unverändert sah (`decision: "restore"`)? Nur so ist eine Binärdatei
 * ein Ziel des Zurückholens: Es gibt nichts zu sichern (der Papierkorb hält sie), der Byte-Hash ist der Nachweis. Der Dialog zeigt sie dann wie jede andere Zeile (`run-restore-modal`).
 */
export function isOwnBinaryDelete(entry: { afterHash: string | null } | undefined, step: RunRestoreStep): boolean {
  return step.decision === "restore" && entry?.afterHash?.startsWith(BYTES_HASH) === true && step.actions.length > 0 && step.actions.every((a) => a.op === "delete" && a.path === step.path);
}

/** Der Byte-Hash der Datei unter `path`, wenn ihre Bytes kein UTF-8 sind; `null` für eine Textdatei oder keine Datei. Ein Lesefehler wirft. */
async function binaryHash(adapter: DataAdapter, path: string): Promise<string | null> {
  if (!(await adapter.exists(path))) return null;
  const data = await adapter.readBinary(path);
  return strictText(data) === null ? bytesHash(data) : null;
}

/** Der Stand von `path` für Plan und Vergleich: bei einer Binärdatei ihr Byte-Hash und dessen Token (nie Ersatzzeichen), sonst der Text über `io`. */
async function readState(adapter: DataAdapter, io: RunSnapshotIo, path: string): Promise<{ state: string | null; bytes: string | null }> {
  const bytes = await binaryHash(adapter, path);
  return { state: bytes === null ? await io.read(path) : binaryToken(bytes), bytes };
}

/**
 * Verschiebt eine Binärdatei und stellt sicher, dass ihre Bytes danach dieselben sind: `fileManager.renameFile` liest eine Notiz als UTF-8 und schreibt sie neu, wenn es einen Verweis in ihr
 * nachzieht (gemessen an 1.15.1). Die Kopie in `runDir` liegt, bevor verschoben wird (ohne sie keine Verschiebung), und bleibt liegen, wenn die Bytes nicht zurückkommen.
 */
async function moveKeepingBytes(app: App, io: RunSnapshotIo, runDir: string, from: string, to: string): Promise<void> {
  const adapter = app.vault.adapter;
  const bytes = await adapter.readBinary(from);
  const hash = bytesHash(bytes);
  const copy = `${runDir}/kept-${hash.slice(BYTES_HASH.length, BYTES_HASH.length + 16)}.bak`;
  await adapter.writeBinary(copy, bytes);
  try {
    await io.rename(from, to);
  } catch (error) {
    if (await binaryHash(adapter, from) === hash) await adapter.remove(copy).catch(() => undefined);
    throw error;
  }
  try {
    if (bytesHash(await adapter.readBinary(to)) !== hash) {
      const file = app.vault.getFileByPath(to);
      if (file) await app.vault.modifyBinary(file, bytes);
      else await adapter.writeBinary(to, bytes);
      if (bytesHash(await adapter.readBinary(to)) !== hash) throw new Error("the bytes differ after writing them back");
    }
  } catch (error) {
    throw new Error(`${to} was moved, but its original bytes could not be written back (${errorMessage(error)}); a copy lies at ${copy}`);
  }
  await adapter.remove(copy).catch(() => undefined);
}

/** Die Vorgabe für `io`: Vault-API für Dateien im Index, Adapter für alles andere (etwa unter `configDir`). */
export function vaultRunIo(app: App): RunSnapshotIo {
  const adapter = app.vault.adapter;
  const fileAt = (path: string): TFile | null => {
    const f = app.vault.getFileByPath(path);
    return f instanceof TFile ? f : null;
  };
  const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));
  return {
    async read(path) {
      const f = fileAt(path);
      if (f) return app.vault.read(f);
      return (await exists(adapter, path)) ? adapter.read(path) : null;
    },
    async write(path, text) {
      const f = fileAt(path);
      if (f) { await app.vault.modify(f, text); return; }
      if (await exists(adapter, path)) { await adapter.write(path, text); return; }
      if (parentOf(path) !== "") await ensureDir(adapter, parentOf(path));
      if (path.startsWith(`${app.vault.configDir}/`)) await adapter.write(path, text);
      else await app.vault.create(path, text);
    },
    async remove(path) {
      const f = fileAt(path);
      if (f) { await app.fileManager.trashFile(f); return; }
      // Nicht im Index (unter `configDir`, oder auf einer Platte ohne Groß/klein anders geschrieben): auch dann in den Papierkorb, nie endgültig.
      if ((await exists(adapter, path)) && !(await adapter.trashSystem(path))) await adapter.trashLocal(path);
    },
    async rename(from, to) {
      if (parentOf(to) !== "") await ensureDir(adapter, parentOf(to));
      const f = fileAt(from);
      if (f) await app.fileManager.renameFile(f, to);
      else await adapter.rename(from, to);
    },
  };
}

const pathsOf = (e: { path: string; movedFrom?: string }): string[] => (e.movedFrom === undefined ? [e.path] : [e.path, e.movedFrom]);

/** Der Text eines Vorabstands, mit einem BOM am Anfang, wenn die Datei einen trug; `null`, wenn er fehlt, nicht lesbar oder kein UTF-8 ist. */
function readPreImage(adapter: DataAdapter, file: string): Promise<string | null> {
  // Aus den Bytes, nicht über `adapter.read`: ein BOM am Anfang bleibt so Teil des Texts (`strictText` behält ihn), egal wie der Adapter liest.
  return requireText(adapter, file).then((data) => (data === null ? null : strictText(data))).catch(() => null);
}

/** Startet einen Lauf: legt den Ordner an (zwei gleichzeitige Aufrufe bekommen verschiedene) und schreibt das leere Manifest. */
export async function startRunSnapshot(
  app: App,
  /* `thin: false`: `finish` dünnt nicht aus (Sicherungslauf vor einem Zurückholen: sonst fiele der Lauf, der gerade geholt wurde). */
  o: RunSnapshotOptions & { origin: string; meta?: Record<string, unknown>; now?: Date; thin?: boolean },
): Promise<RunHandle> {
  checkOptions(o);
  const adapter = app.vault.adapter;
  const io = o.io ?? vaultRunIo(app);
  const base = `${pluginDir(app, o.pluginId)}/snapshots/${RUN_TREE}`;
  let time = (o.now ?? new Date()).getTime();
  let dir = "";
  let name = "";
  let manifest: RunManifest = { version: RUN_MANIFEST_VERSION, at: "", origin: o.origin, entries: [] };
  if (o.meta !== undefined) manifest.meta = o.meta;
  const hashes = new Map<string, string>();
  const writeManifest = async (m: RunManifest): Promise<void> => {
    const text = serializeRunManifest(m);
    await adapter.write(`${dir}/manifest.json`, text);
    writtenRuns(app).set(dir, { text, saved: hashes });
  };
  // Ordner und Manifest entstehen zusammen: Scheitert eines, bleibt kein Ordner liegen. Nur unter einer Reservierung von `dir` rufen.
  const lay = async (m: RunManifest): Promise<void> => {
    try {
      await ensureDir(adapter, `${dir}/files`);
      await writeManifest(m);
    } catch (error) {
      await adapter.rmdir(dir, true).catch(() => undefined);
      throw error;
    }
  };
  for (let tries = 0; ; tries++) {
    if (tries >= 1000) throw new Error(`no free run folder under ${base}`);
    name = stampedName(time);
    dir = `${base}/${name}`;
    const release = reservePath(app, dir);
    if (release === null) { time += 1; continue; }
    try {
      // Ein Fehler beim Prüfen bricht ab: „unbekannt“ als „frei“ zu lesen, hieße einen fremden Lauf überschreiben und beim Aufräumen löschen.
      if (await adapter.exists(dir)) { time += 1; continue; }
      manifest = { ...manifest, at: new Date(time).toISOString() };
      await lay(manifest);
      break;
    } finally { release(); }
  }
  const id = `snapshots/${RUN_TREE}/${name}`;
  const known = (path: string): boolean => manifest.entries.some((e) => e.path === path);
  // Ein Lauf ruft capture oft nacheinander und auch gleichzeitig: die Aufrufe laufen in einer Kette, damit kein Manifest ein anderes überschreibt.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => undefined); return p; };

  // Der Stand im Speicher folgt der Platte, nie umgekehrt: Ein Pfad, dessen Manifest nicht geschrieben ist, gilt nicht als gesichert.
  const persist = async (next: RunManifest): Promise<void> => { await writeManifest(next); manifest = next; };

  let removed = false;
  const securing = async (f: () => Promise<void>): Promise<void> => {
    if (removed) {
      const release = reservePath(app, dir);
      if (release === null) throw new Error(`run folder ${dir} was taken meanwhile`);
      try {
        if (await adapter.exists(dir)) throw new Error(`run folder ${dir} was taken meanwhile`);
        await lay(manifest);
        removed = false;
      } finally { release(); }
    }
    try {
      await f();
    } catch (error) {
      if (manifest.entries.length === 0) {
        // Scheitert auch das Entfernen, bleibt der Ordner und der Lauf benutzbar; gemeldet wird der Fehler des Sicherns.
        await adapter.rmdir(dir, true).then(() => { removed = true; }, () => undefined);
      }
      throw error;
    }
  };

  const seen = new Map<string, string | null>();
  const note = (path: string, text: string | null): void => { if (!seen.has(path)) seen.set(path, text); };
  const save = async (path: string): Promise<string | null> => {
    if (!isSafeRunPath(path)) throw new Error(`not a safe path: ${JSON.stringify(path)}`);
    const data = await requireText(adapter, path);
    const text = await io.read(path);
    if (text === null) { note(path, null); return null; }
    // `io.read` (vault.read) zieht einen BOM ab; der Vorabstand trägt ihn weiter, damit das Zurückholen die Bytes der Notiz wieder herstellt. Der Stand für Vergleiche bleibt der von `io.read`.
    const kept = data !== null && startsWithBom(data) && !text.startsWith(BOM) ? `${BOM}${text}` : text;
    const saved = `files/${path}`;
    const target = `${dir}/${saved}`;
    await ensureDir(adapter, target.slice(0, target.lastIndexOf("/")));
    await adapter.write(target, kept);
    hashes.set(saved, sha256HexUtf8(kept));
    note(path, text);
    return saved;
  };

  // Phase 2: je Pfad Text (`null`: fehlt) für `finishRunManifest`, dazu der Byte-Hash der Pfade, an denen der Lauf eine Binärdatei hinterlassen hat.
  type After = { text: Map<string, string | null>; bytes: Map<string, string> };
  /** Was der Lauf hinterlassen hat, nach den Angaben des Aufrufers; ein nicht genannter Pfad ist unverändert (ein nicht lesbarer Vorabstand: ohne Nachweis). */
  const leftState = async (left: ReadonlyMap<string, string | ArrayBuffer | null>): Promise<After> => {
    const after = new Map<string, string | null>();
    const bytes = new Map<string, string>();
    for (const e of manifest.entries) {
      const given = left.get(e.path);
      if (given instanceof ArrayBuffer) {
        const text = strictText(given);
        if (text === null) bytes.set(e.path, bytesHash(given));
        // Der Stand des Laufs ist, was `io.read` später liefert: ohne BOM (sonst bliebe eine angelegte UTF-8-Datei mit BOM nach der Rücknahme liegen).
        after.set(e.path, text === null ? "" : stripBom(text));
      } else if (left.has(e.path)) after.set(e.path, given ?? null);
      else if (!e.existed) after.set(e.path, null);
      else if (e.saved !== null) {
        const text = await readPreImage(adapter, `${dir}/${e.saved}`);
        if (text !== null) after.set(e.path, stripBom(text));
      }
    }
    return { text: after, bytes };
  };
  const diskState = async (): Promise<After> => {
    const after = new Map<string, string | null>();
    const bytes = new Map<string, string>();
    for (const e of manifest.entries) {
      const hash = await binaryHash(adapter, e.path);
      if (hash !== null) bytes.set(e.path, hash);
      after.set(e.path, hash === null ? await io.read(e.path) : "");
    }
    return { text: after, bytes };
  };
  /** `finishRunManifest` (code-kit) hasht Text; für Binärdateien steht danach der Byte-Hash im selben Feld. */
  const finished = ({ text, bytes }: After): RunManifest => {
    const done = finishRunManifest(manifest, text);
    return { ...done, entries: done.entries.map((e) => { const hash = bytes.get(e.path); return hash === undefined ? e : { ...e, afterHash: hash }; }) };
  };

  return {
    id,
    manifest: () => manifest,
    secured: () => seen,
    capture: (paths) => serial(async () => {
      if (paths.some((p) => manifest.entries.some((e) => e.path === p && e.existed && e.movedFrom !== undefined && e.saved === null))) throw new Error("only the move of this file is recorded; its content cannot be secured");
      const fresh = [...new Set(paths)].filter((p) => !known(p));
      if (fresh.length === 0) return;
      await securing(async () => {
        const entries = [];
        for (const path of fresh) {
          const saved = await save(path);
          entries.push({ path, existed: saved !== null, saved, afterHash: null });
        }
        await persist({ ...manifest, entries: [...manifest.entries, ...entries] });
      });
    }),
    captureMove: (from, to) => serial(() => securing(async () => {
      if (!isSafeRunPath(to)) throw new Error(`not a safe path: ${JSON.stringify(to)}`);
      if (known(to)) throw new Error(`a run entry already sits at ${JSON.stringify(to)}; moving onto it is not recorded`);
      if (!isSafeRunPath(from)) throw new Error(`not a safe path: ${JSON.stringify(from)}`);
      const bare = o.holdBareMoves === true && (await binaryHash(adapter, from)) !== null;
      const saved = known(from) || bare ? null : await save(from);
      await persist(recordRunMove(manifest, from, to, saved));
      note(to, null);
    })),
    discard: () => serial(async () => {
      if (removed) return;
      await adapter.rmdir(dir, true);
      removed = true;
    }),
    finish: (left) => serial(async () => {
      if (removed) return { dropped: [] };
      if (manifest.entries.length === 0) {
        // Ein Lauf ohne Eintrag hat nichts bewirkt und nähme beim Ausdünnen einem echten den Platz. Lässt sich der Ordner nicht entfernen, gilt er wie jeder andere.
        try { await adapter.rmdir(dir, true); removed = true; return { dropped: [] }; } catch { /* bleibt liegen */ }
      }
      await persist(finished(left === undefined ? await diskState() : await leftState(left)));
      if (o.thin === false) return { dropped: [] };
      try {
        return { dropped: await pruneRuns(app, { ...o, protect: [id], now: new Date(Math.max(time, Date.now())) }) };
      } catch (error) {
        return { dropped: [], pruneError: errorMessage(error) };
      }
    }),
  };
}

async function folders(adapter: DataAdapter, dir: string): Promise<string[]> {
  if (!(await exists(adapter, dir))) return [];
  return (await adapter.list(dir)).folders.map((f) => f.slice(dir.length + 1));
}

async function readJson(adapter: DataAdapter, path: string): Promise<unknown> {
  try { return JSON.parse(await adapter.read(path)) as unknown; } catch { return undefined; }
}

/** Die Byte-Kopien im Ordner eines Laufs (`moveKeepingBytes` legt sie an und räumt sie nur nach Erfolg weg); ein Fehler beim Listen heißt: keine bekannt. */
async function keptCopies(adapter: DataAdapter, runDir: string): Promise<string[]> {
  try { return (await adapter.list(runDir)).files.filter((f) => /\/kept-[0-9a-f]{16}\.bak$/.test(f)); } catch { return []; }
}

/**
 * Verwirft einen Lauf endgültig (`id` aus `listRuns`): nur auf die ausdrückliche Wahl des Nutzers. Liegt im Ordner eine Byte-Kopie (`kept-….bak`: ein Zurückschreiben scheiterte und diese Datei
 * ist die einzige Kopie ihrer Bytes), bleibt sie samt Ordner liegen und steht in `kept`; alles andere des Laufs wird entfernt. Wirft, wenn der Ordner nicht zu entfernen ist.
 */
export async function discardRun(app: App, o: RunSnapshotOptions & { id: string }): Promise<{ kept: string[] }> {
  checkOptions(o);
  if (!isSafeRunPath(o.id)) throw new Error(`not a safe run id: ${JSON.stringify(o.id)}`);
  const adapter = app.vault.adapter;
  const dir = `${pluginDir(app, o.pluginId)}/${o.id}`;
  const kept = await keptCopies(adapter, dir);
  if (kept.length === 0) { await adapter.rmdir(dir, true); return { kept }; }
  const keep = new Set(kept);
  const listing = await adapter.list(dir);
  for (const f of listing.files) if (!keep.has(f)) await adapter.remove(f);
  for (const d of listing.folders) await adapter.rmdir(d, true);
  return { kept };
}

/** Alle lesbaren Läufe, neueste zuerst; `unreadable` zählt Ordner ohne lesbares Manifest (sie bleiben liegen). */
export async function listRuns(app: App, o: RunSnapshotOptions): Promise<{ runs: RunInfo[]; unreadable: number }> {
  checkOptions(o);
  const adapter = app.vault.adapter;
  const root = pluginDir(app, o.pluginId);
  const runs: RunInfo[] = [];
  let unreadable = 0;
  const add = (id: string, manifest: RunManifest | null, legacy: boolean): void => {
    const time = manifest ? Date.parse(manifest.at) : NaN;
    if (manifest && Number.isFinite(time)) runs.push({ id, manifest, legacy, time });
    else unreadable++;
  };
  const kitDir = `${root}/snapshots/${RUN_TREE}`;
  for (const name of await folders(adapter, kitDir)) {
    add(`snapshots/${RUN_TREE}/${name}`, parseRunManifest(await adapter.read(`${kitDir}/${name}/manifest.json`).catch(() => "")), false);
  }
  if (o.legacy) {
    const legacyDir = `${root}/${o.legacy.dir}`;
    for (const name of await folders(adapter, legacyDir)) {
      if (name === RUN_TREE || name === "by-file") continue;
      add(`${o.legacy.dir}/${name}`, readLegacyRunManifest(o.legacy.format, await readJson(adapter, `${legacyDir}/${name}/manifest.json`)), true);
    }
  }
  runs.sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : -1));
  return { runs, unreadable };
}

/** Dünnt alle Läufe des Plugins nach Kit-GFS aus (neue und alte zusammen); der jüngste und `protect` bleiben. Liefert die gelöschten `id`s. */
export async function pruneRuns(
  app: App,
  o: RunSnapshotOptions & { now?: Date; protect?: readonly string[] },
): Promise<string[]> {
  const { runs } = await listRuns(app, o);
  const root = pluginDir(app, o.pluginId);
  // Ein Lauf, in dem eine Byte-Kopie liegt (`kept-….bak`: das Zurückschreiben scheiterte), hält die einzige Kopie der Bytes: er fällt nie.
  const holding: string[] = [];
  for (const r of runs) if ((await keptCopies(app.vault.adapter, `${root}/${r.id}`)).length > 0) holding.push(r.id);
  const { drop } = selectGfsRetention(runs.map((r) => ({ name: r.id, time: r.time })), (o.now ?? new Date()).getTime(), {
    policy: o.policy ?? DEFAULT_GFS_POLICY, calendar: o.calendar, keepNewest: true, protect: [...(o.protect ?? []), ...holding, ...(o.keep?.(runs) ?? [])],
  });
  for (const id of drop) {
    await app.vault.adapter.rmdir(`${root}/${id}`, true);
    // Das Sitzungsgedächtnis bleibt: ein unter der alten Kennung neu untergeschobener Lauf weicht davon ab (Wurf), ein vom Sync unverändert zurückgebrachter nicht.
  }
  return drop;
}

/** Das Manifest, mit dem zurückgeholt wird: das geprüfte des Aufrufers (der Lauf muss noch da sein, sein Manifest wird nicht gelesen), sonst das auf der Platte. */
async function manifestToRestore(app: App, o: RunSnapshotOptions & { id: string; checked?: CheckedRun }): Promise<RunManifest> {
  checkOptions(o);
  const missing = new Error(`no readable run ${JSON.stringify(o.id)}`);
  if (o.checked === undefined) {
    const run = (await listRuns(app, o)).runs.find((r) => r.id === o.id);
    if (!run) throw missing;
    return run.manifest;
  }
  if (!isSafeRunPath(o.id) || !(await exists(app.vault.adapter, `${pluginDir(app, o.pluginId)}/${o.id}/manifest.json`))) throw missing;
  const manifest = parseRunManifest(serializeRunManifest(o.checked.manifest));
  if (!manifest) throw new Error(`not a safe manifest for run ${JSON.stringify(o.id)}`);
  return manifest;
}

/**
 * Welche Orte `restoreRun` für diesen Lauf beschreiben darf: `allowPath` des Aufrufers, sonst bei einem Lauf dieser Sitzung alle, sonst sichtbarer Vault-Inhalt; `file:` am Anfang nie.
 * Ein Dialog sperrt mit derselben Funktion dieselben Zeilen.
 */
export function restorePathRule(app: App, o: { pluginId: string; id: string; allowPath?: (path: string) => boolean }): (path: string) => boolean {
  const own = writtenRuns(app).has(`${pluginDir(app, o.pluginId)}/${o.id}`);
  const rule = o.allowPath ?? ((path: string): boolean => own || isVaultContentPath(path, app.vault.configDir));
  return (path) => !path.startsWith("file:") && rule(path);
}

/**
 * Liest Manifest und Vorabstände eines Laufs EINMAL: der Stand, den ein Aufrufer prüft, zeigt und mit `checked` an `restoreRun` zurückgibt.
 * `allow`: Vorabstände nur für Einträge, deren Pfade (`path` und `movedFrom`) es alle zulässt. Ein fehlender oder nicht textlicher Vorabstand bleibt weg (`missing`).
 */
export async function readCheckedRun(app: App, o: RunSnapshotOptions & { id: string; allow?: (path: string) => boolean }): Promise<CheckedRun> {
  const manifest = await manifestToRestore(app, o);
  const saved = new Map<string, string>();
  const bom = new Set<string>();
  for (const e of manifest.entries) {
    if (e.saved === null || saved.has(e.saved) || (o.allow !== undefined && !pathsOf(e).every(o.allow))) continue;
    const text = await readPreImage(app.vault.adapter, `${pluginDir(app, o.pluginId)}/${o.id}/${e.saved}`);
    if (text === null) continue;
    saved.set(e.saved, stripBom(text));
    if (text.startsWith(BOM)) bom.add(e.saved);
  }
  return { manifest, saved, bom };
}

/**
 * Holt einen Lauf zurück (`id` aus `listRuns`). `only`: nur diese Pfade (`entry.path`). `force`: Pfade, die auch als `changed`, `unverified` oder `gone` zurückgeholt werden dürfen.
 * `stopOnError`: nach dem ersten Fehler läuft keine Aktion mehr (`skipped`).
 * `allowPath`: welche Orte beschrieben werden dürfen; ohne Angabe bei einem Lauf, den diese Sitzung nicht geschrieben hat, nur sichtbarer Vault-Inhalt (`isVaultContentPath`).
 * Ein gewählter Eintrag mit gesperrtem Ort wird weder gelesen noch geschrieben und steht in `failed` (nicht in `steps`); er hält die übrigen nicht auf, auch nicht mit `stopOnError`.
 * `checked`: der Stand, den der Aufrufer geprüft hat (`readCheckedRun`). Weicht ein Lauf dieser Sitzung von dem ab, was geschrieben wurde: Wurf, nichts wird geschrieben.
 * `secured` ist, was ein Sicherungslauf davor je Pfad gesehen hat (`RunHandle.secured()`): Geschrieben wird nur über genau diesem Stand, eine Änderung dazwischen steht in `failed`.
 *
 * **Nur Text, mit einer Ausnahme.** Eine Datei, deren Bytes kein UTF-8 sind, wird weder überschrieben noch verschoben (`failed`); ebenso ein Vorabstand, der kein UTF-8 ist.
 * Gelöscht wird sie nur, wenn der Lauf sie angelegt und ihren Byte-Hash eingetragen hat und ihre Bytes noch genau diese sind (`restore`); `force` gibt sie nicht frei.
 */
export async function restoreRun(
  app: App,
  o: RunSnapshotOptions & {
    id: string; only?: Iterable<string>; force?: Iterable<string>; dryRun?: boolean; stopOnError?: boolean;
    allowPath?: (path: string) => boolean; checked?: CheckedRun; secured?: ReadonlyMap<string, string | null>;
  },
): Promise<RestoreRunResult> {
  let manifest = await manifestToRestore(app, o);
  const io = o.io ?? vaultRunIo(app);
  const adapter = app.vault.adapter;
  const dir = `${pluginDir(app, o.pluginId)}/${o.id}`;
  const own = writtenRuns(app).get(dir);
  if (own) assertAsWritten(own, manifest, o.checked === undefined, o.id);
  const allEntries = manifest.entries;
  if (o.only !== undefined) {
    const only = new Set(o.only);
    const have = new Set(manifest.entries.map((e) => e.path));
    const unknown = [...only].filter((p) => !have.has(p));
    if (unknown.length > 0) throw new Error(`not in run ${o.id}: ${unknown.map((p) => JSON.stringify(p)).join(", ")}`);
    manifest = { ...manifest, entries: manifest.entries.filter((e) => only.has(e.path)) };
  }
  const allow = restorePathRule(app, o);
  const locked: RestoreRunResult["failed"] = [];
  manifest = {
    ...manifest,
    entries: manifest.entries.filter((e) => {
      const bad = pathsOf(e).find((p) => !allow(p));
      if (bad !== undefined) locked.push({ path: e.path, message: `not allowed to restore ${JSON.stringify(bad)} (run ${JSON.stringify(o.id)})` });
      return bad === undefined;
    }),
  };
  // `Map`, nie ein Objekt: eine Datei oder ein Verweis namens `constructor` oder `__proto__` ist ein Name wie jeder andere.
  const current = new Map<string, string | null>();
  /** Pfade, an denen eine Binärdatei liegt, mit ihrem Byte-Hash. */
  const binaryAt = new Map<string, string>();
  /** Vorabstände ohne BOM (wie `io.read`); `withBom`: die Schlüssel, deren Datei einen BOM trug, den das Schreiben wieder voranstellt. */
  const saved = new Map<string, string>();
  const withBom = new Set<string>();
  /** Einträge, deren Stand sich nicht lesen ließ: nur sie scheitern, der Rest des Laufs wird geplant. */
  const unreadable = new Map<string, string>();
  for (const e of manifest.entries) {
    try {
      for (const p of pathsOf(e)) {
        if (current.has(p)) continue;
        const { state, bytes } = await readState(adapter, io, p);
        current.set(p, state);
        if (bytes !== null) binaryAt.set(p, bytes);
      }
    } catch (error) {
      unreadable.set(e.path, errorMessage(error));
      continue;
    }
    if (e.saved !== null && !saved.has(e.saved)) {
      const stored = o.checked ? o.checked.saved.get(e.saved) ?? null : await readPreImage(adapter, `${dir}/${e.saved}`);
      if (stored === null) continue;
      const bom = o.checked ? o.checked.bom?.has(e.saved) === true : stored.startsWith(BOM);
      const raw = o.checked ? (bom ? `${BOM}${stored}` : stored) : stored;
      if (own && own.saved.get(e.saved) !== sha256HexUtf8(raw)) throw new Error(`pre-image ${e.saved} of run ${JSON.stringify(o.id)} changed on disk since this session wrote it; nothing restored`);
      saved.set(e.saved, o.checked ? stored : stripBom(raw));
      if (bom) withBom.add(e.saved);
    }
  }
  if (unreadable.size > 0) {
    for (const [path, message] of unreadable) locked.push({ path, message: `could not read the current state (${message}); nothing done for this entry` });
    manifest = { ...manifest, entries: manifest.entries.filter((e) => !unreadable.has(e.path)) };
  }
  // Eine Binärdatei steht in `current` als Token ihres Byte-Hashes. Passt er genau auf den eingetragenen, sieht der Plan einen Text-Hash, der auf das Token passt
  // (`restore`); sonst bleibt der Byte-Hash stehen, den kein Text trifft (`changed`). Die Entscheidung fällt also auf den Bytes, der Plan bleibt der von code-kit.
  const sameBytes = new Set(manifest.entries.filter((e) => e.afterHash?.startsWith(BYTES_HASH) === true && binaryAt.get(e.path) === e.afterHash).map((e) => e.path));
  // Ein Zug aus einem Altlauf (vault-crews bis 0.34.0) trägt den Hash des Texts, den `vault.read` damals lieferte, und keinen Vorabstand. Liegt dort heute eine Datei, deren Bytes kein UTF-8
  // sind, ist `current` ein Token und trifft den Hash nie: sie hieße „seither geändert“, obwohl niemand sie anfasste. Gleich ist sie, wenn die Ersatzzeichen-Dekodierung ihrer heutigen Bytes
  // diesen Hash trifft. Das entscheidet nur die Einordnung; geschrieben wird weiter byte-erhaltend (`bareBinaryMoves`).
  const sameLossy = new Set<string>();
  for (const e of manifest.entries) {
    if (e.saved !== null || e.movedFrom === undefined || e.afterHash === null || e.afterHash.startsWith(BYTES_HASH) || !binaryAt.has(e.path)) continue;
    try {
      if (matchesStoredHash(e.afterHash, new TextDecoder().decode(await adapter.readBinary(e.path)))) sameLossy.add(e.path);
    } catch { /* nicht lesbar: bleibt „geändert“ */ }
  }
  const planned: RunManifest = { ...manifest, entries: manifest.entries.map((e) => (sameBytes.has(e.path) || sameLossy.has(e.path) ? { ...e, afterHash: runTextHash(current.get(e.path) ?? "") } : e)) };
  // Ein reiner Zug schreibt beim Zurückholen keinen Vorabstand (unten, `moveAlone`). Steht die Datei wieder am alten Ort und weicht ihr Text nur in Verweisen auf Dateien ab, die der Lauf
  // verschoben hat, hält der Plan von code-kit den Ort für belegt (`taken`); der Eintrag ist aber erledigt. Das ist nur eine Einordnung: geschrieben wird dafür nichts. Den Vorabstand
  // stattdessen zurückzuschreiben, trüge den Verweis eines früheren Zugs desselben Laufs wieder ein.
  const runMoves = allEntries.flatMap((e): [string, string][] => (e.movedFrom === undefined ? [] : [[e.path, e.movedFrom]]));
  const backWithLinks = (step: RunRestoreStep): boolean => {
    const e = planned.entries.find((x) => x.path === step.path);
    if (step.decision !== "taken" || e?.movedFrom === undefined || e.saved === null || e.afterHash === null) return false;
    const before = saved.get(e.saved);
    const now = current.get(e.movedFrom) ?? null;
    if (before === undefined || now === null || (current.get(e.path) ?? null) !== null || binaryAt.has(e.movedFrom)) return false;
    return matchesStoredHash(e.afterHash, before) && isLinkRetargetByMoves(before, now, runMoves);
  };
  const steps = planRunRestore(planned, Object.fromEntries(current), Object.fromEntries(saved))
    .map((s): RunRestoreStep => (backWithLinks(s) ? { path: s.path, decision: "done", actions: [] } : s));
  const force = new Set(o.force ?? []);
  const result: RestoreRunResult = { steps, restored: [], refused: [], failed: locked, skipped: [] };
  const todo = steps.filter((s) => {
    if (isRestorable(s, force)) return true;
    if (s.decision !== "done") result.refused.push({ path: s.path, decision: s.decision });
    return false;
  });
  if (o.dryRun === true) {
    // Dieselbe Vorprüfung wie vor dem Zug, damit der Plan die Ablehnung vorher nennt. Auch für Schritte, die erst `force` freigibt.
    for (const step of steps) {
      for (const a of step.actions) {
        if (a.op !== "move") continue;
        const bad = await nonUtf8Linkers(app, a.from);
        if (bad.length === 0) continue;
        result.failed.push({ path: step.path, message: linkerRefusal(a.from, bad) });
        (result.linkerBlocked ??= []).push({ path: step.path, linkers: bad });
        break;
      }
    }
    return result;
  }
  // Erst alle Züge, dann alle Schreibvorgänge, dann alle Löschungen (`restoreActions`); ein Fehler betrifft nur seinen Eintrag.
  // Der Plan ist eine Momentaufnahme: unmittelbar vor jeder Aktion wird der Stand neu gelesen und mit dem verglichen, was der Plan sah (oder was eine frühere Aktion
  // desselben Eintrags hinterließ). Weicht er ab, unterbleibt die Aktion und der Eintrag steht in `failed`.
  const expected = new Map<string, string | null>([...current, ...(o.secured ?? [])]);
  // Ob Bytes erwartet werden, steht getrennt vom Wert: ein Text, der wie ein Token aussieht, gilt nie als die Binärdatei. Binärorte werden nur gelöscht, nie Ziel einer Aktion.
  const expectedBytes = new Map(binaryAt);
  const still = async (path: string): Promise<void> => {
    const now = await readState(adapter, io, path);
    if (now.state !== (expected.get(path) ?? null) || now.bytes !== (expectedBytes.get(path) ?? null)) throw new Error(`${path} changed after the restore plan was made`);
  };
  // Obsidian zieht beim Verschieben die Verweise nach, auch in Dateien, deren Schritt noch aussteht. Übernommen wird als neuer erwarteter Stand nur, was unmittelbar vor dem Zug
  // dem erwarteten entsprach und sich danach ausschließlich in Verweisen auf die verschobene Datei unterscheidet (`isLinkRetarget`); alles andere bleibt eine fremde Änderung.
  const linkingAsExpected = async (from: string, to: string): Promise<[string, string][]> => {
    const out: [string, string][] = [];
    for (const [path, state] of expected) {
      if (path === from || path === to || state === null || expectedBytes.has(path) || !linksToFile(state, from)) continue;
      const now = await readState(adapter, io, path);
      if (now.bytes === null && now.state === state) out.push([path, state]);
    }
    return out;
  };
  const followLinks = async (linking: readonly [string, string][], from: string, to: string): Promise<void> => {
    for (const [path, before] of linking) {
      const now = await readState(adapter, io, path);
      if (now.bytes === null && now.state !== null && isLinkRetarget(before, now.state, from, to)) expected.set(path, now.state);
    }
  };
  // Hat der Lauf eine verschobene Datei inhaltlich nicht geändert, stellt der Zug allein sie her. Ihr Vorabstand wird dann nicht zurückgeschrieben: er kann Verweise in der Form
  // tragen, die ein früherer Zug desselben Laufs hinterlassen hat, und überschriebe damit den Nachzug beim Zurückschieben.
  const moveAlone = new Set(todo.filter((s) => {
    const e = manifest.entries.find((x) => x.path === s.path);
    const text = e?.saved == null ? undefined : saved.get(e.saved);
    return s.decision === "restore" && s.actions.some((a) => a.op === "move") && e?.afterHash != null && text !== undefined && matchesStoredHash(e.afterHash, text);
  }).map((s) => s.path));
  const broken = new Set<string>();
  const ran = new Map<string, number>();
  let halted = false;
  for (const op of ["move", "write", "delete"] as const) {
    for (const step of todo) {
      if (halted) break;
      if (broken.has(step.path)) continue;
      for (const a of step.actions) {
        if (a.op !== op) continue;
        if (op === "write" && moveAlone.has(step.path)) { ran.set(step.path, (ran.get(step.path) ?? 0) + 1); continue; }
        try {
          // Vor dem ersten Schritt eines Eintrags: liegt an einem seiner Orte eine Binärdatei, geschieht gar nichts davon (kein halber Schritt). Einzige Ausnahme: das Löschen
          // einer vom Lauf angelegten Binärdatei, deren Bytes der Plan als unverändert gesehen hat; `still` prüft die Bytes unmittelbar davor noch einmal.
          const ownBinary = step.decision === "restore" && sameBytes.has(step.path) && step.actions.every((x) => x.op === "delete" && x.path === step.path);
          const bareMove = o.bareBinaryMoves === true && step.actions.every((x) => x.op === "move");
          if (!ran.has(step.path) && !ownBinary && !bareMove) for (const p of new Set(step.actions.flatMap((x) => (x.op === "move" ? [x.from, x.to] : [x.path])))) await requireText(adapter, p);
          if (a.op === "move") {
            // `renameFile` liest jede Notiz mit Verweis auf die Datei als UTF-8 und schreibt sie beim Nachziehen neu; eine Nicht-UTF-8-Notiz verlöre dabei ihre Bytes (gemessen an 1.15.1).
            // Gesichert ist sie nicht (nur Text ist es), also wird gar nicht erst verschoben: der Eintrag steht in `failed`, mit den Pfaden.
            const bad = await nonUtf8Linkers(app, a.from);
            if (bad.length > 0) throw new Error(linkerRefusal(a.from, bad));
            await still(a.from);
            await still(a.to);
            const linking = await linkingAsExpected(a.from, a.to);
            if (bareMove && expectedBytes.has(a.from)) await moveKeepingBytes(app, io, dir, a.from, a.to);
            else await io.rename(a.from, a.to);
            await followLinks(linking, a.from, a.to);
            expected.set(a.to, expected.get(a.from) ?? null);
            expected.set(a.from, null);
            expectedBytes.delete(a.to);
            expectedBytes.delete(a.from);
          } else if (a.op === "write") {
            const text = saved.get(a.saved);
            if (text === undefined) throw new Error(`pre-image ${a.saved} is missing or not text`);
            await still(a.path);
            await io.write(a.path, withBom.has(a.saved) ? `${BOM}${text}` : text);
            expected.set(a.path, text);
            expectedBytes.delete(a.path);
          } else {
            await still(a.path);
            await io.remove(a.path);
            expected.set(a.path, null);
            expectedBytes.delete(a.path);
          }
          ran.set(step.path, (ran.get(step.path) ?? 0) + 1);
        } catch (error) {
          broken.add(step.path);
          result.failed.push({ path: step.path, message: errorMessage(error) });
          halted = o.stopOnError === true;
          break;
        }
      }
    }
  }
  for (const s of todo) {
    if (!broken.has(s.path)) (ran.get(s.path) === s.actions.length ? result.restored : result.skipped).push(s.path);
  }
  return result;
}

/* ── Lesen für die Oberfläche (Welle 42, K-A) ──────────────────────────────────────────────────────────────────────────────────────── */

/** Hat der Lauf `path` angefasst (als Ziel oder als Herkunft eines Verschiebens)? Verglichen in NFC: iOS liefert Namen in NFC, ein Manifest von macOS kann NFD tragen. */
export function runTouches(run: RunInfo, path: string): boolean {
  const want = path.normalize("NFC");
  return run.manifest.entries.some((e) => e.path.normalize("NFC") === want || e.movedFrom?.normalize("NFC") === want);
}

/** Der Vorabstand des Eintrags `path` (`entry.path`) im Lauf `id`; `null`, wenn der Lauf die Datei angelegt hat. Liest nur gelistete Läufe. Wirft bei unbekanntem Lauf oder Pfad und wenn der Vorabstand fehlt. */
export async function readRunPreImage(app: App, o: RunSnapshotOptions & { id: string; path: string }): Promise<string | null> {
  const { runs } = await listRuns(app, o);
  const run = runs.find((r) => r.id === o.id);
  if (!run) throw new Error(`no readable run ${JSON.stringify(o.id)}`);
  const entry = run.manifest.entries.find((e) => e.path === o.path);
  if (!entry) throw new Error(`not in run ${run.id}: ${JSON.stringify(o.path)}`);
  if (entry.saved === null) return null;
  return app.vault.adapter.read(`${pluginDir(app, o.pluginId)}/${run.id}/${entry.saved}`);
}
