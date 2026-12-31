// vendored from obsidian-kit@0.174.0, src/obsidian/prompt-history.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Auftrags-Verlauf der Auftrags-Fenster (Welle 50): jeder gelungene Lauf wird als `.json` im Vault abgelegt (Auftrag, Ziel, Modell, Ergebnis), ein Knopf „Verlauf“ neben „Neu“ öffnet den Dialog „Vergangene
 *  Aufträge“: Auftrag wieder ins Feld, Ergebnis als Ausgangslage einer neuen Runde, als Notiz speichern, löschen, optional „In Bibliothek übernehmen“.
 *
 *  **Kein zweiter Speicher:** Ablage, Aufbewahrung, Ordnerprüfung, Reihenfolge der Schreibvorgänge und Löschen sind die von code-kit `chat-archive-store`, der Dialog der von `chat-archive-dialog`. Eigen ist
 *  nur der Wert `plugin` im Kopf der Datei (`<pluginId>/prompt-history`): Aufbewahrung und Löschen treffen deshalb nie einen Chat oder eine fremde Datei, auch im selben Ordner.
 *
 *  Verdrahtung: `const history = createPromptHistory({...})`; `history.step` als `deps.history` an `buildPromptPanel`; `run: history.wrapRun(run)` an `createPromptPanelHost`. Aufgezeichnet wird am Lauf, nicht am
 *  Fenster: auch ein Lauf bei geschlossenem Fenster und jedes Ziel einer Warteschlange landet im Verlauf. Läufe mit eigener Anfrage (`ctx.run` eines Hinweises) und lokale Regelrunden werden nicht aufgezeichnet.
 *  **Vorgabe sind 50 Einträge, Aufbewahrung 0 heißt aus:** nichts wird geschrieben, kein Knopf, und nichts wird gelöscht. CSS: `CHAT_ARCHIVE_CSS` und `PROMPT_HISTORY_CSS` in die `styles.css` kopieren.
 *
 *  **Schwärzung (nur bekannte Schlüsselformate):** Auftrag, Ziel, Ergebnis und Zusatzdaten laufen vor dem Schreiben durch `redactText` (Schlüssel, Token, Bearer, PEM; ein Schlüssel ohne bekanntes Muster wird nicht erkannt). Auch Titel und
 *  Dateiname entstehen aus dem geschwärzten Text. Ein geschwärzter Eintrag trägt `redacted`; sein Ergebnis wird nicht zur Ausgangslage und nicht in die Bibliothek übernommen (sonst würde ein Platzhalter geschrieben).
 *  **Umbenennen:** `pathKeys` nennt die Felder aus `roundData`, die einen Vault-Pfad halten; der Träger ruft `history.moveSources(oldPath, file.path)` in seinem `vault.on("rename")` (Datei oder Ordner). Umgeschrieben wird
 *  nur dieses Feld eigener, lesbarer Einträge; `updated`, unbekannte Felder und alles andere bleiben. Bei Aufbewahrung 0 wird auch hier nichts geschrieben.
 *  Grenzen: Löschen ist endgültig; zwei Geräte oder zwei Plugins im selben Ordner sind über die Serialisierung nicht gedeckt. */
import { Notice, normalizePath, setIcon, type App, type SettingDefinitionRender } from "obsidian";
import { parseChatRecord, type ChatRecord } from "../kit/chat-archive";
import { checkChatArchiveFolder, createChatArchive, type ChatArchive } from "../kit/chat-archive-store";
import type { ChatArchiveStringsOverride } from "../kit/chat-archive-strings";
import type { JsonValue } from "../kit/chat-history";
import type { HostRunCall, HostRunResult } from "../kit/panel-host";
import { sameTarget, type PanelSession, type Target } from "../kit/panel-session";
import { redactFields, redactText, SECRET_REDACT_RULES } from "../kit/redact";
import { baseName, pathAfterRename } from "../kit/rel-path";
import { pushRound } from "../kit/rounds";
import { runExclusive } from "../kit/run-exclusive";
import { errorMessage } from "../kit/error-message";
import { quietBlock } from "../kit/quiet-code";
import { quietMarks } from "../kit/quiet-marks";
import { roundModel, stampRoundModel } from "../kit/round-model";
import { openChatArchive, type ChatArchiveAction, type OpenChatArchiveOptions } from "./chat-archive-dialog";
import { chatArchiveSettingDefinitions, type ChatArchiveSettingsOptions } from "./chat-archive-settings";
import type { PromptHistoryEnv, PromptHistoryStep } from "./prompt-history-types";

export type { PromptHistoryEnv, PromptHistoryStep, PromptHistoryView } from "./prompt-history-types";

export const PROMPT_HISTORY_PAYLOAD = "okit-prompt-history/1";

/** Ein Eintrag, wie ihn der Träger zurückbekommt. */
export interface PromptHistoryEntry {
  instruction: string;
  /** Der Text der Runde (`roundText`). */
  text: string;
  /** Was `roundData` beim Ablegen lieferte (etwa eine Regel), sonst `null`. */
  data: JsonValue | null;
  model: string | null;
  /** Beschriftung des Ziels beim Lauf; `null` beim neuen Ziel. */
  target: string | null;
  /** Vor dem Ablegen wurde etwas geschwärzt. */
  redacted: boolean;
}

export interface PromptHistoryStrings {
  button: string;
  useResult: string;
  addToLibrary: string;
  /** Meldung, wenn im Lauf oder beim Schreiben nichts übernommen werden kann. */
  busy: string;
  /** Meldung bei geschwärztem Eintrag: das Ergebnis lässt sich nicht weiterverwenden. */
  redacted: string;
  noResult: string;
  /** Meldung, wenn sich das Ziel vor dem Übernehmen nicht lesen lässt oder sich inzwischen geändert hat. */
  targetGone: string;
  /** Hinweis, wenn der Auftrag eines geschwärzten Eintrags ins Feld kommt. */
  redactedPick: string;
  useResultFailed(reason: string): string;
  libraryFailed(reason: string): string;
  /** Meldung, wenn ein Eintrag einer Umbenennung nicht folgen konnte. */
  moveFailed: string;
  /** Die Texte des Dialogs und der Einstellungszeilen (dieselben Felder wie beim Chat-Verlauf). */
  archive: ChatArchiveStringsOverride;
}

export const PROMPT_HISTORY_STRINGS_EN: PromptHistoryStrings = {
  button: "History",
  useResult: "Use result as starting point",
  addToLibrary: "Add to library",
  busy: "Wait until the current run has finished.",
  redacted: "A known key format was removed from this entry, so its result can’t be reused.",
  redactedPick: "A known key format was replaced in this entry. Check the request before sending it.",
  useResultFailed: (reason) => `Could not use the result: ${reason}`,
  noResult: "This entry has no result that can be used here.",
  targetGone: "The target can’t be read or has changed. Choose it again, then use the result.",
  libraryFailed: (reason) => `Could not add to the library: ${reason}`,
  moveFailed: "The history could not follow the renamed file.",
  archive: {
    untitled: "Untitled request",
    saveFailed: "This request could not be saved to the history.",
    invalidFolder: (folder) => `The folder for the history is not valid: “${folder}”.`,
    listFailed: "The history could not be read.",
    removeFailed: "The entry could not be deleted.",
    exportFailed: "The entry could not be saved as a note.",
    exportQuestion: "Request",
    exportAnswer: "Result",
    settingsHeading: "History",
    folderName: "History folder",
    folderDesc: (d) => `Requests and results are saved as .json files in this folder of your vault. Empty means “${d}”. Changing the folder does not move entries that are already saved. Whether your sync service picks them up depends on its settings. Known key formats (API keys, tokens, PEM) are replaced before saving; other secrets are stored as typed.`,
    keepName: "Entries to keep",
    keepDesc: "How many entries are kept, from 0 to 500. 0 turns the history off; entries that are already saved stay where they are. Saving an entry deletes the oldest ones beyond this number, so lowering it deletes the surplus at the next save.",
    placeholder: "Search the history…",
    empty: "No entries yet",
    noMatch: "No entry matches your search",
    instructionOpen: "Use request",
    deleteMessage: "Delete this entry? This can’t be undone.",
    openFailed: "This entry could not be opened.",
  },
};

export const PROMPT_HISTORY_STRINGS_DE: PromptHistoryStrings = {
  button: "Verlauf",
  useResult: "Ergebnis als Ausgangslage",
  addToLibrary: "In Bibliothek übernehmen",
  busy: "Warte, bis der laufende Vorgang fertig ist.",
  redacted: "Aus diesem Eintrag wurde ein bekanntes Schlüsselformat entfernt, sein Ergebnis lässt sich deshalb nicht wiederverwenden.",
  redactedPick: "In diesem Eintrag wurde ein bekanntes Schlüsselformat ersetzt. Prüfe den Auftrag vor dem Senden.",
  useResultFailed: (reason) => `Ergebnis nicht verwendbar: ${reason}`,
  noResult: "Dieser Eintrag hat kein Ergebnis, das hier verwendbar ist.",
  targetGone: "Das Ziel ist nicht lesbar oder hat gewechselt. Wähle es neu und übernimm dann das Ergebnis.",
  libraryFailed: (reason) => `Nicht in die Bibliothek übernommen: ${reason}`,
  moveFailed: "Der Verlauf konnte der umbenannten Datei nicht folgen.",
  archive: {
    untitled: "Unbenannter Auftrag",
    saveFailed: "Der Auftrag ließ sich nicht im Verlauf ablegen.",
    invalidFolder: (folder) => `Der Ordner für den Verlauf ist ungültig: „${folder}“.`,
    listFailed: "Der Verlauf ließ sich nicht lesen.",
    removeFailed: "Der Eintrag ließ sich nicht löschen.",
    exportFailed: "Der Eintrag ließ sich nicht als Notiz speichern.",
    exportQuestion: "Auftrag",
    exportAnswer: "Ergebnis",
    settingsHeading: "Verlauf",
    folderName: "Ordner für den Verlauf",
    folderDesc: (d) => `Aufträge und Ergebnisse liegen als .json-Dateien in diesem Ordner deines Vaults. Leer heißt „${d}“. Ein anderer Ordner verschiebt schon gespeicherte Einträge nicht. Ob dein Sync-Dienst sie mitnimmt, hängt von dessen Einstellungen ab. Bekannte Schlüsselformate (API-Schlüssel, Token, PEM) werden vor dem Ablegen ersetzt, andere Geheimnisse bleiben, wie sie getippt wurden.`,
    keepName: "Einträge aufbewahren",
    keepDesc: "Wie viele Einträge aufbewahrt werden, von 0 bis 500. Bei 0 ist der Verlauf aus; schon gespeicherte Einträge bleiben liegen. Beim Speichern werden die ältesten gelöscht, die über diese Zahl hinausgehen: wer die Zahl senkt, löscht den Überschuss beim nächsten Speichern.",
    placeholder: "Verlauf durchsuchen …",
    empty: "Noch keine Einträge",
    noMatch: "Kein Eintrag passt zur Suche",
    instructionOpen: "Auftrag übernehmen",
    deleteMessage: "Diesen Eintrag löschen? Das lässt sich nicht rückgängig machen.",
    openFailed: "Dieser Eintrag ließ sich nicht öffnen.",
  },
};

/** Die Vorgabe der Aufbewahrung. */
export const DEFAULT_PROMPT_HISTORY_KEEP = 50;

/** Ganze Zahl von 0 bis 500; alles andere ist 0 (aus: es wird nichts geschrieben und nichts gelöscht). */
export function clampPromptHistoryKeep(value: unknown): number {
  // Ohne Eintrag gilt die Vorgabe; ein kaputter Wert schaltet nie etwas ein.
  if (value === undefined) return DEFAULT_PROMPT_HISTORY_KEEP;
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(500, Math.max(0, Math.floor(value)));
}

/** Die zwei Einstellungszeilen (Ordner, Aufbewahrung) mit den Texten des Verlaufs. */
export function promptHistorySettingDefinitions(opts: Omit<ChatArchiveSettingsOptions, "strings" | "heading"> & { lang: "en" | "de" }): SettingDefinitionRender[] {
  const st = opts.lang === "de" ? PROMPT_HISTORY_STRINGS_DE : PROMPT_HISTORY_STRINGS_EN;
  const { lang, keep, ...rest } = opts;
  return chatArchiveSettingDefinitions({
    ...rest,
    keep: typeof keep === "function" ? () => clampPromptHistoryKeep(keep()) : clampPromptHistoryKeep(keep),
    strings: { lang, ...st.archive },
  });
}

export interface PromptHistoryOptions<R> {
  app: App;
  pluginId: string;
  lang: "en" | "de";
  /** Die Einstellung „Ordner“ (leer = Vorgabe); ein Getter, damit eine Änderung ohne Neuaufbau wirkt. */
  folder: () => string;
  /** Etwa `"SVG Studio/History"`. */
  defaultFolder: string;
  /** Die Einstellung „Aufbewahrung“; 0 = aus (Vorgabe des Trägers: `DEFAULT_PROMPT_HISTORY_KEEP`). */
  keep: () => number;
  /** Derselbe Text wie `slots.roundText`. */
  roundText: (round: R) => string;
  /** Zusatzdaten der Runde, die `toRound` und `library` brauchen (JSON, ohne Bilder). */
  roundData?: (round: R) => JsonValue;
  /** Felder aus `roundData`, die einen Vault-Pfad halten; `moveSources` zieht sie beim Umbenennen nach. */
  pathKeys?: readonly string[];
  /** Baut aus einem Eintrag eine neue Runde (Ausgangslage). Fehlt die Funktion, gibt es die Aktion nicht; `null`: hier nicht verwendbar. */
  toRound?: (entry: PromptHistoryEntry, session: PanelSession<R>) => R | null;
  /** „In Bibliothek übernehmen“ (transmute). Fehlt die Funktion, gibt es die Aktion nicht. */
  library?: { label?: string; add: (entry: PromptHistoryEntry) => void | Promise<void> };
  /** Der Text des Ziels jetzt (derselbe wie im Rahmen). Mit ihm liest der Verlauf ein bestehendes Ziel ohne Runde vor `toRound` und legt den Text als `startText` in die Sitzung: daran erkennt der
   *  Schreibweg eine fremde Änderung. Ohne die Funktion fehlt dieser Stand; dann muss `toRound` den Fall ablehnen, sonst überschreibt das Übernehmen ungeprüft. */
  readTarget?: (target: Target) => Promise<string | null>;
  strings?: Partial<Omit<PromptHistoryStrings, "archive">>;
  /** Der Wirt zeigt den Verlauf selbst, etwa im Tab „Verlauf“ (`ai-tabs`, mit `listOptions`): der Knopf neben „Neu“ ruft das statt des Dialogs. */
  openHistory?: () => void;
  /** Standard: `new Notice`. */
  onError?: (message: string, error?: unknown) => void;
}

export interface PromptHistoryViewBinding {
  step: PromptHistoryStep;
  /** Die Optionen des Dialogs für eine Liste in der Ansicht. `onTaken` läuft, wenn ein Eintrag übernommen ist (Auftrag im Feld oder Ergebnis als neue Runde), der Wirt wechselt dann auf „Arbeiten“.
   *  Solange `step` noch kein Fenster gebaut hat, geschieht beim Wählen und bei „Ergebnis verwenden“ nichts. */
  listOptions(onTaken?: () => void): OpenChatArchiveOptions;
}

export interface PromptHistory<R> {
  /** `deps.history` des Rahmens. */
  step: PromptHistoryStep;
  /** Umhüllt den `run` des Halters und legt jedes neue Ergebnis ab. Ändert Ergebnis und Lauf nie. */
  wrapRun<S extends PanelSession<R>>(run: (call: HostRunCall<S>) => Promise<HostRunResult<S>>): (call: HostRunCall<S>) => Promise<HostRunResult<S>>;
  /** Der Speicher (für einen eigenen Befehl oder eine Aufräumfunktion). */
  archive: ChatArchive;
  /** Für den Tab „Verlauf“, je Ansicht einmal: `const view = history.view()`; `view.step` als `deps.history` ihres Auftrags-Fensters, `chatHistoryTab(app, history.archive, view.listOptions(toWork))` als Tab.
   *  So bedient die Liste das Fenster ihrer eigenen Ansicht, auch wenn daneben ein zweites offen ist. */
  view(): PromptHistoryViewBinding;
  /** Zieht die Quellpfade (`pathKeys`) nach, nachdem die Datei oder der Ordner `from` nach `to` umbenannt oder verschoben wurde. Wirft nie. */
  moveSources(from: string, to: string): Promise<void>;
  /** Testnaht: wartet auf die begonnenen Ablagen. */
  settled(): Promise<void>;
}

/** Ein Codeblock, dessen Zaun länger ist als jeder im Text: Modelltext bleibt in der Notiz Text (kein Bild, kein Block-Prozessor, siehe `quiet-code`). */
function fenced(text: string): string {
  let longest = 2;
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${quietBlock(text)}\n${fence}`;
}

/** Kann etwas im Text über Leerzeilen hinweg offen bleiben? Zaun, Formelblock, Kommentar, HTML und eine eckige Klammer ohne Schluss (Obsidian liest die
 *  Beschriftung einer Link-Definition über Leerzeilen und Zäune weiter, gemessen an 1.16.2). Lieber einmal zu oft ja. */
function mayStayOpen(text: string): boolean {
  if (/`{3}|~{3}|\$\$|%%|</.test(text)) return true;
  let depth = 0;
  // Ein maskiertes `\]` schließt nicht.
  for (const c of text.replaceAll("\\]", "")) depth = c === "[" ? depth + 1 : c === "]" ? Math.max(0, depth - 1) : depth;
  return depth > 0;
}

/** Der Auftrag steht so in der Notiz, wie er geschrieben wurde. Kann er offen bleiben, bekommt er einen eigenen Zaun: sonst reichte er bis in die Antwort. */
const instructionInNote = (text: string): string => (mayStayOpen(text) ? fenced(text) : text);

function parseEntry(record: ChatRecord): PromptHistoryEntry | null {
  if (record.payloadType !== PROMPT_HISTORY_PAYLOAD) return null;
  const p = record.payload;
  if (typeof p !== "object" || p === null || Array.isArray(p)) return null;
  const o = p as Record<string, JsonValue>;
  if (typeof o.instruction !== "string" || typeof o.text !== "string") return null;
  return { instruction: o.instruction, text: o.text, data: o.data ?? null, model: record.model, target: typeof o.target === "string" ? o.target : null, redacted: o.redacted === true };
}

const targetLabel = (t: Target): string | null => (t.kind === "new" ? null : t.label);

export function createPromptHistory<R>(opts: PromptHistoryOptions<R>): PromptHistory<R> {
  const st: PromptHistoryStrings = { ...(opts.lang === "de" ? PROMPT_HISTORY_STRINGS_DE : PROMPT_HISTORY_STRINGS_EN), ...opts.strings };
  const dialogStrings: ChatArchiveStringsOverride = { lang: opts.lang, ...st.archive };
  const onError = opts.onError ?? ((message: string): void => { new Notice(message); });
  const archive = createChatArchive({
    adapter: opts.app.vault.adapter,
    folder: opts.folder,
    defaultFolder: opts.defaultFolder,
    keep: () => clampPromptHistoryKeep(opts.keep()),
    plugin: `${opts.pluginId}/prompt-history`,
    configDir: opts.app.vault.configDir,
    normalizePath,
    strings: dialogStrings,
    onError,
  });
  const pending = new Set<Promise<unknown>>();
  const track = <T>(job: Promise<T>): Promise<T> => {
    pending.add(job);
    void job.finally(() => { pending.delete(job); });
    return job;
  };
  /** Die noch nicht begonnenen Umbenennungen: ein Ordner mit vielen Dateien meldet jede einzeln, gelesen wird der Verlauf dafür nur einmal. */
  let moves: { list: [string, string][]; done: Promise<void> } | null = null;

  /** Schreibt am Eintrag nur die Pfadfelder um; `null`: nichts zu tun (oder nicht lesbar, fremd, neueres Schema). */
  function movedEntry(raw: string, list: readonly [string, string][]): string | null {
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return null; }
    const record = parseChatRecord(json);
    if (record === null || record.plugin !== `${opts.pluginId}/prompt-history` || parseEntry(record) === null) return null;
    // Am gelesenen Objekt, nicht am Record: so bleiben `updated` und unbekannte Felder stehen.
    const data = (json as { payload: { data?: unknown } }).payload.data;
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    const fields = data as Record<string, JsonValue>;
    let changed = false;
    for (const key of opts.pathKeys ?? []) {
      const before = fields[key];
      if (typeof before !== "string") continue;
      let path = before.normalize("NFC");
      for (const [from, to] of list) path = pathAfterRename(path, from.normalize("NFC"), to) ?? path;
      if (path === before.normalize("NFC")) continue;
      // Wie beim Ablegen: nie einen bekannten Schlüssel schreiben. Dann bleibt der alte Pfad stehen.
      if (redactText(path).count > 0) continue;
      fields[key] = path;
      changed = true;
    }
    return changed ? JSON.stringify(json) : null;
  }

  async function rewrite(folder: string, list: readonly [string, string][]): Promise<void> {
    const adapter = opts.app.vault.adapter;
    const path = normalizePath(folder);
    if (!(await adapter.exists(path))) return;
    const { files } = await adapter.list(path);
    // Zwei Dateien, die unter einem Namen erscheinen: wie der Speicher keine von beiden anfassen.
    const jsons = files.filter((f) => baseName(f).toLowerCase().endsWith(".json") && files.indexOf(f) === files.lastIndexOf(f));
    let failure: unknown;
    for (const file of jsons) {
      let raw: string;
      // Unlesbare Dateien zählt der Dialog; hier bleiben sie, wie sie sind.
      try { raw = await adapter.read(file); } catch { continue; }
      if (movedEntry(raw, list) === null) continue;
      // Auf dem Stand schreiben, der jetzt dasteht: zwischen Lesen und Schreiben kann die Synchronisierung den Eintrag ersetzt oder entfernt haben.
      try { await adapter.process(file, (current) => movedEntry(current, list) ?? current); }
      catch (e) { if (await adapter.exists(file)) failure ??= e; }
    }
    if (failure !== undefined) onError(st.moveFailed, failure);
  }

  function moveSources(from: string, to: string): Promise<void> {
    if (from === to || (opts.pathKeys ?? []).length === 0 || !archive.enabled()) return Promise.resolve();
    if (moves !== null) { moves.list.push([from, to]); return moves.done; }
    const check = checkChatArchiveFolder(opts.folder(), opts.defaultFolder, opts.app.vault.configDir);
    // Ein ungültiger Ordner hat nie etwas aufgenommen; die Meldung dazu gibt der Speicher beim Ablegen.
    if (!check.ok) return Promise.resolve();
    const list: [string, string][] = [[from, to]];
    // Derselbe Schlüssel wie im Speicher (`chat-archive-store`): Ablegen, Löschen, Aufräumen und Umziehen überholen sich nicht.
    const done = runExclusive(`chat-archive:${check.folder}`, async () => {
      if (moves?.list === list) moves = null;
      try { await rewrite(check.folder, list); } catch (e) { onError(st.moveFailed, e); }
    });
    moves = { list, done };
    return track(done);
  }

  /** Je Runde, ob sie vollständig im Verlauf steht. Eine geänderte Runde ist ein neues Objekt und wird neu abgelegt. */
  /** Je Runde, was beim Ablegen bekannt war, und wo sie liegt (`save`: `null`, wenn das Ablegen scheiterte). */
  interface Kept { instruction: string; target: Target; model: string; save: Promise<{ name: string; redacted: boolean } | null> }
  const stored = new WeakMap<object, Kept>();
  const remember = (round: R, kept: Kept): void => {
    if (typeof round === "object" && round !== null) stored.set(round, kept);
  };
  const storedOf = (round: R): Kept | undefined => (typeof round === "object" && round !== null ? stored.get(round) : undefined);

  function record(instruction: string, target: Target, model: string, round: R): Kept["save"] {
    let redacted = false;
    const scrub = (s: string): string => {
      const out = redactText(s);
      if (out.count > 0) redacted = true;
      return out.text;
    };
    const cleanInstruction = scrub(instruction);
    const label = targetLabel(target);
    const cleanTarget = label === null ? null : scrub(label);
    const text = scrub(opts.roundText(round));
    let data: JsonValue | null = opts.roundData?.(round) ?? null;
    if (data !== null && redactFields(data, { text: SECRET_REDACT_RULES }).redacted.length > 0) { data = null; redacted = true; }
    // Eine Umbenennung nach diesem Eintrag läuft als eigener Lauf dahinter: in einem gesammelten davor fände sie ihn nicht.
    moves = null;
    const done = track(archive.save({
      title: (cleanInstruction.trim() === "" ? (cleanTarget ?? "") : cleanInstruction).normalize("NFC"),
      model: model === "" ? null : model,
      thinking: null,
      payloadType: PROMPT_HISTORY_PAYLOAD,
      payload: { instruction: cleanInstruction, target: cleanTarget, text, data, redacted },
    })).then((saved) => (saved === null ? null : { name: saved.name, redacted }), () => null);
    remember(round, { instruction, target, model, save: done });
    return done;
  }

  /** Vor „Neu“: was nicht (mehr) im Ordner liegt, wird abgelegt, auch ein ausgedünnter oder gelöschter Eintrag; danach entscheidet die Liste des Ordners, nicht die Erinnerung an ein gelungenes Ablegen. */
  async function secure(session: PanelSession<R>): Promise<boolean> {
    const rounds = session.rounds.rounds;
    if (!archive.enabled() || rounds.length > clampPromptHistoryKeep(opts.keep())) return false;
    const listed = async (): Promise<Set<string>> => new Set((await archive.list()).entries.map((e) => e.name));
    try {
      // Zweimal: ein nachgelegter Eintrag kann beim Ausdünnen eine andere Runde dieser Sitzung verdrängen.
      for (let pass = 0; pass < 2; pass++) {
        const present = await listed();
        for (const round of rounds) {
          const kept = storedOf(round);
          const saved = await kept?.save;
          if (saved && present.has(saved.name)) continue;
          if (!(await record(kept?.instruction ?? "", kept?.target ?? session.target, kept?.model ?? roundModel(round) ?? "", round))) return false;
        }
      }
      const present = await listed();
      for (const round of rounds) {
        const saved = await storedOf(round)?.save;
        if (!saved || saved.redacted || !present.has(saved.name)) return false;
      }
    } catch (e) {
      onError(st.archive.saveFailed ?? "", e);
      return false;
    }
    return true;
  }

  function actions(env: PromptHistoryEnv, onTaken?: () => void): ChatArchiveAction[] {
    const out: ChatArchiveAction[] = [];
    const usable = (r: ChatRecord): PromptHistoryEntry | null => {
      const entry = parseEntry(r);
      if (entry === null) { new Notice(st.noResult); return null; }
      if (entry.redacted) { new Notice(st.redacted); return null; }
      return entry;
    };
    const toRound = opts.toRound;
    if (toRound !== undefined) {
      out.push({
        id: "use-result", icon: "corner-down-left", label: st.useResult, close: true,
        run: async (r, source) => {
          const entry = usable(r);
          if (entry === null) return;
          let session = env.session() as PanelSession<R>;
          if (opts.readTarget !== undefined && session.rounds.rounds.length === 0 && session.target.kind !== "new" && session.target.kind !== "other") {
            const asked = session;
            let startText: string | null;
            try { startText = await opts.readTarget(asked.target); } catch (e) { onError(st.targetGone, e); return; }
            session = env.session() as PanelSession<R>;
            // Der gelesene Text gehört zum Ziel von eben: ein Wechsel oder eine neue Runde während des Lesens macht ihn wertlos.
            if (startText === null || session.rounds !== asked.rounds || !sameTarget(session.target, asked.target)) { new Notice(st.targetGone); return; }
            session = { ...session, startText } as PanelSession<R>;
          }
          let round: R | null;
          try { round = toRound(entry, session); } catch (e) { onError(st.useResultFailed(errorMessage(e)), e); return; }
          if (round === null) { new Notice(st.noResult); return; }
          stampRoundModel(round, entry.model);
          // Sie stammt aus dem Verlauf: „Neu“ legt sie nicht ein zweites Mal ab.
          remember(round, { instruction: entry.instruction, target: session.target, model: entry.model ?? "", save: Promise.resolve({ name: source.name, redacted: false }) });
          if (env.setSession({ ...session, rounds: pushRound(session.rounds, round) })) onTaken?.();
          else new Notice(st.busy);
        },
      });
    }
    const library = opts.library;
    if (library !== undefined) {
      out.push({
        id: "library", icon: "library", label: library.label ?? st.addToLibrary,
        run: async (r) => {
          const entry = usable(r);
          if (entry === null) return;
          try { await library.add(entry); } catch (e) { onError(st.libraryFailed(errorMessage(e)), e); }
        },
      });
    }
    return out;
  }

  function dialogOptions(env: PromptHistoryEnv, onTaken?: () => void): OpenChatArchiveOptions {
    return {
      strings: dialogStrings,
      actions: actions(env, onTaken),
      render: (r) => {
        const e = parseEntry(r);
        // Am fertigen Text, nicht je Teil: die Notiz ist neu, und ihr Rohtext trägt Auftrag und Antwort.
        return e === null ? null : quietMarks(`## ${st.archive.exportQuestion ?? ""}\n\n${instructionInNote(e.instruction)}\n\n## ${st.archive.exportAnswer ?? ""}\n\n${fenced(e.text)}\n`);
      },
      onPick: (r) => {
        const entry = parseEntry(r);
        if (entry === null) { new Notice(st.noResult); return; }
        env.takeInstruction(entry.instruction);
        if (entry.redacted) new Notice(st.redactedPick);
        onTaken?.();
      },
    };
  }

  const step: PromptHistoryStep = (parent, env) => {
    const button = parent.createEl("button", { cls: "clickable-icon okit-prompt-history", attr: { type: "button", "aria-label": st.button } });
    setIcon(button, "history");
    const open = (): boolean => {
      if (!archive.enabled()) return false;
      if (opts.openHistory !== undefined) opts.openHistory();
      else openChatArchive(env.app, archive, dialogOptions(env));
      return true;
    };
    button.addEventListener("click", () => { open(); });
    return {
      render: () => { button.toggleClass("is-hidden", !archive.enabled()); },
      open,
      secure: (session) => secure(session as PanelSession<R>),
    };
  };

  function view(): PromptHistoryViewBinding {
    /** Das Auftrags-Fenster dieser Ansicht; ein Neuaufbau ruft `step` wieder. */
    let live: PromptHistoryEnv | null = null;
    const panel = (): PromptHistoryEnv => {
      if (live === null) throw new Error("prompt history: no prompt panel built yet");
      return live;
    };
    const listEnv: PromptHistoryEnv = {
      app: opts.app,
      lang: opts.lang,
      session: () => panel().session(),
      setSession: (next) => live?.setSession(next) ?? false,
      setStatus: (phase, text) => { live?.setStatus(phase, text); },
      takeInstruction: (text) => { live?.takeInstruction(text); },
    };
    return {
      step: (parent, env) => { live = env; return step(parent, env); },
      listOptions: (onTaken) => {
        const options = dialogOptions(listEnv, onTaken);
        return {
          ...options,
          onPick: (r, entry) => { if (live !== null) options.onPick(r, entry); },
          actions: (options.actions ?? []).map((a) => (a.id !== "use-result" ? a : { ...a, run: async (r: ChatRecord, entry: Parameters<ChatArchiveAction["run"]>[1]) => { if (live !== null) await a.run(r, entry); } })),
        };
      },
    };
  }

  return {
    step,
    archive,
    view,
    moveSources,
    wrapRun: (run) => async (call) => {
      const result = await run(call);
      if (result.ok && !call.signal.aborted && archive.enabled()) {
        try {
          const after = result.session.rounds;
          const round = after.rounds[after.active];
          // Nur eine neue Runde ist ein Ergebnis dieses Laufs.
          if (round !== undefined && !call.session.rounds.rounds.includes(round)) void record(call.instruction, call.queued?.target ?? call.session.target, call.model, round);
        } catch (e) {
          onError(st.archive.saveFailed ?? "", e);
        }
      }
      return result;
    },
    async settled() { while (pending.size > 0) await Promise.all([...pending]); },
  };
}

export const PROMPT_HISTORY_CSS = `
.okit-prompt-panel-top .okit-prompt-history { margin-inline-start: auto; flex: none; }
.okit-prompt-history.is-hidden { display: none; }
.okit-prompt-history svg { width: var(--icon-s); height: var(--icon-s); }
.is-mobile .okit-prompt-history:not(.is-hidden) { min-width: var(--size-4-12); min-height: var(--size-4-12); display: flex; align-items: center; justify-content: center; }
`;
