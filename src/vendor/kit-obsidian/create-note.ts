// vendored from obsidian-kit@0.171.2, src/obsidian/create-note.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { normalizePath, TFile, type App } from "obsidian";
import { ensureDir } from "../kit/ensure-dir";
import { errorMessage } from "../kit/error-message";
import { applyPolicy, DEFAULT_FILENAME_POLICY, firstFreeNameAsync } from "../kit/filename-policy";
import { FILENAME_SANITIZER_PLUGIN_ID, isFilenameSanitizerApi } from "../kit/filename-sanitizer-source";
import { readPluginApi } from "./plugin-api";
import { newNoteText, type NoteOrigin } from "./foreign-note";
import { pathReserved, reservePath } from "./path-reservation";
import { safeFileName } from "./safe-file-name";

/** Eine neue Markdown-Notiz in einem Ordner anlegen, ohne etwas zu überschreiben (seit 0.111.0, Welle 37 Nachlauf, n-kit, B2; Bestellung von lingotuner für den Schreibweg
 *  „Neue Notiz“ im Auftrags-Fenster, `acceptPanel(…, "note")`). Bis dahin rief jedes Plugin `vault.create` selbst (gemessen: 18 Plugins) und nummerierte mit eigener Schleife
 *  (lingotuner `createTunedNote`: ` 2`, ` 3` …; paperless-storage `uniqueStubPath`: ` 2`; image-to-markdown `uniqueNotePath` und protocol-droid: `-2`). Hier aus Bestehendem
 *  zusammengesetzt:
 *  - **Ordner:** vault-relativ, über `normalizePath`; `""` und `"/"` heißen Wurzel. Ein fehlender Ordner wird samt Eltern angelegt (`ensureDir`, code-kit).
 *  - **Name:** ohne `.md`; durch `safeFileName` (Richtlinie des Plugins `filename-sanitizer`, sonst die Kit-Regeln), also nie leer und ohne Zeichen, die Links brechen.
 *  - **Kollision:** der erste freie Name der Form `Name.md`, `Name 2.md`, `Name 3.md` … (`firstFreeNameAsync`, Stil `space`, wie lingotuner und paperless-storage; Obsidians eigene
 *    Duplikatform `Name 1.md` zählt ab 1 und ist eine andere). Belegt heißt: der Vault kennt den Pfad oder der Adapter meldet ihn (auch eine Datei, die der Vault nicht listet,
 *    und auf einem Dateisystem ohne Groß-/Kleinschreibung eine andere Schreibweise), wie bei `createAttachmentFile`.
 *  - **Ablehnen statt nummerieren (`ifExists: "reject"`, seit Welle 38, K3; Name und Werte wie `ifExists` in `export-output`):** für einen Namen, den der Nutzer oder eine geprüfte Aktion
 *    gewählt hat (koda-agent `saveArbeitAs`, vault-crews `note.create`, epub-exporter Import). Ein belegter Name legt nichts an und meldet `code: "exists"` mit dem belegten Pfad. Vorgabe bleibt
 *    `"number"`, damit kein Träger still anders schreibt.
 *  - **Ordner mit `.` oder `..` als Abschnitt** wird abgelehnt (`code: "invalid-folder"`), ohne etwas anzulegen.
 *  - **Fehlercodes wie `createAttachmentFile`:** `"exists"` (belegt; auch wenn ein zweiter Schreiber denselben Pfad zwischen Prüfung und Anlegen anlegt, in beiden Modi), `"invalid-folder"`, `"error"`
 *    (alles andere, etwa ein Ordner, der sich nicht anlegen lässt).
 *  - **Gleichzeitige Aufrufe:** Obsidians `vault.create` wirft bei zwei gleichzeitigen Aufrufen mit demselben Pfad nicht; beide melden Erfolg, der zweite überschreibt den ersten (gemessen 1.15,
 *    Pilot `auswahl-notiz` K3, erster Lauf: beide ok, Inhalt des zweiten). Darum reserviert `createNote` den Pfad synchron zwischen Prüfung und Anlegen (ohne Groß-/Kleinschreibung) bis zum Ende des
 *    Anlegens (`path-reservation`): ein zweiter Aufruf sieht ihn als belegt (`"reject"`: `exists`; `"number"`: der nächste freie Name).
 *  - **Wirft nie.** Jeder Fehler kommt als `{ ok: false }` mit Code, Pfad und Meldung.
 *  Benannte Grenze: der Name geht auch mit `"reject"` durch `safeFileName`; wer einen ungültigen Namen ablehnen statt bereinigen will (koda-agent), prüft vorher selbst oder vergleicht `path`.
 *  Kein Öffnen: das entscheidet der Aufrufer (lingotuner öffnet in einem neuen Tab). */
export type CreateNoteResult =
  | { ok: true; file: TFile; path: string }
  | { ok: false; code: CreateNoteErrorCode; path: string; message: string };

/** Warum `createNote` nichts angelegt hat (Form wie `CreateAttachmentResult` in `panel-accept`, dazu `"invalid-folder"`). */
export type CreateNoteErrorCode = "exists" | "invalid-folder" | "error";

export interface CreateNoteOptions {
  /** Vault-relativer Ordner; `""` oder `"/"` = Wurzel. */
  folder: string;
  /** Name ohne `.md`. */
  name: string;
  content: string;
  /** Kennung des aufrufenden Plugins für `filename-sanitizer` (dessen Protokoll nennt sie). */
  caller: string;
  /** Belegter Name: `"number"` (Vorgabe) nimmt den ersten freien `Name 2.md` …, `"reject"` legt nichts an und meldet `code: "exists"`. */
  ifExists?: "number" | "reject";
  /** Woher `content` stammt (`foreign-note`): `"own"` lässt ihn, wie er ist, `"foreign"` macht `<%` und Abfragen zu Text, die Vorgabe nur `<%`. Wer sich den geschriebenen Text merkt, bildet ihn vorher mit `newNoteText`. */
  origin?: NoteOrigin;
}

export type PreviewNotePathResult =
  | { ok: true; path: string; /** `filename-sanitizer` würde den Namen noch ändern (oder antwortet nicht brauchbar); `path` folgt dann den Kit-Regeln. */ nameMayDiffer: boolean }
  | { ok: false; code: CreateNoteErrorCode; path: string; message: string };

/** Wohin {@link createNote} die Notiz jetzt legte, ohne etwas zu schreiben: kein Ordner, keine Datei und kein Eintrag im Protokoll von `filename-sanitizer`.
 *  Für den Probelauf (`dry-run`) und für Vorschauen. Dieselben Regeln für Ordner, Kollision und `ifExists`; der Unterschied ist der Name: das Plugin wird nur befragt (`checkName`),
 *  denn sein `sanitizeName` protokolliert eine Änderung. Hält es den Namen für ungültig, kennt nur es den Ersatz, den es wählte: `nameMayDiffer`. Eine Datei, wo ein Ordner
 *  stehen müsste, meldet `code: "error"`. Wirft nie. Herkunft: settings-assistant `cli.ts` (Export-Probelauf) und yijing-oracle `peekReadingPath`, zwei Kopien (Welle 45). */
export async function previewNotePath(app: App, o: Pick<CreateNoteOptions, "folder" | "name" | "ifExists">): Promise<PreviewNotePathResult> {
  let path = "";
  try {
    if (hasDotSegment(o.folder)) return { ok: false, code: "invalid-folder", path: o.folder, message: `invalid folder: ${o.folder}` };
    const folder = normalizePath(o.folder.trim());
    const atRoot = folder === "" || folder === "/";
    const parts = atRoot ? [] : folder.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const prefix = parts.slice(0, i).join("/");
      if (app.vault.getAbstractFileByPath(prefix) instanceof TFile) return { ok: false, code: "error", path: prefix, message: `"${prefix}" is a file` };
    }
    const wanted = `${o.name}.md`;
    const sanitizer = readPluginApi(app, FILENAME_SANITIZER_PLUGIN_ID, isFilenameSanitizerApi);
    let name = wanted;
    let nameMayDiffer = false;
    let accepted = false;
    if (sanitizer !== null) {
      try {
        const check = sanitizer.checkName(wanted);
        accepted = "valid" in check && check.valid;
      } catch { /* ein Fremdplugin darf die Vorschau nicht stören */ }
      nameMayDiffer = !accepted;
    }
    if (!accepted) name = applyPolicy(wanted, DEFAULT_FILENAME_POLICY, "file").name;
    path = atRoot ? name : `${folder}/${name}`;
    const taken = async (p: string): Promise<boolean> => pathReserved(app, p) !== null || app.vault.getAbstractFileByPath(p) !== null || (await app.vault.adapter.exists(p));
    if (o.ifExists === "reject") {
      if (await taken(path)) return { ok: false, code: "exists", path, message: `${path} already exists` };
    } else {
      path = await firstFreeNameAsync(path, "file", taken);
    }
    return { ok: true, path, nameMayDiffer };
  } catch (error) {
    return { ok: false, code: "error", path, message: errorMessage(error) };
  }
}

/** `.` oder `..` als Abschnitt, am Rohwert geprüft (auch `\\` als Trenner): `normalizePath` löst sie nicht auf. */
function hasDotSegment(folder: string): boolean {
  return folder.trim().split(/[\\/]/).some((part) => part === "." || part === "..");
}

/** Wie oft `"number"` einen neuen freien Namen sucht, wenn der gefundene inzwischen reserviert ist. */
const RESERVE_TRIES = 8;

export async function createNote(app: App, o: CreateNoteOptions): Promise<CreateNoteResult> {
  let path = "";
  let release: (() => void) | null = null;
  const onDisk = async (p: string): Promise<boolean> => app.vault.getAbstractFileByPath(p) !== null || (await app.vault.adapter.exists(p));
  const taken = async (p: string): Promise<boolean> => pathReserved(app, p) !== null || (await onDisk(p));
  try {
    const folder = normalizePath(o.folder.trim());
    const atRoot = folder === "" || folder === "/";
    // `normalizePath` löst `.` und `..` nicht auf, `ensureDir` nimmt sie als gewöhnlichen Abschnitt: ein Ordner aus einer Einstellung darf nicht aus dem Vault zeigen (Gegenlesung B2, Befund 6).
    // Geprüft am Rohwert (auch `\\` als Trenner): ob `normalizePath` ein `./` verschluckt, soll hier nichts entscheiden.
    if (hasDotSegment(o.folder)) return { ok: false, code: "invalid-folder", path: o.folder, message: `invalid folder: ${o.folder}` };
    const name = safeFileName(app, `${o.name}.md`, { caller: o.caller }).name;
    const want = atRoot ? name : `${folder}/${name}`;
    path = want;
    // Ablehnen vor dem Ordner: ein belegter Name legt auch keinen Ordner an (der belegte Pfad liegt ja schon darin).
    if (o.ifExists === "reject" && (await taken(want))) return { ok: false, code: "exists", path: want, message: `${want} already exists` };
    if (!atRoot) await ensureDir(app.vault.adapter, folder);
    // `reservePath` prüft und reserviert ohne `await` dazwischen: sonst könnte ein zweiter Aufruf denselben Pfad nehmen.
    // Nach dem Reservieren noch einmal auf der Platte nachsehen: zwischen Prüfung und Reservieren kann ein anderer Aufruf denselben Pfad fertig angelegt und freigegeben haben.
    for (let i = 0; ; i++) {
      if (o.ifExists !== "reject") path = await firstFreeNameAsync(want, "file", taken);
      release = reservePath(app, path);
      if (release !== null) {
        if (!(await onDisk(path))) break;
        release();
        release = null;
      }
      if (o.ifExists === "reject" || i + 1 >= RESERVE_TRIES) return { ok: false, code: "exists", path, message: `${path} already exists` };
    }
    const file = await app.vault.create(path, newNoteText(path, o.content, o.origin));
    return { ok: true, file, path };
  } catch (error) {
    // Wettlauf: ein zweiter Schreiber hat denselben Pfad zwischen Prüfung und Anlegen angelegt. Dann ist der Pfad jetzt belegt, und das ist `exists`, nicht `error`.
    let code: CreateNoteErrorCode = "error";
    try { if (path !== "" && (await onDisk(path))) code = "exists"; } catch { /* bleibt error */ }
    return { ok: false, code, path, message: errorMessage(error) };
  } finally {
    release?.();
  }
}
