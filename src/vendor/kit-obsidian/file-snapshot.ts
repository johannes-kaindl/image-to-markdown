// vendored from obsidian-kit@0.174.0, src/obsidian/file-snapshot.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: obsidian-transmute `src/obsidian/snapshot-io.ts` (`snapshotRoot`, `ensureDir`, `writeSnapshot`, `rotateSnapshots`) und `src/core/vault/snapshot.ts`
// (`snapshotDirName`), auf eine Einzeldatei zugeschnitten; REGISTRY „Rückholbarkeit für Schreibvorgänge“ führte transmute als Kit-Kandidaten, svg-studio ist
// der zweite Träger (K15, bedingt durch die Messung A4 vom 2026-11-04: Obsidians Dateiwiederherstellung erfasst nur Markdown, `.svg` und andere Dateien nicht).
// Was transmute darüber hinaus trägt (Manifest mit Regel und Hashes, Rückholentscheidung) bleibt dort: es gehört zu einem Lauf über viele Dateien, nicht zum
// Schnappschuss einer Datei.
//
// Ein Schnappschuss VOR dem Überschreiben einer Datei, die Obsidian selbst nicht sichert. Gedacht als `beforeWrite` für `acceptPanel`: scheitert der Schnappschuss,
// wird nichts geschrieben.
//
// **Der Stände-Baum gehört allein diesem Modul.** Ein leer gelesener Ordner wird mit `rmdir(dir, true)` entfernt (der Desktop nimmt nur das); die Sperre ordnet nur die eigenen
// Aufrufe, eine Datei, die ein fremder Schreiber (Sync, anderes Plugin, Mensch) zwischen Lesen und Entfernen hineinlegt, ginge mit.
//
// ── Baumform (seit 0.91.0, Welle 34) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `<configDir>/plugins/<pluginId>/snapshots/by-file/<Vault-Pfad>/<Stempel><Endung>`, z. B. `…/snapshots/by-file/Grafiken/logo.svg/2026-11-14T16-20-31-123Z.svg`.
// Der Vault-Pfad der Datei ist ein Ordner, jeder Stand eine Datei darin (Stempel UTC mit Millisekunden, `stampedName` aus code-kit `rotation`; die Endung der Datei
// bleibt, damit ein Stand im Dateimanager öffnet). Gelesen wird je Ordner nur, was einen Stempel am Anfang des Namens trägt; alles andere darin (etwa ein tieferer Pfad,
// weil ein Vault-Ordner später so heißt wie die Datei) ist unbekannt und bleibt. Bis 0.89.0 lag ein Ordner je Stand direkt unter `snapshots/` (`<Stempel>/<Vault-Pfad>`).
//
// ── Aufbewahrung JE DATEI (Zusage) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Die Stände einer Datei werden nur gegen die Stände DIESER Datei bewertet; ein Stand einer anderen Datei ändert das Ergebnis nie (Grenze: Name gelöscht und neu angelegt, siehe „Umbenennen“). Drei Stufen, in dieser Reihenfolge:
//   1. Staffelung Großvater-Vater-Sohn (PROF-OBS-15, `selectGfsRetention`, Vorgabe `DEFAULT_GFS_POLICY`: 6 heute · 7 Tage · 4 Wochen · 6 Monate, höchstens 23 Stände;
//      `policy` ersetzt sie): von dem, was die Staffelung hält,
//   2. fällt, was älter ist als `maxAgeDays` (Vorgabe 185, vom Zeitpunkt `now` aus, nicht von der letzten Änderung der Datei),
//   3. bleiben mehr als `maxPerFile` (Vorgabe 50), fallen die ältesten.
// Stufe 2 und 3 sind Obergrenzen ÜBER der Staffelung, kein zweites Verfahren: mit der Vorgabe greifen sie nie (die Staffelung hält höchstens 23 Stände, keinen älter als
// ~6 Monate; `tests/file-snapshot.test.ts` misst, dass 185 Tage das Monatsfenster nicht anschneiden). Sie gelten erst, wenn der Träger `policy` weiter fasst.
// Stände mit einem Stempel NACH `now` (die Uhr ging zurück) bleiben in allen Stufen: unbekannt heißt behalten.
//
// ── Gesamtdeckel ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `maxTotalBytes` (Vorgabe 50 MB) über alle Stände aller Dateien dieses Plugins, das Sicherheitsnetz für den Plattenplatz. Größe aus `adapter.stat(p).size`, der eben
// geschriebene Stand aus seiner Länge in UTF-8; liefert `stat` nichts, zählt der Stand 0 und das Ergebnis meldet `unmeasured`. Wer zuerst fällt, wenn die Summe
// übersteigt: 1. Stände VERWAISTER Dateien (im Vault gelöscht oder umbenannt: `adapter.exists(<Vault-Pfad>)` ist falsch; ein Fehler von `exists` heißt „lebt“), älteste
// zuerst; 2. Stände lebender Dateien, die nicht der neueste ihrer Datei sind, älteste zuerst über alle Dateien; 3. zuletzt der jeweils neueste einer lebenden Datei.
// Reicht auch das nicht, meldet das Ergebnis `overCap: true`. Stände mit einem Stempel in der Zukunft zählen beim
// Löschen nicht mit (sonst verdrängte ein einziger großer, etwa mit Datum 2099, alle übrigen); `overCap` zählt sie mit. **Der eben geschriebene Stand fällt in keiner Stufe und in keinem Rang**; `ok: true` meldet nie einen
// Pfad, der nach dem Aufruf nicht existiert.
//
// ── Übernahme des Altbestands (vor dem Schreiben, bei jedem Aufruf) ────────────────────────────────────────────────────────────────────────────────────────────────
// Alt ist ein Ordner DIREKT unter `snapshots/` mit vollem, lesbarem Stempelnamen. Jede Datei darin wird nach `by-file/<Vault-Pfad>/<Stempel><Endung>` überführt:
// kopieren, das Ziel zurücklesen und Byte für Byte vergleichen, erst dann die Quelle löschen. Liegt das Ziel schon da, entscheidet der Byte-Vergleich (gleich: nur die
// Quelle löschen; ungleich: `conflicts`, beide bleiben). Wiederholbar und unterbrechbar: ein Abbruch an jeder Stelle lässt höchstens eine Datei doppelt, der nächste
// Aufruf räumt sie weg. Nie übernommen und nicht gezählt: `by-run` (Läufe von `run-snapshot`) und jeder Ordner mit einem `manifest.json` darin (ein Lauf; so legen
// transmute und settings-assistant ihre Läufe an, Welle 39). Alles andere direkt unter `snapshots/` außer `by-file` (Ordner ohne lesbaren Stempel, Dateien) bleibt liegen und zählt als `unreadable`. Die
// Übernahme ist für sich sicher: scheitert sie, wird trotzdem geschrieben und das Ergebnis nennt es (`migrationError`); scheitert das Schreiben, wird nichts gelöscht.
// Danach greift die Staffelung je Datei sofort, ein übernommener Bestand kann dabei dünner werden.
//
// ── Auflisten, Lesen, Zurückholen (seit Welle 42, K-A) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// `listFileSnapshots(app, { pluginId, path })` listet die Stände einer Datei, neueste zuerst, aus `by-file/` und aus dem noch nicht übernommenen Altbestand (`snapshots/<Stempel>/<Vault-Pfad>`); es schreibt nichts.
// Die `id` eines Stands ist sein Pfad relativ zu `<configDir>/plugins/<pluginId>/` (wie `RunInfo.id` von `run-snapshot`). `readFileSnapshot` liest nur eine gelistete `id`: ein Pfad aus dem Baum heraus
// ist kein Stand. Gelesen wird Text; Bytes, die kein UTF-8 sind, werden nicht ausgegeben (`not-text`), damit ein Zurückholen nie eine Datei mit Ersatzzeichen überschreibt; ein BOM bleibt Teil des Texts.
// `restoreFileSnapshot` sichert zuerst den heutigen Stand über `snapshotFile` (der gewählte Stand ist dabei vor dem Ausdünnen geschützt, `protect`), dann schreibt es. Scheitert die Sicherung, wird nichts geschrieben.
// Der heutige Stand kommt aus dem Quell-Editor, wenn die Notiz offen ist (sonst `vault.read`), geschrieben wird über `swapNote` (ein Strg+Z im Editor, CRLF der Notiz bleibt).
// **BOM (Welle 46):** Trägt der Stand einen, steht er danach auf der Platte, auch bei offener Notiz: `swapNote` schreibt ihn nicht (der Editor speichert ohne), deshalb setzt ihn ein zweiter Schritt über `vault.process`,
// sobald der Editor gespeichert hat; gelingt das nicht, sagt das Ergebnis `bomMissing`. Die Sicherung davor trägt den BOM der heutigen Datei. Tippt der Nutzer danach in der Notiz, speichert Obsidian sie wieder ohne BOM.
// Ein Stand ohne BOM nimmt einer Notiz keinen weg. Hat sich die Datei
// zwischen Lesen und Schreiben geändert, meldet es `stale` und überschreibt nichts. Eine fehlende Datei wird angelegt, samt Ordnern.
// **Pfad:** Ohne `allowPath` wird nur sichtbarer Vault-Inhalt beschrieben (`isVaultContentPath`): ein Pfad, der aus dem Ordnernamen eines fremden oder untergeschobenen Stands kommt, darf nie in den
// Konfigurationsordner, in `.git` oder aus dem Vault hinaus schreiben. Wer Konfigurationsdateien sichert, gibt seine eigene Regel mit.
//
// ── Binärdateien (seit Welle 45) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Als eigener Weg neben dem Textweg, damit bestehende Träger unverändert bleiben (svg-studio, transmute und die übrigen sichern Text). `snapshotFile({ data })` legt die Bytes über `adapter.writeBinary` ab
// (Aufbewahrung, Altersgrenze und Gesamtdeckel unverändert; der Deckel zählt Bytes, `stat` liefert sie, der eben geschriebene Stand zählt `data.byteLength`). `restoreFileSnapshot({ binary: true })` holt
// den Stand über die Bytes zurück: sichert zuerst die heutigen Bytes (scheitert das, wird nichts geschrieben), schreibt mit `vault.modifyBinary` (Datei im Index), `vault.createBinary` (fehlt sie) oder
// `adapter.writeBinary` (außerhalb des Index), liest danach zurück und vergleicht Byte für Byte; hat sich die Datei zwischen Lesen und Schreiben geändert, meldet es `stale`. Der Weg schreibt nie über
// den Quell-Editor: gedacht ist er für Dateien, die kein Editor offen hält (Bank-CSV in Latin-1, Bilder). Ein Text-Lesen (`readFileSnapshot`) macht aus Latin-1 Ersatzzeichen; `readFileSnapshotBytes` liest
// die Bytes eines gelisteten Stands, `readCurrentBytes` die heutige Datei.
//
// ── Umbenennen (seit Welle 50, K-OBS) ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `moveSnapshots(app, { pluginId, from, to })` zieht die Stände einer umbenannten Datei unter den neuen Namen; der Träger hängt es an `vault.on("rename")` (je Datei; Obsidian meldet bei einem
// Ordner auch jede Datei darin). Je Stand `adapter.rename`: nie eine halbe oder doppelte Kopie. Liegt am Ziel schon ein Stand gleichen Namens mit anderem Inhalt, bekommt der umziehende den nächsten
// freien Stempel (eine Millisekunde weiter), beide bleiben. Unbekanntes im Ordner bleibt.
// **Zwei Schreibweisen, ein Ordner:** ob `from` und `to` auf der Platte derselbe Ordner sind, sagt nicht der Name (APFS: `Straße`/`Strasse`, `µ`/`μ`, Groß/klein), sondern eine Probedatei in `to`, die unter
// `from` gesucht wird; ist sie dort, geschieht nichts. Umzüge laufen in Aufrufreihenfolge; solange einer aussteht, gelten die Stände unter `from` im Gesamtdeckel als lebend. Aufbewahrung, Übernahme und
// Umzug laufen nacheinander (Sperre `<Baum>#retention`).
// **Der Name einer früheren Datei:** Lagen unter `to` schon Stände, gehören sie einer gelöschten Datei (sonst wäre der Name nicht frei). Sie bekommen die Marke `.<Kennung>.earlier` vor der Endung, bleiben in
// „Stände dieser Datei“ sichtbar und zurückholbar und werden als eigener Verlauf ausgedünnt; im Gesamtdeckel zählen sie als verwaist, solange die heutige Datei einen Verlauf ohne Marke hat. Ohne die Marke behielte die Staffelung je Fenster den älteren Stand, also den der
// gelöschten Datei, und verwürfe den Verlauf der lebenden (gemessen Welle 50). Ältere Kit-Fassungen lesen markierte Stände wie andere.
// **Grenze:** Ohne Aufruf (anderes Gerät, Plugin aus) bleiben die Stände unter dem alten Namen, gelten als verwaist, altern nach `maxAgeDays` aus und fallen im Deckel zuerst. Wird die Datei danach mit laufendem Plugin
// zurückbenannt, bekommt ihr eigener Verlauf die Marke: ob die Datei von damals gelöscht oder umbenannt wurde, steht nirgends. Die Anzeige sagt deshalb „vermutlich“, und im Gesamtdeckel gilt der jüngste markierte Verlauf
// als der heutige, bis die Datei wieder selbst gesichert hat. Umbenennungen, mit denen `replace-file-safely` eine Datei ersetzt (`.tmp`, `.prev`), sind kein Umzug: die Stände bleiben bei der Datei. Wird eine Datei gelöscht und unter
// demselben Namen NEU angelegt, meldet Obsidian kein Umbenennen: dann teilen sich beide weiter einen Verlauf (ein Löschereignis taugt nicht als Zeichen, Abgleichprogramme ersetzen Dateien durch Löschen und Anlegen).
//
// Weiter:
// - **`configDir`, nie `.obsidian`:** der Ordner ist konfigurierbar (`hardcoded-config-path`).
// - **Vor dem Rotieren schreiben:** erst die neue Kopie, dann das Löschen der überzähligen; ein Schreibfehler rotiert nichts, der letzte gute Schnappschuss bleibt.
//   Ein Fehler beim Löschen macht den neuen Schnappschuss nicht ungültig (er liegt da); der Aufrufer darf schreiben.
// - **Kalender:** Vorgabe `localCalendar` (der Tag des Nutzers); `calendar` ersetzt ihn (Tests: `utcCalendar`, sonst hängt das Ergebnis von der Zeitzone ab).
// - **Nie überschreiben:** zwei Schnappschüsse derselben Datei im selben Moment bekommen verschiedene Stempel (eine Millisekunde weiter).
// - **Unsichere Eingaben vorher abgelehnt:** eine Plugin-ID, die kein sicherer Ordnername ist (`isValidPluginId`), ein Pfad mit `..`, absolut oder mit `\`, und eine
//   Grenze, die negativ oder NaN ist (`Infinity` heißt ohne Grenze).

import { TFile, type App, type DataAdapter, type Plugin } from "obsidian";
import { isOnDisk, swapConfirmed } from "../kit/edit-confirmed";
import { NoteBusyError, sameNoteText, readNoteText } from "../kit/note-edit";
import { isValidPluginId } from "../kit/plugin-id";
import { vaultDirname } from "../kit/vault-path";
import { strictText } from "../kit/strict-text";
import { isVaultContentPath } from "../kit/vault-write-guard";
import { errorMessage } from "../kit/error-message";
import { type GfsCalendar, type GfsPolicy, selectGfsRetention, stampedName, timeFromStampedName } from "../kit/rotation";
import { ensureDir } from "../kit/ensure-dir";
import { isSafeRunPath } from "../kit/run-manifest";
import { bytesEqual } from "../kit/bytes-equal";
import { NoteNotSavedError } from "./edit-note";
import { isReplaceRename } from "./replace-file-safely";
import { isOtherFileByShortName } from "./short-name";
import { obsidianWritePorts } from "./write-ports";
import { acquirePaths } from "./path-reservation";

export interface SnapshotLimits {
  /** Höchstens so viele Stände je Datei (nach der Staffelung). Vorgabe 50; `Infinity` ohne Grenze. */
  maxPerFile?: number;
  /** Kein Stand älter als so viele Tage vor `now` (nach der Staffelung). Vorgabe 185; `Infinity` ohne Grenze. */
  maxAgeDays?: number;
  /** Höchstens so viele Bytes über alle Stände des Plugins. Vorgabe 50 MiB; `Infinity` ohne Grenze. */
  maxTotalBytes?: number;
}

export type SnapshotResult =
  | {
      ok: true;
      snapshotPath: string;
      /** Gelöschte Stände (Staffelung, Alter, Anzahl, Deckel), nur wenn mindestens einer. */
      dropped?: number;
      /** Stände, deren Größe `stat` nicht lieferte (zählten 0 im Deckel). */
      unmeasured?: number;
      /** Auch nach dem Löschen aller erlaubten Stände über `maxTotalBytes`. */
      overCap?: true;
      /** In den neuen Baum überführte Dateien aus dem Altbestand. */
      migrated?: number;
      /** Quellpfade des Altbestands, deren Ziel schon mit ANDEREM Inhalt da war: beide bleiben liegen. */
      conflicts?: string[];
      /** Einträge direkt unter `snapshots/`, die weder `by-file` noch ein lesbarer Stempelordner sind (bleiben unberührt), und unsichere Pfade im Altbestand. */
      unreadable?: number;
      /** Der erste Fehler der Übernahme; geschrieben wurde trotzdem. */
      migrationError?: string;
    }
  | { ok: false; message: string };

export const DEFAULT_MAX_PER_FILE = 50;
/** 185 statt der 183 Tage des Monatsfensters (6 Monate): das längste Monatsfenster ist 183 Tage und einen Tag lang, dazu eine Stunde Sommerzeit; 185 schneidet die Vorgabe nie an. */
export const DEFAULT_MAX_AGE_DAYS = 185;
export const DEFAULT_MAX_TOTAL_BYTES = 50 * 1024 * 1024;

const DAY_MS = 86_400_000;
const FULL_STAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;
const LEAF_STAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(\..*)?$/;
/** Ein Stand einer (vermutlich) FRÜHEREN Datei dieses Namens: `<Stempel>.<Kennung>.earlier<Endung>`. Zwei Punkte vor der Endung hat kein eigener Stand (`extOf` nimmt nur den letzten), keine Dateiendung sieht also so aus. */
const EARLIER_RE = /^[^.]+\.([0-9a-z]+)\.earlier(?:\.[^.]*)?$/;
const STAT_BATCH = 32;
/** Unterordner von `snapshots/` für die Läufe von `run-snapshot` (seit Welle 39); die Übernahme fasst ihn nicht an. */
export const RUN_TREE = "by-run";

/** Liegt ein `manifest.json` im Ordner, ist er ein Lauf, kein Einzelstand. Ein Fehler von `exists` heißt „Lauf“: unbekannt heißt liegen lassen. */
async function isRunDir(adapter: DataAdapter, dir: string): Promise<boolean> {
  try { return await adapter.exists(`${dir}/manifest.json`); } catch { return true; }
}

function isValidLimit(n: unknown): boolean {
  return typeof n === "number" && !Number.isNaN(n) && n >= 0;
}

/** Die Endung des letzten Pfadteils mit Punkt (`logo.svg` → `.svg`); ein Name ohne Endung oder nur mit führendem Punkt (`.gitignore`) hat keine. */
function extOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
}

/** Legt `path` samt aller fehlenden Elternordner an. Seit Welle 37 (kw37c, Teil B) die code-kit-Fassung (`pure/ensure-dir`, aus dieser Datei gehoben), hier weiter ausgeliefert, weil `device-files` sie unter diesem Namen holt; `DataAdapter` erfüllt `DirStore`. */
export { ensureDir };

/** Alle Dateien unter `dir` (rekursiv), als volle Pfade. */
async function listFilesDeep(adapter: DataAdapter, dir: string): Promise<string[]> {
  const listing = await adapter.list(dir);
  const out = [...listing.files];
  for (const f of listing.folders) out.push(...(await listFilesDeep(adapter, f)));
  return out;
}

/** Zwei Puffer tragen dieselben Bytes (code-kit `bytesEqual` über Sichten, keine Kopie). */
function sameBuffers(a: ArrayBuffer, b: ArrayBuffer): boolean {
  return bytesEqual(new Uint8Array(a), new Uint8Array(b));
}

/** Kopiert `source` nach `target` (dort liegt noch nichts) und liest zurück. Wirft, wenn Schreiben oder Vergleich scheitern, und räumt dann das halbe Ziel weg; `source` bleibt in jedem Fall. */
async function copyVerified(adapter: DataAdapter, source: string, target: string): Promise<void> {
  try {
    await adapter.writeBinary(target, await adapter.readBinary(source));
    if (!sameBuffers(await adapter.readBinary(source), await adapter.readBinary(target))) throw new Error(`copy of ${source} did not read back identically`);
  } catch (error) {
    await adapter.remove(target).catch(() => undefined);
    throw error;
  }
}

interface MigrationReport { migrated: number; conflicts: string[]; unreadable: number; error?: string }

/** Überführt den Altbestand (`snapshots/<Stempel>/<Vault-Pfad>`) in den neuen Baum. Wirft nie. */
async function migrateLegacy(adapter: DataAdapter, root: string, tree: string): Promise<MigrationReport> {
  const report: MigrationReport = { migrated: 0, conflicts: [], unreadable: 0 };
  let top: { files: string[]; folders: string[] };
  try {
    // Der allererste Aufruf eines Plugins: `snapshots/` gibt es noch nicht, und `adapter.list` wirft auf einem fehlenden Ordner (gelesen an Obsidian 1.15.1: `FileSystemAdapter.list` ruft `readdir` ohne Fang). Kein Ordner heißt kein Altbestand, nicht „Übernahme gescheitert“.
    if (!(await adapter.exists(root))) return report;
    top = await adapter.list(root);
  } catch (error) { report.error = errorMessage(error); return report; }
  const legacy: string[] = [];
  for (const f of top.folders) {
    const name = f.slice(root.length + 1);
    if (name === "by-file" || name === RUN_TREE) continue;
    // Ein Lauf-Ordner (Manifest darin) ist kein Einzelstand: transmute und settings-assistant legen ihre Läufe direkt unter snapshots/ an; eine Übernahme zerlegte den Lauf.
    if (await isRunDir(adapter, f)) continue;
    if (FULL_STAMP_RE.test(name) && timeFromStampedName(name) !== null) legacy.push(name);
    else report.unreadable++;
  }
  report.unreadable += top.files.length;
  legacy.sort();
  for (const stamp of legacy) {
    const oldDir = `${root}/${stamp}`;
    try {
      for (const source of await listFilesDeep(adapter, oldDir)) {
        const rel = source.slice(oldDir.length + 1);
        if (!isSafeRunPath(rel)) { report.unreadable++; continue; }
        try {
          const target = `${tree}/${rel}/${stamp}${extOf(rel)}`;
          if (await adapter.exists(target)) {
            if (sameBuffers(await adapter.readBinary(source), await adapter.readBinary(target))) await adapter.remove(source);
            else report.conflicts.push(source);
            continue;
          }
          await ensureDir(adapter, target.slice(0, target.lastIndexOf("/")));
          await copyVerified(adapter, source, target);
          await adapter.remove(source);
          report.migrated++;
        } catch (error) {
          report.error ??= `${source}: ${errorMessage(error)}`;
        }
      }
      if ((await listFilesDeep(adapter, oldDir)).length === 0) await adapter.rmdir(oldDir, true);
    } catch (error) {
      report.error ??= `${oldDir}: ${errorMessage(error)}`;
    }
  }
  return report;
}

/** Die Normalform, in der Pfade verglichen werden. `adapter.list` liefert Namen und Präfix auf dem iPhone immer in NFC, auch bei einem NFD-Ordner (gemessen 2026-11-15); ein Pfad, den der Aufrufer in NFD übergibt, wäre mit `===` nie gleich.
 *  Geschrieben und gelöscht wird weiter unter dem Pfad, wie er vorliegt (keine Umbenennung bestehender Stände); NFC ist nur der Schlüssel zum Vergleichen und Gruppieren. */
const nfc = (p: string): string => p.normalize("NFC");
/** Zum Wiedererkennen (nie zum Schreiben): ohne Normalform und Groß-/Kleinschreibung. Irrt nur in Richtung Behalten. */
const fold = (p: string): string => nfc(p).toLowerCase();

/** Ordner unter `by-file/` (gefaltet), deren Umzug aussteht, mit Zähler: die Vault-Datei heißt schon anders, verwaist sind sie nicht. */
const pendingMoves = new Map<string, number>();
const moveQueues = new WeakMap<App, Promise<unknown>>();
/** Je App: Zielordner (gefaltet) → Quelle des letzten Umzugs dorthin und die Datei. Derselbe Umzug ein zweites Mal gemeldet (zwei Zuhörer am selben Ereignis, ein Nachholen) findet am Ziel die eigenen Stände, nicht die einer früheren Datei. Dieselben Namen mit einer neuen Datei sind ein neuer Umzug: ein `TFile` bleibt beim Umbenennen dasselbe Objekt. */
const lastMoveInto = new WeakMap<App, Map<string, { source: string; file: TFile | null }>>();

/** `dir` ist der Ordner, wie die Platte ihn führt (so, wie `list` ihn nannte): für `exists` und `remove`. `group` ist derselbe Ordner in NFC: der Schlüssel der Datei; `earlier` sagt, dass der Verlauf einer früheren Datei dieses Namens gehört. */
interface Stand { name: string; path: string; time: number; group: string; dir: string; earlier: boolean; size: number }

/** Alle Stände unter `tree`, nach Verlauf gruppiert (Schlüssel: der Ordnerpfad, dessen Rest hinter `tree/` der Vault-Pfad ist, bei einer früheren Datei dieses Namens samt ihrer Kennung). */
async function readGroups(adapter: DataAdapter, tree: string): Promise<Map<string, Stand[]>> {
  const groups = new Map<string, Stand[]>();
  for (const path of await listFilesDeep(adapter, tree)) {
    const slash = path.lastIndexOf("/");
    const name = path.slice(slash + 1);
    if (!LEAF_STAMP_RE.test(name)) continue;
    const time = timeFromStampedName(name);
    if (time === null) continue;
    const dir = path.slice(0, slash);
    const mark = EARLIER_RE.exec(name)?.[1];
    const group = mark === undefined ? nfc(dir) : `${nfc(dir)}\0${mark}`;   // NFC und NFD desselben Ordners sind dieselbe Datei
    const list = groups.get(group) ?? [];
    list.push({ name, path, time, group, dir, earlier: mark !== undefined, size: 0 });
    groups.set(group, list);
  }
  return groups;
}

interface SnapshotBase extends SnapshotLimits {
  pluginId: string;
  path: string;
  policy?: GfsPolicy;
  calendar?: GfsCalendar;
  now?: Date;
  /** `id`s von Ständen (aus `listFileSnapshots`), die dieser Aufruf nicht löschen darf, etwa der, den ein Zurückholen gleich schreibt. */
  protect?: readonly string[];
  /** `false`: nur sichern, nichts überführen und nichts ausdünnen (die Sicherung vor einem Zurückholen darf nichts löschen). */
  thin?: boolean;
}

/** Was gesichert wird: der Text (`content`, `adapter.write`) oder die Bytes (`data`, `adapter.writeBinary`), nie beides. */
export type SnapshotWrite = SnapshotBase & ({ content: string; data?: undefined } | { data: ArrayBuffer; content?: undefined });

/** Nacheinander je Stände-Baum: ein Stand wird nie in einen Ordner geschrieben, den ein anderer Aufruf eben als leer entfernt (`rmdir` am Desktop nimmt nur `recursive: true`, nähme ihn also mit). */
async function holdingTree<T>(app: App, tree: string, work: () => Promise<T>): Promise<T> {
  const release = await acquirePaths(app, [tree]);
  try { return await work(); } finally { release(); }
}

/** Schlüssel der Sperre um alles, was Stände ordnerübergreifend bewegt oder löscht. Reihenfolge immer: erst diese, dann die Baum-Sperre. */
const retentionKey = (tree: string): string => `${tree}#retention`;

/** Entfernt die leer gewordenen unter `dirs` samt leer gewordener Eltern, nie `tree` selbst. */
async function dropEmptyDirs(app: App, tree: string, dirs: Iterable<string>): Promise<void> {
  const adapter = app.vault.adapter;
  await holdingTree(app, tree, async () => {
    for (let dir of dirs) {
      while (dir.length > tree.length) {
        try {
          const l = await adapter.list(dir);   // führt auch versteckte Dateien (gemessen an 1.15.1)
          if (l.files.length > 0 || l.folders.length > 0) break;
          // `recursive: false` wirft am Desktop EISDIR, auch auf einem leeren Ordner (gemessen an 1.15.1). Die Leer-Prüfung darüber ist die Sicherung.
          await adapter.rmdir(dir, true);
        } catch { break; }
        dir = dir.slice(0, dir.lastIndexOf("/"));
      }
    }
  });
}

/** Sichert `content` (den Stand VOR dem Überschreiben) von `path` und bewahrt die Stände je Datei auf (Staffelung, `maxAgeDays`, `maxPerFile`) mit Gesamtdeckel `maxTotalBytes`; überführt vorher den Altbestand. Wirft nie. */
export async function snapshotFile(
  app: App,
  o: SnapshotWrite,
): Promise<SnapshotResult> {
  if (!isValidPluginId(o.pluginId)) return { ok: false, message: `not a safe plugin id: ${JSON.stringify(o.pluginId)}` };
  if (!isSafeRunPath(o.path)) return { ok: false, message: `not a safe vault path: ${JSON.stringify(o.path)}` };
  const maxPerFile = o.maxPerFile ?? DEFAULT_MAX_PER_FILE;
  const maxAgeDays = o.maxAgeDays ?? DEFAULT_MAX_AGE_DAYS;
  const maxTotalBytes = o.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  for (const [name, value] of [["maxPerFile", maxPerFile], ["maxAgeDays", maxAgeDays], ["maxTotalBytes", maxTotalBytes]] as const) {
    if (!isValidLimit(value)) return { ok: false, message: `not a valid limit ${name}: ${String(value)}` };
  }
  const adapter = app.vault.adapter;
  const root = `${app.vault.configDir}/plugins/${o.pluginId}/snapshots`;
  const tree = `${root}/by-file`;

  // Geschützte Stände als volle Pfade in NFC; ein Stand aus dem Altbestand wandert in diesem Aufruf noch nach `by-file/`, deshalb beide Orte.
  const protectedPaths = new Set<string>();
  for (const id of o.protect ?? []) {
    protectedPaths.add(nfc(`${app.vault.configDir}/plugins/${o.pluginId}/${id}`));
    const [head, stampName, ...rest] = id.split("/");
    if (head === "snapshots" && stampName !== undefined && FULL_STAMP_RE.test(stampName) && rest.length > 0) {
      const rel = rest.join("/");
      protectedPaths.add(nfc(`${tree}/${rel}/${stampName}${extOf(rel)}`));
    }
  }

  // 1. Altbestand überführen: für sich sicher, scheitert er, wird trotzdem geschrieben.
  const migration: MigrationReport = o.thin === false ? { migrated: 0, conflicts: [], unreadable: 0 } : await holdingTree(app, retentionKey(tree), () => migrateLegacy(adapter, root, tree));

  // 2. Schreiben; scheitert es, wird nichts gelöscht.
  let snapshotPath = "";
  let ownName = "";
  let ownTime = 0;
  const ext = extOf(o.path);
  const fileDir = `${tree}/${o.path}`;
  const ownGroup = nfc(fileDir);   // der Schlüssel der eigenen Datei in `readGroups`
  try {
    let time = (o.now ?? new Date()).getTime();
    ownName = stampedName(time, { suffix: ext });
    snapshotPath = `${fileDir}/${ownName}`;
    // Derselbe Moment, dieselbe Datei: eine Millisekunde weiter, nie überschreiben.
    for (let tries = 0; tries < 1000 && (await adapter.exists(snapshotPath)); tries++) {
      time += 1;
      ownName = stampedName(time, { suffix: ext });
      snapshotPath = `${fileDir}/${ownName}`;
    }
    await holdingTree(app, tree, async () => {
      await ensureDir(adapter, fileDir);
      if (o.data !== undefined) await adapter.writeBinary(snapshotPath, o.data);
      else await adapter.write(snapshotPath, o.content);
    });
    ownTime = time;
  } catch (error) {
    return { ok: false, message: `could not write the snapshot${snapshotPath ? ` ${snapshotPath}` : ""}: ${errorMessage(error)}` };
  }

  const isOwnStand = (path: string): boolean => fold(path) === fold(snapshotPath);
  /** Der eben geschriebene Stand und die geschützten: fallen in keiner Stufe. */
  const isHeld = (path: string): boolean => isOwnStand(path) || protectedPaths.has(nfc(path));

  if (o.thin === false) return { ok: true, snapshotPath };

  // 3. Aufbewahrung je Datei und Gesamtdeckel. Ein Fehler hier macht den Schnappschuss nicht ungültig (er liegt da); überzählige räumt der nächste Aufruf.
  let dropped = 0;
  let unmeasured = 0;
  let overCap = false;
  const releaseRetention = await acquirePaths(app, [retentionKey(tree)]);
  try {
    const groups = await readGroups(adapter, tree);
    const doomed = new Set<string>();   // Pfade, die fallen
    const kept = new Map<string, Stand[]>();   // je Gruppe, was nach den drei Stufen bleibt (ohne die Zukunft)
    const future = new Map<string, Stand[]>();
    for (const [group, stands] of groups) {
      const isOwn = fold(group) === fold(ownGroup);
      const sel = selectGfsRetention(stands.map((s) => ({ name: s.name, time: s.time })), ownTime, {
        policy: o.policy, calendar: o.calendar, protect: [...(isOwn ? [ownName] : []), ...stands.filter((s) => protectedPaths.has(nfc(s.path))).map((s) => s.name)],
      });
      const dropByStaffel = new Set(sel.drop);
      const byName = new Map(stands.map((s) => [s.name, s]));
      for (const name of dropByStaffel) { const s = byName.get(name); if (s) doomed.add(s.path); }
      const survivors: Stand[] = [];
      const later: Stand[] = [];
      for (const k of sel.keep) {
        const s = byName.get(k.name);
        if (!s) continue;
        if (k.bucket === "future") later.push(s); else survivors.push(s);
      }
      // Stufe 2: Alter, vom Zeitpunkt now aus. Der eben geschriebene Stand hat das Alter 0 und fällt hier nie (maxAgeDays ist nicht negativ).
      const ageMs = maxAgeDays * DAY_MS;
      const young: Stand[] = [];
      for (const s of survivors) {
        if (ownTime - s.time > ageMs && !isHeld(s.path)) doomed.add(s.path); else young.push(s);
      }
      // Stufe 3: Anzahl, die ältesten zuerst. Der eben geschriebene Stand zählt mit, fällt aber nie (er bleibt in `rest`, damit der Deckel ihn mitzählt).
      young.sort((a, b) => a.time - b.time || (a.name < b.name ? -1 : 1));
      let over = young.length - maxPerFile;
      const rest: Stand[] = [];
      for (const s of young) {
        if (over > 0 && !isHeld(s.path)) { doomed.add(s.path); over--; } else rest.push(s);
      }
      kept.set(group, rest);
      future.set(group, later);
    }

    // Gesamtdeckel über das, was nach den drei Stufen bleibt.
    if (Number.isFinite(maxTotalBytes)) {
      const all: Stand[] = [];
      const ahead: Stand[] = [...future.values()].flat();
      for (const rest of kept.values()) all.push(...rest);
      const ownBytes = o.data !== undefined ? o.data.byteLength : new TextEncoder().encode(o.content).length;
      const toMeasure = [...all, ...ahead].filter((s) => !isOwnStand(s.path));
      for (let i = 0; i < toMeasure.length; i += STAT_BATCH) {
        await Promise.all(toMeasure.slice(i, i + STAT_BATCH).map(async (s) => {
          try {
            const st = await adapter.stat(s.path);
            if (st && typeof st.size === "number") s.size = st.size; else unmeasured++;
          } catch { unmeasured++; }
        }));
      }
      for (const s of all) if (isOwnStand(s.path)) s.size = ownBytes;
      let total = all.reduce((sum, s) => sum + s.size, 0);
      if (total > maxTotalBytes) {
        // Rang 1: verwaiste Dateien; Rang 2: nicht der neueste einer lebenden Datei; Rang 3: der neueste einer lebenden Datei. Der eigene Stand nie, die Zukunft nicht.
        const orphan = new Map<string, boolean>();
        const standsIn = (group: string): Stand[] => [...(kept.get(group) ?? []), ...(future.get(group) ?? [])];
        // Der eine Verlauf je Datei, der als ihrer zählt: der ohne Marke, sonst der jüngste mit Marke. Außer ihm hat die Datei dann keinen, und die Marke kann falsch sitzen (umbenannt, ohne dass das Plugin es sah, und zurückbenannt).
        const current = new Map<string, { group: string; newest: number }>();
        for (const group of kept.keys()) {
          const stands = standsIn(group);
          if (stands[0] === undefined) continue;
          const newest = stands[0].earlier ? Math.max(...stands.map((s) => s.time)) : Infinity;
          const file = nfc(stands[0].dir);
          if (newest > (current.get(file)?.newest ?? -Infinity)) current.set(file, { group, newest });
        }
        for (const group of kept.keys()) {
          if (fold(group) === fold(ownGroup)) { orphan.set(group, false); continue; }
          const first = standsIn(group)[0];
          if (first?.earlier === true && current.get(nfc(first.dir))?.group !== group) { orphan.set(group, true); continue; }
          let exists = true;
          // Unter dem Namen fragen, wie die Platte den Ordner führt (`dir`), nicht unter dem NFC-Schlüssel: eine Platte, die die Normalformen unterscheidet, kennt die Datei nur unter ihrer eigenen.
          const dir = first?.dir ?? group;
          try { // Erst die Platte, dann die Marke: das `rename`-Ereignis kommt, während `exists` noch in der Schlange des Adapters wartet.
            exists = (await adapter.exists(dir.slice(tree.length + 1))) || pendingMoves.has(fold(dir)); } catch { exists = true; }
          orphan.set(group, !exists);
        }
        const ranked: { s: Stand; rank: number }[] = [];
        for (const [group, rest] of kept) {
          const newest = rest.reduce((m, s) => Math.max(m, s.time), -Infinity);
          for (const s of rest) {
            if (isHeld(s.path)) continue;
            const rank = orphan.get(group) ? 1 : s.time < newest ? 2 : 3;
            ranked.push({ s, rank });
          }
        }
        ranked.sort((a, b) => a.rank - b.rank || a.s.time - b.s.time || (a.s.path < b.s.path ? -1 : 1));
        for (const { s } of ranked) {
          if (total <= maxTotalBytes) break;
          doomed.add(s.path);
          total -= s.size;
        }
      }
      if (total + ahead.reduce((sum, s) => sum + s.size, 0) > maxTotalBytes) overCap = true;
    }

    // Löschen: zuerst die Dateien, dann leere Ordner.
    const emptied = new Set<string>();
    for (const path of doomed) {
      try { await adapter.remove(path); dropped++; emptied.add(path.slice(0, path.lastIndexOf("/"))); } catch { /* der nächste Aufruf räumt */ }
    }
    await dropEmptyDirs(app, tree, emptied);
  } catch {
    // Der Schnappschuss liegt da; überzählige Ordner räumt der nächste Lauf.
  } finally {
    releaseRetention();
  }

  const result: SnapshotResult = { ok: true, snapshotPath };
  if (dropped > 0) result.dropped = dropped;
  if (unmeasured > 0) result.unmeasured = unmeasured;
  if (overCap) result.overCap = true;
  if (migration.migrated > 0) result.migrated = migration.migrated;
  if (migration.conflicts.length > 0) result.conflicts = migration.conflicts;
  if (migration.unreadable > 0) result.unreadable = migration.unreadable;
  if (migration.error !== undefined) result.migrationError = migration.error;
  return result;
}

/* ── Umbenennen ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export type MoveSnapshotsResult =
  /** `moved`: Stände, die jetzt unter `to` liegen und unter `from` nicht mehr. */
  | { ok: true; moved: number }
  /** Mindestens ein Stand liegt noch unter `from` (oder im Altbestand) und ist nicht verloren, ein zweiter Aufruf holt ihn; oder ein Stand der früheren Datei am Ziel trägt ihre Marke nicht. */
  | { ok: false; moved: number; message: string };

const STAMP_LENGTH = "2026-01-01T00-00-00-000Z".length;

/** Liegt unter einem der `paths` etwas, im Altbestand oder unter `by-file/`? In dieser Reihenfolge: eine gleichzeitige Übernahme schreibt erst das Ziel und löscht dann die Quelle. */
async function hasStands(adapter: DataAdapter, root: string, paths: readonly string[]): Promise<boolean> {
  if (!(await adapter.exists(root))) return false;
  for (const folder of (await adapter.list(root)).folders) {
    if (!FULL_STAMP_RE.test(folder.slice(folder.lastIndexOf("/") + 1))) continue;
    for (const path of paths) if (await adapter.exists(`${folder}/${path}`)) return true;
  }
  for (const path of paths) if (await adapter.exists(`${root}/by-file/${path}`)) return true;
  return false;
}

/** Die Namen der Stände in `dir`, ohne Unbekanntes; ein fehlender Ordner hat keine. */
async function standNames(adapter: DataAdapter, dir: string): Promise<string[]> {
  if (!(await adapter.exists(dir))) return [];
  return (await adapter.list(dir)).files.map((f) => f.slice(f.lastIndexOf("/") + 1)).filter((name) => standTime(name) !== null);
}

/** Gibt den Ständen, die vor dem Umzug schon in `target` lagen, die Marke einer früheren Datei. Ohne Marke bleibt, was jünger ist als der Umzug (die Datei hat unter dem neuen Namen schon gesichert) und was `source` genauso trägt (ein halber Umzug, ein Abgleich). Meldet den ersten Fehler. */
async function markEarlier(app: App, tree: string, source: string, target: string, before: number): Promise<string | undefined> {
  const adapter = app.vault.adapter;
  const settled = await standNames(adapter, target);
  const arriving = await standNames(adapter, source);
  const taken = new Set([...settled, ...arriving].map((name) => EARLIER_RE.exec(name)?.[1]));
  let mark = before;
  while (taken.has(mark.toString(36))) mark++;
  let failure: string | undefined;
  for (const name of settled) {
    if (EARLIER_RE.test(name) || (standTime(name) ?? 0) >= before) continue;
    const path = `${target}/${name}`;
    try {
      await holdingTree(app, tree, async () => {
        if (arriving.includes(name) && sameBuffers(await adapter.readBinary(`${source}/${name}`), await adapter.readBinary(path))) return;
        await adapter.rename(path, `${target}/${name.slice(0, STAMP_LENGTH)}.${mark.toString(36)}.earlier${name.slice(STAMP_LENGTH)}`);
      });
    } catch (error) {
      failure ??= `${path}: ${errorMessage(error)}`;
    }
  }
  return failure;
}

/** Sind `a` und `b` auf der Platte derselbe Ordner? Legt `b` an, schreibt dort eine Probedatei und sucht sie unter `a`. */
async function sameDir(adapter: DataAdapter, a: string, b: string): Promise<boolean> {
  await ensureDir(adapter, b);
  const prefix = "okit-alias-probe-";
  // Reste eines abgebrochenen Laufs; der Name ist je Aufruf neu, damit ein Rest unter `a` nie als „derselbe Ordner“ zählt.
  for (const left of (await adapter.list(b)).files) if (left.slice(left.lastIndexOf("/") + 1).startsWith(prefix)) await adapter.remove(left);
  const probe = `${prefix}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await adapter.write(`${b}/${probe}`, "");
  try {
    return await adapter.exists(`${a}/${probe}`);
  } finally {
    await adapter.remove(`${b}/${probe}`);
  }
}

const followed = new WeakMap<object, Set<string>>();

/** Hängt die Stände unter `pluginId` (Vorgabe: die Kennung des Plugins) an das Umbenennen: in `onload` rufen. Ein zweiter Aufruf je Plugin und Kennung tut nichts.
 *  `addSnapshotBrowserCommand` ruft es selbst; wer Stände ohne diesen Befehl sichert, ruft es direkt. Ordner meldet Obsidian zusätzlich je Datei. */
export function followSnapshotRenames(plugin: Plugin, pluginId: string = plugin.manifest.id): void {
  const ids = followed.get(plugin) ?? new Set<string>();
  followed.set(plugin, ids);
  if (ids.has(pluginId)) return;
  ids.add(pluginId);
  plugin.registerEvent(plugin.app.vault.on("rename", (file, oldPath) => {
    if (!(file instanceof TFile)) return;
    void moveSnapshots(plugin.app, { pluginId, from: oldPath, to: file.path })
      .then((r) => { if (!r.ok) console.warn(`[${pluginId}] snapshots did not move: ${r.message ?? ""}`); });
  }));
}

/** Zieht die Stände der umbenannten Datei `from` nach `to` (siehe „Umbenennen“ im Modulkopf). Wirft nie. */
export function moveSnapshots(app: App, o: { pluginId: string; from: string; to: string }): Promise<MoveSnapshotsResult> {
  const refused = (message: string): Promise<MoveSnapshotsResult> => Promise.resolve({ ok: false, moved: 0, message });
  if (!isValidPluginId(o.pluginId)) return refused(`not a safe plugin id: ${JSON.stringify(o.pluginId)}`);
  for (const path of [o.from, o.to]) if (!isSafeRunPath(path)) return refused(`not a safe vault path: ${JSON.stringify(path)}`);
  if (o.from === o.to || isReplaceRename(o.from, o.to)) return Promise.resolve({ ok: true, moved: 0 });
  const root = `${app.vault.configDir}/plugins/${o.pluginId}/snapshots`;
  // Beides ohne `await` beim Aufruf: die Reihenfolge der Umzüge und die Marke für den Gesamtdeckel.
  const key = fold(`${root}/by-file/${o.from}`);
  pendingMoves.set(key, (pendingMoves.get(key) ?? 0) + 1);
  const calledAt = Date.now();
  const target = fold(`${root}/by-file/${o.to}`);
  const arrivals = lastMoveInto.get(app) ?? new Map<string, { source: string; file: TFile | null }>();
  lastMoveInto.set(app, arrivals);
  const last = arrivals.get(target);
  const file = app.vault.getFileByPath(o.to);
  const repeated = last?.source === key && last.file === file;
  arrivals.delete(key);
  arrivals.set(target, { source: key, file });
  const work = async (): Promise<MoveSnapshotsResult> => {
    try {
      return await moveStands(app, root, o.from, o.to, repeated ? null : calledAt);
    } finally {
      const left = (pendingMoves.get(key) ?? 1) - 1;
      if (left > 0) pendingMoves.set(key, left); else pendingMoves.delete(key);
    }
  };
  const next = (moveQueues.get(app) ?? Promise.resolve()).then(work, work);
  moveQueues.set(app, next.catch(() => undefined));
  return next;
}

/** `calledAt`: Zeitpunkt des Umbenennens; `null`: derselbe Umzug noch einmal, am Ziel liegt schon der eigene Verlauf. */
async function moveStands(app: App, root: string, from: string, to: string, calledAt: number | null): Promise<MoveSnapshotsResult> {
  const adapter = app.vault.adapter;
  const tree = `${root}/by-file`;
  let moved = 0;
  let failure: string | undefined;
  try {
    if (!(await hasStands(adapter, root, [from, to]))) return { ok: true, moved: 0 };
    await holdingTree(app, retentionKey(tree), async () => {
      failure = (await migrateLegacy(adapter, root, tree)).error;
      const source = `${tree}/${from}`;
      const target = `${tree}/${to}`;
      // Fehlt die Quelle, ist das Ziel ein anderer Ordner: eine zweite Schreibweise desselben gäbe es auch.
      const leaving = await adapter.exists(source);
      if (leaving && (await holdingTree(app, tree, () => sameDir(adapter, source, target)))) return;
      const unmarked = calledAt === null ? undefined : await markEarlier(app, tree, source, target, calledAt);
      failure ??= unmarked;
      if (!leaving) return;
      for (const file of (await adapter.list(source)).files) {
        const name = file.slice(file.lastIndexOf("/") + 1);
        const time = standTime(name);
        if (time === null) continue;
        try {
          await holdingTree(app, tree, async () => {
            await ensureDir(adapter, target);
            let destination = `${target}/${name}`;
            for (let next = 1; await adapter.exists(destination); next++) {
              // Derselbe Stand liegt schon dort (zwei verschiedene Ordner, oben geprüft): nur die Quelle geht.
              if (sameBuffers(await adapter.readBinary(file), await adapter.readBinary(destination))) { await adapter.remove(file); return; }
              if (next > 1000) throw new Error(`no free name for ${file} in ${target}`);
              destination = `${target}/${stampedName(time + next, { suffix: name.slice(STAMP_LENGTH) })}`;
            }
            await adapter.rename(file, destination);
          });
          moved++;
        } catch (error) {
          failure ??= `${file}: ${errorMessage(error)}`;
        }
      }
      await dropEmptyDirs(app, tree, [source, target]);
    });
  } catch (error) {
    failure ??= errorMessage(error);
  }
  return failure === undefined ? { ok: true, moved } : { ok: false, moved, message: failure };
}

/* ── Auflisten, Lesen, Zurückholen ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Ein gesicherter Stand einer Datei. */
export interface FileStand {
  /** Pfad des Stands relativ zu `<configDir>/plugins/<pluginId>/`; der Schlüssel für `readFileSnapshot` und `restoreFileSnapshot`. */
  id: string;
  /** Vault-Pfad der Datei, deren Stand das ist. */
  path: string;
  /** Zeitpunkt der Sicherung aus dem Namen. */
  time: number;
  /** Bytes auf der Platte, wenn `stat` sie nennt. */
  size?: number;
  /** Der Stand gehört einer früheren, gelöschten Datei dieses Namens (siehe „Der Name einer früheren Datei“ im Kopf). */
  earlier?: true;
}

const pluginBase = (app: App, pluginId: string): string => `${app.vault.configDir}/plugins/${pluginId}`;

/** Der Zeitpunkt eines Stands aus seinem Dateinamen (`<Stempel><Endung>`), `null` für jede andere Datei. */
export function standTime(name: string): number | null { return LEAF_STAMP_RE.test(name) ? timeFromStampedName(name) : null; }

/** Trägt der Dateiname eines Stands die Marke einer früheren Datei dieses Namens? */
export function isEarlierStand(name: string): boolean { return EARLIER_RE.test(name); }

function checkTarget(o: { pluginId: string; path: string }): void {
  if (!isValidPluginId(o.pluginId)) throw new Error(`not a safe plugin id: ${JSON.stringify(o.pluginId)}`);
  if (!isSafeRunPath(o.path)) throw new Error(`not a safe vault path: ${JSON.stringify(o.path)}`);
}

/** Die Stände von `path`, neueste zuerst, aus `by-file/` und dem Altbestand. Liest nur. `unreadable` zählt Dateien im Stände-Ordner ohne Stempel. Wirft bei unsicheren Eingaben und wenn die Platte nicht lesbar ist. */
export async function listFileSnapshots(app: App, o: { pluginId: string; path: string }): Promise<{ stands: FileStand[]; unreadable: number }> {
  checkTarget(o);
  const adapter = app.vault.adapter;
  const root = `${pluginBase(app, o.pluginId)}/snapshots`;
  const found: { id: string; time: number; earlier: boolean }[] = [];
  let unreadable = 0;
  const dir = `${root}/by-file/${o.path}`;
  if (await adapter.exists(dir)) {
    for (const file of (await adapter.list(dir)).files) {
      const name = file.slice(file.lastIndexOf("/") + 1);
      const time = standTime(name);
      if (time === null) unreadable++;
      else found.push({ id: `snapshots/by-file/${o.path}/${name}`, time, earlier: isEarlierStand(name) });
    }
  }
  if (await adapter.exists(root)) {
    for (const folder of (await adapter.list(root)).folders) {
      const name = folder.slice(folder.lastIndexOf("/") + 1);
      const time = FULL_STAMP_RE.test(name) ? timeFromStampedName(name) : null;
      if (time === null || (await isRunDir(adapter, `${root}/${name}`))) continue;
      const st = await adapter.stat(`${root}/${name}/${o.path}`).catch(() => null);
      if (st?.type === "file") found.push({ id: `snapshots/${name}/${o.path}`, time, earlier: false });
    }
  }
  const stands: FileStand[] = [];
  for (const f of found.sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : -1))) {
    const st = await adapter.stat(`${pluginBase(app, o.pluginId)}/${f.id}`).catch(() => null);
    const stand: FileStand = { id: f.id, path: o.path, time: f.time };
    if (typeof st?.size === "number") stand.size = st.size;
    if (f.earlier) stand.earlier = true;
    stands.push(stand);
  }
  return { stands, unreadable };
}

export { strictText };

export type CurrentTextResult = { ok: true; text: string | null; inIndex: boolean } | { ok: false; reason: "not-text" | "read-failed" | "busy"; message: string };

/** Der heutige Text von `path`: aus dem Quell-Editor, wenn die Notiz offen ist, sonst von der Platte; `text: null`, wenn es die Datei nicht gibt. Binärdateien werden nie als Text gelesen. Wirft nie. */
export async function readCurrentText(app: App, path: string): Promise<CurrentTextResult> {
  try {
    const adapter = app.vault.adapter;
    const inIndex = app.vault.getFileByPath(path) !== null;
    if (!inIndex && !(await adapter.exists(path))) return { ok: true, text: null, inIndex };
    const disk = strictText(await adapter.readBinary(path));
    if (disk === null) return { ok: false, reason: "not-text", message: `${path} is not UTF-8 text` };
    return { ok: true, text: inIndex ? await readNoteText(obsidianWritePorts(app), path) : disk, inIndex };
  } catch (error) {
    if (error instanceof NoteBusyError) return { ok: false, reason: "busy", message: error.message };
    return { ok: false, reason: "read-failed", message: errorMessage(error) };
  }
}

export type ReadSnapshotResult = { ok: true; text: string } | { ok: false; reason: "no-stand" | "not-text" | "read-failed"; message: string };

/** Der Text eines gelisteten Stands. Wirft nie. */
export async function readFileSnapshot(app: App, o: { pluginId: string; path: string; id: string }): Promise<ReadSnapshotResult> {
  try {
    const { stands } = await listFileSnapshots(app, o);
    if (!stands.some((s) => s.id === o.id)) return { ok: false, reason: "no-stand", message: `no snapshot ${JSON.stringify(o.id)} of ${o.path}` };
    const text = strictText(await app.vault.adapter.readBinary(`${pluginBase(app, o.pluginId)}/${o.id}`));
    return text === null ? { ok: false, reason: "not-text", message: `${o.id} is not UTF-8 text` } : { ok: true, text };
  } catch (error) {
    return { ok: false, reason: "read-failed", message: errorMessage(error) };
  }
}

export interface RestoreFileOptions extends Omit<SnapshotBase, "protect"> {
  /** `id` aus `listFileSnapshots`. */
  id: string;
  /**
   * Der heutige Inhalt, so wie der Aufrufer ihn dem Nutzer gezeigt hat (Vergleich im Stände-Dialog). Weicht die Datei beim Zurückholen davon ab, meldet es `stale` und schreibt nichts: sonst
   * überschriebe ein Klick Änderungen, die der Nutzer nie gesehen hat. `null`: gezeigt wurde „die Datei fehlt“. Ohne Angabe gilt, was beim Zurückholen auf der Platte steht (Textweg: Text, Binärweg: `expectedBytes`).
   */
  expected?: string | null;
  /** Wie `expected` für den Binärweg (`binary`): die Bytes, die gezeigt wurden; `null`: die Datei fehlte. */
  expectedBytes?: ArrayBuffer | null;
  /** Der Stand ist eine Binärdatei: zurückgeholt wird über die Bytes (siehe „Binärdateien“ im Modulkopf), nie über den Quell-Editor. Ohne die Angabe gilt der Textweg unverändert. */
  binary?: boolean;
  /** Darf in `path` geschrieben werden? Vorgabe: nur sichtbarer Vault-Inhalt (`isVaultContentPath`). */
  allowPath?: (path: string) => boolean;
  /** Wie lange nach einem Schreiben über den Editor auf die Platte gewartet wird (`swapNote`). */
  persistWaitMs?: number;
}

export type RestoreFileResult =
  /** `changed: false`: die Datei trug den Stand schon, nichts geschrieben. */
  | { ok: true; changed: boolean; /** Die Datei gab es nicht, sie wurde angelegt. */ created?: true; /** Der vorher gesicherte Stand (voller Pfad). */ safety?: string; /** Der Text ist zurück, der BOM des Stands aber nicht (der Editor speicherte nicht rechtzeitig oder das Schreiben warf). */ bomMissing?: true }
  | { ok: false; reason: "refused-path" | "no-stand" | "not-text" | "read-failed" | "busy" | "snapshot-failed" | "stale" | "write-failed"; message: string };

export type ReadBytesResult = { ok: true; data: ArrayBuffer } | { ok: false; reason: "no-stand" | "read-failed"; message: string };

/** Die Bytes eines gelisteten Stands. Wirft nie. */
export async function readFileSnapshotBytes(app: App, o: { pluginId: string; path: string; id: string }): Promise<ReadBytesResult> {
  try {
    const { stands } = await listFileSnapshots(app, o);
    if (!stands.some((s) => s.id === o.id)) return { ok: false, reason: "no-stand", message: `no snapshot ${JSON.stringify(o.id)} of ${o.path}` };
    return { ok: true, data: await app.vault.adapter.readBinary(`${pluginBase(app, o.pluginId)}/${o.id}`) };
  } catch (error) {
    return { ok: false, reason: "read-failed", message: errorMessage(error) };
  }
}

/** Die heutigen Bytes von `path`; `data: null`, wenn es die Datei nicht gibt. Wirft nie. */
export async function readCurrentBytes(app: App, path: string): Promise<{ ok: true; data: ArrayBuffer | null } | { ok: false; message: string }> {
  try {
    const adapter = app.vault.adapter;
    return { ok: true, data: (await adapter.exists(path)) ? await adapter.readBinary(path) : null };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/** Der Binärweg von `restoreFileSnapshot`: Bytes statt Text, kein Quell-Editor, zurückgelesen und verglichen. */
async function restoreBytes(app: App, o: RestoreFileOptions): Promise<RestoreFileResult> {
  const stand = await readFileSnapshotBytes(app, o);
  if (!stand.ok) return stand;
  const now = await readCurrentBytes(app, o.path);
  if (!now.ok) return { ok: false, reason: "read-failed", message: now.message };
  const current = now.data;
  if (o.expectedBytes !== undefined && (o.expectedBytes === null ? current !== null : current === null || !sameBuffers(current, o.expectedBytes))) {
    return { ok: false, reason: "stale", message: `${o.path} changed since it was shown` };
  }
  if (current !== null && sameBuffers(current, stand.data)) return { ok: true, changed: false };
  const adapter = app.vault.adapter;
  let safety: string | undefined;
  if (current !== null) {
    const { id: _id, allowPath: _allow, persistWaitMs: _wait, binary: _binary, expected: _expected, expectedBytes: _expectedBytes, ...limits } = o;
    const saved = await snapshotFile(app, { ...limits, data: current, protect: [o.id], thin: false });
    if (!saved.ok) return { ok: false, reason: "snapshot-failed", message: saved.message };
    safety = saved.snapshotPath;
  }
  try {
    const again = await readCurrentBytes(app, o.path);
    if (!again.ok) return { ok: false, reason: "read-failed", message: again.message };
    if ((again.data === null) !== (current === null) || (again.data !== null && current !== null && !sameBuffers(again.data, current))) return { ok: false, reason: "stale", message: `${o.path} changed in the meantime` };
    const file = app.vault.getFileByPath(o.path);
    if (current === null) {
      const parent = vaultDirname(o.path);
      if (parent !== "") await ensureDir(adapter, parent);
      if (isVaultContentPath(o.path, app.vault.configDir)) await app.vault.createBinary(o.path, stand.data);
      else await adapter.writeBinary(o.path, stand.data);
    } else if (file) await app.vault.modifyBinary(file, stand.data);
    else await adapter.writeBinary(o.path, stand.data);
    const back = await readCurrentBytes(app, o.path);
    if (!back.ok || back.data === null || !sameBuffers(back.data, stand.data)) return { ok: false, reason: "write-failed", message: `${o.path}: the bytes differ after writing them back${safety === undefined ? "" : `; the previous bytes are saved at ${safety}`}` };
    return current === null ? { ok: true, changed: true, created: true } : { ok: true, changed: true, safety };
  } catch (error) {
    return { ok: false, reason: "write-failed", message: errorMessage(error) };
  }
}

const BOM = "\uFEFF";

async function hasBom(adapter: DataAdapter, path: string): Promise<boolean> {
  try { return strictText(await adapter.readBinary(path))?.startsWith(BOM) === true; } catch { return false; }
}

/** Stellt den BOM vor eine Notiz im Index, die schon den Text `text` trägt (wie `restoreRun`, das ihn mit dem Vorabstand schreibt). `true`: er steht auf der Platte. */
async function putBom(app: App, path: string, text: string): Promise<boolean> {
  const file = app.vault.getFileByPath(path);
  if (!file) return false;
  try {
    // `process` kann den Text mit oder ohne BOM liefern; geschrieben wird genau einer, und nur über genau dem zurückgeholten Text.
    await app.vault.process(file, (now) => (now.startsWith(BOM) || !sameNoteText(now, text) ? now : `${BOM}${now}`));
  } catch {
    return false;
  }
  return hasBom(app.vault.adapter, path);
}

/** Holt den Stand `id` nach `path` zurück: sichert vorher den heutigen Stand, schreibt dann. Wirft nie. */
export async function restoreFileSnapshot(app: App, o: RestoreFileOptions): Promise<RestoreFileResult> {
  const allow = o.allowPath ?? ((p: string) => isVaultContentPath(p, app.vault.configDir));
  if (!isSafeRunPath(o.path) || !allow(o.path)) return { ok: false, reason: "refused-path", message: `will not write to ${JSON.stringify(o.path)}` };
  if (await isOtherFileByShortName(app, o.path).catch(() => true)) return { ok: false, reason: "refused-path", message: `will not write to ${JSON.stringify(o.path)}: it is the short name of another file` };
  if (o.binary === true) return restoreBytes(app, o);
  const stand = await readFileSnapshot(app, o);
  if (!stand.ok) return stand;
  const adapter = app.vault.adapter;
  const ports = obsidianWritePorts(app);
  const now = await readCurrentText(app, o.path);
  if (!now.ok) return now;
  const { text: current, inIndex } = now;
  if (o.expected !== undefined && (o.expected === null ? current !== null : current === null || !(inIndex ? sameNoteText(current, o.expected) : current === o.expected))) {
    return { ok: false, reason: "stale", message: `${o.path} changed since it was shown` };
  }
  // `vault.read` und der Editor liefern eine Notiz ohne BOM; ob sie einen trägt, steht nur in den Bytes.
  const bomNow = inIndex && current !== null && (await hasBom(adapter, o.path));
  const wantBom = inIndex && stand.text.startsWith(BOM);
  if (current !== null && !inIndex && current === stand.text) return { ok: true, changed: false };
  if (current !== null && inIndex && sameNoteText(current, stand.text) && (!wantBom || bomNow)) {
    // Trägt nur der offene Editor den Stand (das Sichern des letzten Versuchs ist gescheitert), wird jetzt gesichert.
    return (await isOnDisk(ports, o.path, current, o.persistWaitMs === undefined ? {} : { persistWaitMs: o.persistWaitMs }))
      ? { ok: true, changed: false } : { ok: false, reason: "write-failed", message: new NoteNotSavedError(o.path).message };
  }

  let safety: string | undefined;
  if (current !== null) {
    const { id: _id, allowPath: _allow, persistWaitMs: _wait, binary: _binary, expected: _expected, expectedBytes: _expectedBytes, ...limits } = o;
    const content = bomNow && !current.startsWith(BOM) ? `${BOM}${current}` : current;
    const saved = await snapshotFile(app, { ...limits, content, protect: [o.id], thin: false });
    if (!saved.ok) return { ok: false, reason: "snapshot-failed", message: saved.message };
    safety = saved.snapshotPath;
  }

  const stale = { ok: false, reason: "stale", message: `${o.path} changed in the meantime` } as const;
  try {
    if (current === null) {
      if (await adapter.exists(o.path)) return stale;
      const parent = vaultDirname(o.path);
      if (parent !== "") await ensureDir(adapter, parent);
      // Außerhalb des Index (nur mit eigenem `allowPath` erreichbar) schreibt der Adapter; die Vault-API legt dort nichts an.
      if (isVaultContentPath(o.path, app.vault.configDir)) await app.vault.create(o.path, stand.text);
      else await adapter.write(o.path, stand.text);
      return { ok: true, changed: true, created: true };
    }
    if (inIndex) {
      const r = await swapConfirmed(ports, o.path, current, stand.text, o.persistWaitMs === undefined ? {} : { persistWaitMs: o.persistWaitMs });
      if (r.kind === "stale") return stale;
      if (r.kind === "error") return { ok: false, reason: r.reason === "busy" ? "busy" : "write-failed", message: errorMessage(r.error) };
      if (!r.persisted) return { ok: false, reason: "write-failed", message: new NoteNotSavedError(o.path).message };
      if (!wantBom || (await hasBom(adapter, o.path))) return r.kind === "same" ? { ok: true, changed: false } : { ok: true, changed: true, safety };
      // Der Editor speichert ohne BOM, rund 2 s nach dem Schreiben (gemessen an 1.15.1): erst danach setzen, sonst überschreibt er ihn wieder.
      const bom = await putBom(app, o.path, stand.text);
      return bom ? { ok: true, changed: true, safety } : { ok: true, changed: true, safety, bomMissing: true };
    }
    if (strictText(await adapter.readBinary(o.path)) !== current) return stale;
    await adapter.write(o.path, stand.text);
    return { ok: true, changed: true, safety };
  } catch (error) {
    return { ok: false, reason: "write-failed", message: errorMessage(error) };
  }
}
