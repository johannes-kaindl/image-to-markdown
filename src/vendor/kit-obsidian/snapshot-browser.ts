// vendored from obsidian-kit@0.151.0, src/obsidian/snapshot-browser.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// „Stände dieser Datei“ (Welle 42, K-A, Design Runde A, F2 und F3): jedes schreibende Plugin zeigt die Stände, die es selbst gesichert hat, und holt sie ohne Dateimanager zurück.
//
// - **Liste:** die Stände je Datei (`listFileSnapshots`) als `version-list` im Modus `action` mit den Gruppen Heute / Tage / Wochen / Monate, darunter die Läufe aus `listRuns`, die den Pfad berühren (`runTouches`).
// - **Ein Stand:** Redline vom Stand zur heutigen Datei (`redline`; Unterstrichenes kam seither hinzu, Durchgestrichenes fiel weg), „Diesen Stand zurückholen“ (`restoreFileSnapshot`, sichert vorher den heutigen).
//   Lange unveränderte Strecken werden mit Zählung ausgelassen, damit die Änderung in einer langen Notiz sichtbar bleibt. Trägt die Datei den Stand schon, gibt es keinen Knopf.
// - **Ein Lauf:** seine Dateien, die Redline dieser Datei gegen den Vorabstand, „Ganzen Lauf zurückholen“ über `restoreRunInteractive` (Dialog je Datei, Sicherungslauf davor).
// - **Einstieg (F3):** `addSnapshotBrowserCommand` (Befehl für die aktive Datei) und `buildSnapshotBrowserButton` (etwa im Fuß des Auftrags-Fensters).
//
// Das Kit injiziert kein CSS: `SNAPSHOT_BROWSER_CSS`, `VERSION_LIST_CSS` und `REDLINE_CSS` gehören in die `styles.css` des Plugins.

import { Modal, Notice, type App, type Plugin } from "obsidian";
import { formatBytes } from "../kit/format-bytes";
import { errorMessage } from "../kit/error-message";
import { type GfsCalendar, type GfsPolicy, localCalendar } from "../kit/rotation";
import { diffWords, wordDiffSegments, type DiffSegment } from "../kit/word-diff";
import { bytesEqual } from "../kit/bytes-equal";
import { type FileStand, listFileSnapshots, readCurrentBytes, readCurrentText, readFileSnapshot, readFileSnapshotBytes, restoreFileSnapshot, type RestoreFileResult } from "./file-snapshot";
import { renderRedline } from "./redline";
import { restoreRunInteractive, type RunRestoreInteractiveOptions } from "./run-restore-modal";
import { type RunInfo, type RunLegacy, type RunSeal, type RunSnapshotIo, listRuns, readRunPreImage, runTouches } from "./run-snapshot";
import { type SnapshotBrowserStrings, type SnapshotBrowserStringsOverride, resolveSnapshotBrowserStrings } from "./snapshot-strings";
import { buildVersionList } from "./version-list";

export interface SnapshotBrowserOptions {
  pluginId: string;
  /** Vault-Pfad der Datei, deren Stände gezeigt werden. */
  path: string;
  /** Altbestand der Läufe dieses Plugins (`run-snapshot`). */
  legacy?: RunLegacy;
  /** Versiegelung der Läufe dieses Plugins (`run-snapshot`); ein Lauf, der sich nicht öffnen lässt, steht in der Liste aller Läufe als „nicht mehr lesbar“. */
  seal?: RunSeal;
  /** Schreibwege des Trägers für das Zurückholen eines Laufs. */
  io?: RunSnapshotIo;
  /** Aufbewahrung beim Sichern vor einem Zurückholen. */
  policy?: GfsPolicy;
  calendar?: GfsCalendar;
  strings?: SnapshotBrowserStringsOverride;
  /** Darf in `path` geschrieben werden? Vorgabe: nur sichtbarer Vault-Inhalt. */
  allowPath?: (path: string) => boolean;
  /** Anzeigename der Herkunft eines Laufs; Standard `manifest.origin`, Sicherungsläufe heißen „vor einem Zurückholen“. */
  runLabel?: (run: RunInfo) => string;
  now?: () => Date;
  /** Wie `RunSnapshotOptions.bareBinaryMoves`: gilt für das Zurückholen eines Laufs. */
  bareBinaryMoves?: boolean;
  /** Nach jedem Zurückholen, damit das Plugin seine Ansicht neu liest. Beim Zurückholen eines Laufs mit dessen Kennung (`RunInfo.id`), bei einem einzelnen Stand ohne. */
  onRestored?: (runId?: string) => void;
  /** Nur ansehen: kein Knopf zum Zurückholen, nichts wird geschrieben oder gelöscht. Für die Stände eines FREMDEN Plugins (`listSnapshotsAcross`): ein Zurückholen sicherte sonst in dessen Ordner und dünnte dort aus. */
  readOnly?: boolean;
  /** Die Stände sind Binärdateien (Bank-CSV in Latin-1, Bilder): kein Textvergleich, nur die Größen, Zurückholen über die Bytes (`restoreFileSnapshot({ binary: true })`). Läufe bleiben, wie sie sind. */
  binary?: boolean;
  /** Beim Öffnen gleich dieser Stand (`FileStand.id`) oder Lauf (`RunInfo.id`); „Zurück“ führt zur Liste. Eine Kennung, die nicht (mehr) gelistet ist, zeigt die Liste. */
  open?: { stand: string } | { run: string };
}

/** Unveränderte Zeichen, die um eine Änderung stehen bleiben; längere Strecken dazwischen werden ausgelassen. */
const CONTEXT = 240;
/** Zeichen je Seite, bis zu denen der Dialog vergleicht. */
export const COMPARE_MAX_CHARS = 500_000;

type Piece = DiffSegment[] | { skipped: number };

/** Schnittstelle nach `at`, möglichst hinter einem Zeilenende in der Nähe, nie mitten in einem Surrogatpaar. */
function cutAfter(text: string, at: number): number {
  const nl = text.indexOf("\n", at);
  const cut = nl >= 0 && nl < at + 80 ? nl + 1 : at;
  const code = text.charCodeAt(cut);
  return code >= 0xdc00 && code <= 0xdfff ? cut + 1 : cut;
}

function elide(segments: readonly DiffSegment[]): Piece[] {
  const out: Piece[] = [[]];
  const push = (segment: DiffSegment): void => { (out[out.length - 1] as DiffSegment[]).push(segment); };
  segments.forEach((segment, i) => {
    const first = i === 0;
    const last = i === segments.length - 1;
    const keepHead = first ? 0 : CONTEXT;
    const keepTail = last ? 0 : CONTEXT;
    if (segment.kind !== "same" || segment.text.length <= keepHead + keepTail + CONTEXT) { push(segment); return; }
    const head = first ? 0 : cutAfter(segment.text, keepHead);
    const tail = last ? segment.text.length : cutAfter(segment.text, segment.text.length - keepTail);
    if (head > 0) push({ kind: "same", text: segment.text.slice(0, head) });
    out.push({ skipped: tail - head }, []);
    if (tail < segment.text.length) push({ kind: "same", text: segment.text.slice(tail) });
  });
  return out.filter((p) => !Array.isArray(p) || p.length > 0);
}

function ageGroup(time: number, now: Date, calendar: GfsCalendar, s: SnapshotBrowserStrings): string {
  const days = calendar.day(now.getTime()) - calendar.day(time);
  return days <= 0 ? s.groups.today : days < 7 ? s.groups.days : days < 35 ? s.groups.weeks : s.groups.months;
}

function formatWhen(time: number, lang: "en" | "de" | undefined): string {
  return new Date(time).toLocaleString(lang === "de" ? "de-DE" : lang === "en" ? "en-US" : undefined, { dateStyle: "medium", timeStyle: "medium" });
}

function originLabel(run: RunInfo, runLabel: ((run: RunInfo) => string) | undefined, s: SnapshotBrowserStrings): string {
  // Sicherungsläufe tragen ihre Herkunft im `origin`; die Beschriftung des Plugins gilt nur für seine eigenen Läufe.
  if (run.manifest.origin.startsWith("restore:")) return s.beforeRestore;
  return runLabel?.(run) ?? run.manifest.origin;
}

class SnapshotBrowserModal extends Modal {
  private readonly s: SnapshotBrowserStrings;
  /** Jede neue Ansicht zählt hoch; ein spätes Ergebnis der vorigen zeichnet nicht mehr. */
  private view = 0;
  private busy = false;

  constructor(app: App, private readonly o: SnapshotBrowserOptions) {
    super(app);
    const s = resolveSnapshotBrowserStrings(o.strings);
    // Nur ansehen: kein Text darf ein Zurückholen versprechen, für das es keinen Knopf gibt.
    this.s = o.readOnly === true ? { ...s, legend: s.legendReadOnly, missingToday: s.missingTodayReadOnly, tooLarge: s.tooLargeReadOnly } : s;
  }

  onOpen(): void {
    this.modalEl.addClass("okit-snap-modal");
    this.titleEl.setText(this.s.title);
    void this.start();
  }

  private async start(): Promise<void> {
    const wanted = this.o.open;
    if (wanted === undefined) return this.showList();
    this.begin(false).body.createDiv({ text: this.s.loading, cls: "okit-snap-loading" });
    const mine = this.view;
    const { pluginId, path, legacy, seal } = this.o;
    try {
      if ("stand" in wanted) {
        const stand = (await listFileSnapshots(this.app, { pluginId, path })).stands.find((s) => s.id === wanted.stand);
        if (mine === this.view && stand) return this.showStand(stand);
      } else {
        const run = (await listRuns(this.app, { pluginId, legacy, seal })).runs.find((r) => r.id === wanted.run && runTouches(r, path));
        if (mine === this.view && run) return this.showRun(run);
      }
    } catch { /* die Liste liest selbst und zeigt die Meldung */ }
    if (mine === this.view) return this.showList();
  }

  onClose(): void {
    this.view++;
    this.contentEl.empty();
  }

  private now(): Date { return this.o.now?.() ?? new Date(); }

  private when(time: number): string { return formatWhen(time, this.o.strings?.lang); }

  private originOf(run: RunInfo): string { return originLabel(run, this.o.runLabel, this.s); }

  /** Leert den Inhalt, schreibt den Kopf der Ansicht und liefert, ob die Ansicht noch gilt. */
  private begin(back: boolean): { body: HTMLElement; alive: () => boolean } {
    const mine = ++this.view;
    this.contentEl.empty();
    if (back) {
      const button = this.contentEl.createEl("button", { text: this.s.back, cls: "okit-snap-back", attr: { type: "button" } });
      button.addEventListener("click", () => { void this.showList(); });
    }
    this.contentEl.createDiv({ text: this.o.path, cls: "okit-snap-path" });
    const body = this.contentEl.createDiv({ cls: "okit-snap-body" });
    return { body, alive: () => mine === this.view };
  }

  private note(parent: HTMLElement, text: string, cls = "okit-snap-note"): void { parent.createDiv({ text, cls }); }

  /** Zeigt „Lädt“, holt die Daten und zeichnet nur, wenn die Ansicht noch gilt. */
  private async load<T>(body: HTMLElement, alive: () => boolean, read: () => Promise<T>, draw: (value: T) => void): Promise<void> {
    const loading = body.createDiv({ text: this.s.loading, cls: "okit-snap-loading" });
    try {
      const value = await read();
      if (!alive()) return;
      loading.remove();
      draw(value);
    } catch (error) {
      if (!alive()) return;
      loading.remove();
      this.note(body, this.s.failed(errorMessage(error)), "okit-snap-error");
    }
  }

  private async showList(): Promise<void> {
    const { body, alive } = this.begin(false);
    const { pluginId, path, legacy, seal } = this.o;
    await this.load(body, alive, async () => {
      const files = await listFileSnapshots(this.app, { pluginId, path });
      const runs = await listRuns(this.app, { pluginId, legacy, seal });
      return { stands: files.stands, runs: runs.runs.filter((r) => runTouches(r, path)) };
    }, ({ stands, runs }) => {
      if (stands.length === 0 && runs.length === 0) { this.note(body, this.s.empty, "okit-snap-empty"); return; }
      const calendar = this.o.calendar ?? localCalendar;
      const group = (time: number): string => ageGroup(time, this.now(), calendar, this.s);
      buildVersionList(body, {
        mode: "action", minItems: 1, heading: this.s.standsHeading,
        items: stands.map((st) => ({ label: this.when(st.time), meta: st.size === undefined ? undefined : formatBytes(st.size), group: group(st.time) })),
        onSelect: (i) => { const st = stands[i]; if (st) void this.showStand(st); },
      });
      buildVersionList(body, {
        mode: "action", minItems: 1, heading: this.s.runsHeading,
        items: runs.map((r) => ({ label: this.when(r.time), meta: `${this.originOf(r)} · ${this.s.files(r.manifest.entries.length)}`, group: group(r.time) })),
        onSelect: (i) => { const r = runs[i]; if (r) void this.showRun(r); },
      });
    });
  }

  /** Redline `old` → `today` mit Legende; `today === null`: die Datei fehlt, gezeigt wird `old`. Über `COMPARE_MAX_CHARS` je Seite steht nur ein Hinweis: der Vergleich zweier 40-MB-Texte
   *  kostet ohne DOM schon Sekunden und Gigabytes (Opus-Review K-A 2026-12-05). */
  private compare(body: HTMLElement, old: string, today: string | null, legend: string): void {
    if (old.length > COMPARE_MAX_CHARS || (today?.length ?? 0) > COMPARE_MAX_CHARS) { this.note(body, this.s.tooLarge, "okit-snap-large"); return; }
    if (today === null) { renderRedline(body.createDiv({ cls: "okit-snap-text" }), [{ kind: "same", text: old }]); return; }
    this.note(body, legend, "okit-snap-legend");
    const box = body.createDiv({ cls: "okit-snap-text" });
    for (const piece of elide(wordDiffSegments(old, today, diffWords(old, today).changes))) {
      if (Array.isArray(piece)) renderRedline(box, piece, { labels: { del: this.s.removed, ins: this.s.added } });
      else box.createDiv({ text: this.s.skipped(piece.skipped), cls: "okit-snap-gap" });
    }
  }

  private action(body: HTMLElement, label: string, run: () => Promise<void>): void {
    if (this.o.readOnly === true) return;
    const bar = body.createDiv({ cls: "okit-snap-actions" });
    const button = bar.createEl("button", { text: label, cls: "okit-snap-action mod-cta", attr: { type: "button" } });
    button.addEventListener("click", () => {
      if (this.busy) return;
      this.busy = true;
      void run().catch((error: unknown) => { new Notice(this.s.failed(errorMessage(error))); }).finally(() => { this.busy = false; });
    });
  }

  /** Eine Binärdatei: gleich oder verschieden, mit den Größen; kein Vergleich, kein Text. */
  private async showBinaryStand(stand: FileStand): Promise<void> {
    const { body, alive } = this.begin(true);
    body.createDiv({ text: this.when(stand.time), cls: "okit-snap-heading" });
    const { pluginId, path } = this.o;
    let shown: ArrayBuffer | null = null;
    await this.load(body, alive, async () => ({ old: await readFileSnapshotBytes(this.app, { pluginId, path, id: stand.id }), today: await readCurrentBytes(this.app, path) }), ({ old, today }) => {
      if (!old.ok) { this.note(body, this.s.failed(old.message)); return; }
      if (!today.ok) { this.note(body, this.s.failed(today.message)); return; }
      shown = today.data;
      if (today.data === null) this.note(body, this.s.missingToday);
      else if (bytesEqual(new Uint8Array(old.data), new Uint8Array(today.data))) { this.note(body, this.s.same); return; }
      else this.note(body, this.s.binaryDiffers(formatBytes(old.data.byteLength), formatBytes(today.data.byteLength)));
      this.action(body, this.s.restoreStand, () => this.restoreStand(stand, { expectedBytes: shown }));
    });
  }

  private async showStand(stand: FileStand): Promise<void> {
    if (this.o.binary === true) { await this.showBinaryStand(stand); return; }
    const { body, alive } = this.begin(true);
    body.createDiv({ text: this.when(stand.time), cls: "okit-snap-heading" });
    const { pluginId, path } = this.o;
    await this.load(body, alive, async () => ({ old: await readFileSnapshot(this.app, { pluginId, path, id: stand.id }), today: await readCurrentText(this.app, path) }), ({ old, today }) => {
      for (const r of [old, today]) {
        if (!r.ok) { this.note(body, r.reason === "not-text" ? this.s.notText : this.s.failed(r.message)); return; }
      }
      if (!old.ok || !today.ok) return;
      if (today.text === old.text) { this.note(body, this.s.same); return; }
      if (today.text === null) this.note(body, this.s.missingToday);
      this.compare(body, old.text, today.text, this.s.legend);
      // Zurückgeholt wird nur über dem Stand, den dieser Dialog gezeigt hat (`expected`): hat sich die Datei seither geändert, meldet das Zurückholen „stale“ und schreibt nichts.
      this.action(body, this.s.restoreStand, () => this.restoreStand(stand, { expected: today.text }));
    });
  }

  private async restoreStand(stand: FileStand, shown: { expected: string | null } | { expectedBytes: ArrayBuffer | null }): Promise<void> {
    const { pluginId, path, policy, calendar, allowPath } = this.o;
    const result: RestoreFileResult = await restoreFileSnapshot(this.app, { pluginId, path, id: stand.id, policy, calendar, allowPath, now: this.o.now?.(), binary: this.o.binary, ...shown });
    if (!result.ok) {
      new Notice(result.reason === "stale" ? this.s.stale : result.reason === "not-text" ? this.s.notText : this.s.failed(result.message));
      return;
    }
    new Notice(result.changed ? this.s.restored : this.s.unchanged);
    this.o.onRestored?.();
    await this.showList();
  }

  private async showRun(run: RunInfo): Promise<void> {
    const { body, alive } = this.begin(true);
    body.createDiv({ text: `${this.when(run.time)} · ${this.originOf(run)}`, cls: "okit-snap-heading" });
    const list = body.createDiv({ cls: "okit-snap-files" });
    for (const e of run.manifest.entries) list.createDiv({ text: e.movedFrom === undefined ? e.path : `${e.movedFrom} → ${e.path}`, cls: "okit-snap-file" });
    const { pluginId, path, legacy, seal } = this.o;
    const want = path.normalize("NFC");
    const entry = run.manifest.entries.find((e) => e.path.normalize("NFC") === want) ?? run.manifest.entries.find((e) => e.movedFrom?.normalize("NFC") === want);
    const restore = (): void => {
      this.action(body, this.s.restoreRun, async () => {
        const { io, policy, calendar, allowPath, bareBinaryMoves, strings } = this.o;
        const outcome = await restoreRunInteractive(this.app, { pluginId, legacy, seal, io, policy, calendar, allowPath, bareBinaryMoves, id: run.id, now: this.o.now?.(), strings: { lang: strings?.lang, ...strings?.run } });
        if (outcome.status === "sealed" && outcome.discarded) await this.showList();
        if (outcome.status !== "restored") return;
        this.o.onRestored?.(run.id);
        await this.showList();
      });
    };
    if (!entry) { restore(); return; }
    await this.load(body, alive, async () => ({ old: await readRunPreImage(this.app, { pluginId, legacy, seal, id: run.id, path: entry.path }), today: await readCurrentText(this.app, path) }), ({ old, today }) => {
      if (old === null) this.note(body, entry.existed && entry.movedFrom !== undefined ? this.s.runMoved : this.s.runCreated);
      else if (!today.ok) this.note(body, today.reason === "not-text" ? this.s.notText : this.s.failed(today.message));
      else if (today.text === old) this.note(body, this.s.same);
      else this.compare(body, old, today.text, `${this.s.runPreImage} ${this.s.legend}`);
      restore();
    });
    // Ist der Vorabstand nicht lesbar, bleibt das Zurückholen des Laufs trotzdem erreichbar: der Dialog plant selbst.
    if (alive() && body.querySelector(".okit-snap-actions") === null) restore();
  }
}

/** Öffnet „Stände dieser Datei“ für `o.path`. */
export function openSnapshotBrowser(app: App, o: SnapshotBrowserOptions): void {
  new SnapshotBrowserModal(app, o).open();
}

/** Befehl „Stände dieser Datei“ für die aktive Datei; ohne aktive Datei nicht verfügbar. */
export function addSnapshotBrowserCommand(plugin: Plugin, o: Omit<SnapshotBrowserOptions, "path">): void {
  plugin.addCommand({
    id: "file-versions",
    name: resolveSnapshotBrowserStrings(o.strings).command,
    checkCallback: (checking: boolean) => {
      const file = plugin.app.workspace.getActiveFile();
      if (!file) return false;
      if (!checking) openSnapshotBrowser(plugin.app, { ...o, path: file.path });
      return true;
    },
  });
}

/** Knopf, der die Stände der Datei öffnet, die `path()` beim Klick nennt. */
export function buildSnapshotBrowserButton(parent: HTMLElement, app: App, o: Omit<SnapshotBrowserOptions, "path"> & { path: () => string | null }): HTMLButtonElement {
  const strings = resolveSnapshotBrowserStrings(o.strings);
  const button = parent.createEl("button", { text: strings.button, cls: "okit-snap-button", attr: { type: "button", title: strings.title } });
  button.addEventListener("click", () => {
    const { path: read, ...rest } = o;
    const path = read();
    if (path === null) new Notice(strings.noFile);
    else openSnapshotBrowser(app, { ...rest, path });
  });
  return button;
}

export interface RunListOptions extends Omit<SnapshotBrowserOptions, "path"> {
  /** Ersetzt den Rückhol-Dialog (Tests). */
  confirm?: RunRestoreInteractiveOptions["confirm"];
}

/** Alle Läufe des Plugins (auch die, deren Dateien gerade nicht offen sind, und der Altbestand), neueste zuerst; ein Klick öffnet „Lauf zurückholen“. */
class RunListModal extends Modal {
  private readonly s: SnapshotBrowserStrings;
  private view = 0;
  private busy = false;

  constructor(app: App, private readonly o: RunListOptions) {
    super(app);
    this.s = resolveSnapshotBrowserStrings(o.strings);
  }

  onOpen(): void {
    this.modalEl.addClass("okit-snap-modal");
    this.titleEl.setText(this.s.allRuns);
    void this.show();
  }

  onClose(): void {
    this.view++;
    this.contentEl.empty();
  }

  private async show(): Promise<void> {
    const mine = ++this.view;
    this.contentEl.empty();
    const body = this.contentEl.createDiv({ cls: "okit-snap-body" });
    const loading = body.createDiv({ text: this.s.loading, cls: "okit-snap-loading" });
    let runs: RunInfo[];
    try {
      ({ runs } = await listRuns(this.app, { pluginId: this.o.pluginId, legacy: this.o.legacy, seal: this.o.seal }));
    } catch (error) {
      if (mine !== this.view) return;
      loading.remove();
      body.createDiv({ text: this.s.failed(errorMessage(error)), cls: "okit-snap-error" });
      return;
    }
    if (mine !== this.view) return;
    loading.remove();
    if (runs.length === 0) { body.createDiv({ text: this.s.noRuns, cls: "okit-snap-empty" }); return; }
    const calendar = this.o.calendar ?? localCalendar;
    const now = this.o.now?.() ?? new Date();
    buildVersionList(body, {
      mode: "action", minItems: 1,
      items: runs.map((r) => ({ label: formatWhen(r.time, this.o.strings?.lang), meta: r.sealed ? (r.unavailable ? this.s.sealedUnavailableRun : this.s.sealedRun) : `${originLabel(r, this.o.runLabel, this.s)} · ${this.s.files(r.manifest.entries.length)}`, group: ageGroup(r.time, now, calendar, this.s) })),
      // Ein versiegelter Lauf bietet nichts als das Verwerfen: nur dem, der das `seal` hat und nicht bloß ansieht.
      onSelect: (i) => { const run = runs[i]; if (run && !(run.sealed && (this.o.readOnly === true || this.o.seal === undefined))) void this.restore(run); },
    });
  }

  private async restore(run: RunInfo): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const { pluginId, legacy, seal, io, policy, calendar, allowPath, bareBinaryMoves, strings, confirm } = this.o;
      const outcome = await restoreRunInteractive(this.app, { pluginId, legacy, seal, io, policy, calendar, allowPath, bareBinaryMoves, confirm, id: run.id, now: this.o.now?.(), strings: { lang: strings?.lang, ...strings?.run } });
      if (outcome.status === "sealed" && outcome.discarded) await this.show();
      if (outcome.status !== "restored") return;
      this.o.onRestored?.(run.id);
      await this.show();
    } finally {
      this.busy = false;
    }
  }
}

export function openRunList(app: App, o: RunListOptions): void {
  new RunListModal(app, o).open();
}

/** Befehl „Lauf zurückholen“. */
export function addRunListCommand(plugin: Plugin, o: RunListOptions): void {
  plugin.addCommand({ id: "restore-run", name: resolveSnapshotBrowserStrings(o.strings).runsCommand, callback: () => { openRunList(plugin.app, o); } });
}

/** Gehört in die `styles.css` des Plugins, dazu `VERSION_LIST_CSS` und `REDLINE_CSS`. Nur Theme-Variablen. */
export const SNAPSHOT_BROWSER_CSS = `
.okit-snap-modal {
  width: min(720px, 92vw);
}

.okit-snap-path {
  color: var(--text-muted);
  font-size: var(--font-ui-smaller);
  overflow-wrap: anywhere;
  margin-bottom: var(--size-4-3);
}

.okit-snap-back {
  margin-bottom: var(--size-4-2);
}

.okit-snap-heading {
  font-weight: var(--font-semibold);
  margin-bottom: var(--size-4-2);
}

.okit-snap-note,
.okit-snap-legend,
.okit-snap-large,
.okit-snap-loading,
.okit-snap-empty {
  color: var(--text-muted);
  font-size: var(--font-ui-small);
  margin-bottom: var(--size-4-2);
}

.okit-snap-error {
  color: var(--text-error);
  font-size: var(--font-ui-small);
}

.okit-snap-files {
  font-family: var(--font-monospace);
  font-size: var(--font-ui-smaller);
  overflow-wrap: anywhere;
  margin-bottom: var(--size-4-2);
}

.okit-snap-text {
  max-height: 45vh;
  overflow: auto;
  padding: var(--size-4-2);
  border: var(--border-width) solid var(--background-modifier-border);
  border-radius: var(--radius-s);
  user-select: text;
}

.okit-snap-gap {
  color: var(--text-faint);
  font-size: var(--font-ui-smaller);
  text-align: center;
  padding: var(--size-4-1) 0;
}

.okit-snap-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--size-4-3);
}
`;
