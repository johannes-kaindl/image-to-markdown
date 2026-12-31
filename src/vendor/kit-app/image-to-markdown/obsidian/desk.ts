// vendored from obsidian-kit@0.174.0, src/apps/image-to-markdown/obsidian/desk.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Ablauf hinter dem Auftrags-Fenster: eine Sitzung (`../core/session`) im Halter des Kits, Karten nacheinander über seine Warteschlange (E5/E6), Nachbessern, Schreibwege. Kein DOM: die Ansicht
// (`./view`) zeichnet nur. Der Desk lebt so lange wie das Plugin; Lauf, Karten und Runden überleben deshalb das Schließen des Fensters.
//
// Die Schreibwege sind eigene Wege (`PromptPanelOwnWay`) und kein `spec`: die Notiz-Schreiber dieser App sichern selbst (Stand je Datei, „Änderungen prüfen“, `./guarded-write`). Damit Senden, Verwerfen,
// Neu und die Modellzeile trotzdem gesperrt sind, solange geschrieben wird, läuft jeder Weg durch `host.accept`; `fresh` gibt dem Halter danach die fortgeschriebene Sitzung zurück.
import { createSignal } from "../../../kit/typed-emitter";
import { type App, type Plugin } from "obsidian";
import { createPromptPanelHost, type PromptPanelHost } from "../../../kit-obsidian/prompt-panel-host";
import type { PromptPanelAnyWay, PromptPanelApplyResult, PromptPanelDeps } from "../../../kit-obsidian/prompt-panel";
import type { PromptPanelStrings } from "../../../kit-obsidian/prompt-panel-strings";
import { resolveAcceptStrings } from "../../../kit-obsidian/panel-accept-strings";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { readNoteText } from "../../../kit/note-edit";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import type { SnapshotBrowserOptions } from "../../../kit-obsidian/snapshot-browser";
import type { PromptHistory } from "../../../kit-obsidian/prompt-history";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import type { HostRunCall, HostRunResult } from "../../../kit/panel-host";
import { activeRound } from "../../../kit/rounds";
import { sameTarget, type Target } from "../../../kit/panel-session";
import { errorMessage } from "../../../kit/error-message";
import { getLang, t } from "../../../kit/i18n";
import { isTruncated, type BackendId, type FamilyId, type ThinkingLevel } from "../../../kit/sampling-profiles";
import { baseName } from "../../../kit/rel-path";
import type { WriteResult } from "../core/img-to-md";
import { ImgToMdState, partitionDoneCards, type ImgItem, type PdfGroup } from "../core/img-to-md-state";
import { parseDescription } from "../core/describe";
import {
  addBatch, canRefineRound, cardById, cardStatus, cardUnits, chosenRound, emptySession, hasUnwritten, markWritten, pushResult, refineChain, textForWrite, toImgCards,
  type ImgCardState, type ImgResult, type ImgRound, type ImgSession,
} from "../core/session";

export type ViewMode = "transcribe" | "describe";

/** Was die App dem Ablauf stellt (die Naht, die auch der GUI-Smoke nutzt: `makeImgViewDeps`). */
export interface ImgToMdViewDeps {
  getActivePath: () => string | null;
  scan: (sourcePath: string) => Promise<ImgItem[]>;
  /** `hint`: der freiwillige Zusatz aus dem Auftragsfeld. */
  transcribeStream: (sourcePath: string, item: ImgItem, onContent: (t: string) => void, onReasoning: (t: string) => void, signal: AbortSignal, page?: number, onContentReset?: () => void, hint?: string) => Promise<{ content: string; reasoning: string; model: string; finishReason?: string }>;
  writeTranscripts: (sourcePath: string, entries: { item: ImgItem; content: string; model: string; knownBody?: string; truncated?: boolean; revisable?: boolean }[]) => Promise<WriteResult[]>;
  writePdf: (sourcePath: string, raw: string, link: string, pages: { page: number; content: string; model: string }[], overwritePath?: string, embed?: boolean, range?: { from: number; to: number }, knownBody?: string) => Promise<WriteResult>;
  /** Modus eines neuen Laufs; eine Karte behält den Modus, in dem sie entstand. */
  getMode: () => ViewMode;
  setMode: (m: ViewMode) => void;
  describeStream: (sourcePath: string, item: ImgItem, onContent: (t: string) => void, onReasoning: (t: string) => void, signal: AbortSignal, onContentReset?: () => void, hint?: string) => Promise<{ raw: string; reasoning: string; model: string; finishReason?: string }>;
  refine: (base: string, steps: { feedback: string; text: string }[], feedback: string, onContent: (t: string) => void, onReasoning: (t: string) => void, signal: AbortSignal, onContentReset?: () => void) => Promise<{ content: string; reasoning: string; model: string }>;
  getTaxonomy: () => string[];
  writeDescriptions: (sourcePath: string, entries: { item: ImgItem; category: string | null; tags: string[]; prose: string; model: string }[]) => Promise<{ path: string | null }[]>;
  /** `reason`: der fertige Satz, warum der gewählte Endpunkt ausfällt. */
  connectionStatus: () => Promise<{ ok: boolean; endpoint: string | null; reason?: string }>;
  /** Läuft ein Lauf dieser Art über einen Endpunkt (nicht über den Apple-Kurzbefehl)? Nur dann hält ein unerreichbarer Endpunkt die Warteschlange an. */
  usesEndpoint: (item: ImgItem, mode: ViewMode) => boolean;
  llm: LlmConnection;
  getModel: () => string;
  listPresets: () => { id: string; label: string }[];
  getPreset: () => string;
  setPreset: (id: string) => void;
  thinkingState: () => { family: FamilyId | null; backend?: BackendId | undefined; level: ThinkingLevel; onLevel: ThinkingLevel };
  setThinkingLevel: (l: ThinkingLevel) => Promise<void>;
  openPath: (p: string) => void;
}

export interface ImgDeskOptions {
  plugin: Plugin;
  deps: ImgToMdViewDeps;
  /** Öffnet das Fenster (Klick auf den Eintrag der Statusleiste). */
  open(): void;
  /** Der Schalter „Statusleiste“. */
  statusBar(): boolean;
  /** Stände dieser Datei (ohne Pfad: den nimmt der Rahmen vom Ziel). */
  snapshots?: Omit<SnapshotBrowserOptions, "pluginId" | "path" | "onRestored">;
  openSettings(): void;
  /** Auftrags-Verlauf (Kit `prompt-history`). `ImgRound` trägt die Karte ihres Bildes, deshalb gibt es keine Aktion „Ergebnis als Ausgangslage“. */
  history?: PromptHistory<ImgRound>;
}

const NEW_TARGET: Target = { kind: "new" };


export class ImgDesk {
  readonly panelHost: PromptPanelHost<ImgSession>;
  /** Bilder der Notiz, auf der die Sitzung steht, und ihre Auswahl. */
  readonly list = new ImgToMdState();
  /** Warum eine Karte ohne Ergebnis blieb. */
  readonly errors = new Map<number, string>();
  /** Meldung zum Modell nach einem Lauf bzw. zum Verbindungsstatus. */
  modelNote = "";
  private listedPath: string | null = null;
  private scanSeq = 0;
  private nextId = 1;
  private readonly cardOf = new WeakMap<Target, number>();
  private next: ImgSession | null = null;
  private after: (() => Promise<void>) | null = null;
  /** Was diese Sitzung in eine Notiz geschrieben hat, darf sie ohne Rückfrage neu fassen (bis die Notiz von Hand geändert wurde). */
  private readonly sessionOwned = new Map<string, string>();
  private lastModel = "";
  private readonly changes = createSignal({ onListenerError: (e) => { console.error("image-to-markdown: a desk subscriber failed", e); } });
  private disposed = false;

  constructor(private readonly o: ImgDeskOptions) {
    const inner = createPromptPanelHost<ImgSession>(
      {
        plugin: o.plugin,
        name: t("view.title"),
        open: () => { o.open(); },
        statusBar: () => o.statusBar(),
        unapplied: (s) => (hasUnwritten(s) ? 1 : 0),
        lang: this.uiLang(),
        strings: this.hostStrings(),
        fresh: (target) => this.fresh(target),
        run: o.history ? o.history.wrapRun<ImgSession>((call) => this.run(call)) : (call) => this.run(call),
        model: () => o.deps.llm.source().model,
      },
      emptySession(NEW_TARGET),
    );
    // Der Desk abonniert den Halter nicht selbst: jedes Abo zählt dort als offenes Fenster (Statusleiste, Meldung am Laufende). Er hängt sich deshalb an die Aufrufe, die der Rahmen über diese Hülle macht.
    this.panelHost = {
      ...inner,
      start: (instruction, exec) => this.watch(inner.start(instruction, exec)),
      enqueue: (targets, options) => this.watch(inner.enqueue(targets, options)),
      startNew: () => this.follow(inner.startNew()),
      discard: () => this.follow(inner.discard()),
      abortCurrent: () => { inner.abortCurrent(); this.dropForeign(); },
      abortAll: () => { inner.abortAll(); this.dropForeign(); },
      accept: async (write) => {
        // `ran`: nur der Aufruf, dessen Schreiben wirklich lief, räumt auf; ein abgewiesener zweiter Aufruf fasst `next`/`after` des ersten nicht an.
        let ran = false;
        const out = await inner.accept(async (s) => {
          ran = true;
          this.forget();
          const result = await write(s);
          if (!result.ok) this.next = null;
          return result;
        });
        if (!ran) return out;
        const after = this.after;
        this.after = null;
        if (out) await after?.();
        this.changed();
        return out;
      },
    };
    o.plugin.registerEvent(o.plugin.app.vault.on("rename", (file, oldPath: string) => { this.followRename(oldPath, file.path); }));
  }

  /** Endet ein Lauf ohne eine Runde, übernimmt der Halter das vorgemerkte Ziel samt den Karten der alten Notiz. Sie gehören nicht dorthin und gehen (wie beim Notizwechsel ohne Lauf). */
  private dropForeign(): void {
    if (this.disposed || this.panelHost.busy()) return;
    const path = this.sourcePath();
    if (this.session().cards.some((c) => c.source !== path)) this.panelHost.discard();
  }

  /** Umbenennen oder Verschieben (auch eines Ordners darüber) zieht jeden gemerkten Pfad nach. Bewusst an den bestehenden Objekten: ein laufender Lauf hält die Sitzung seines Starts und gäbe ersetzte
   *  Objekte mit dem alten Pfad zurück. */
  private followRename(oldPath: string, newPath: string): void {
    if (this.disposed) return;
    const moved = (p: string): string => (p === oldPath ? newPath : p.startsWith(`${oldPath}/`) ? newPath + p.slice(oldPath.length) : p);
    for (const [path, body] of [...this.sessionOwned]) {
      if (moved(path) === path) continue;
      this.sessionOwned.delete(path);
      this.sessionOwned.set(moved(path), body);
    }
    let hit = false;
    for (const c of this.session().cards) {
      const before = [c.source, c.writtenPath, c.item.existingTranscriptPath];
      c.source = moved(c.source);
      if (c.writtenPath !== undefined) c.writtenPath = moved(c.writtenPath);
      if (c.item.existingTranscriptPath) c.item.existingTranscriptPath = moved(c.item.existingTranscriptPath);
      hit ||= before[0] !== c.source || before[1] !== c.writtenPath || before[2] !== c.item.existingTranscriptPath;
    }
    const target = this.session().target;
    const offered = this.panelHost.offered();
    const listed = this.sourcePath();
    for (const x of [target, offered]) {
      if (x?.kind !== "file" || moved(x.path) === x.path) continue;
      const path = moved(x.path);
      Object.assign(x, { path, label: baseName(path) });
      hit = true;
    }
    if (!hit) return;
    // Dasselbe Angebot noch einmal: der Rahmen zeichnet den Kopf mit dem neuen Namen, am Ziel ändert sich nichts.
    this.panelHost.offer(offered ?? target);
    if (listed !== this.sourcePath()) void this.syncList();
    this.changed();
  }

  private watch(started: boolean): boolean {
    if (!started) return started;
    const chosenAtStart = this.deps.getModel();
    void this.panelHost.settled().then(() => this.afterRun(chosenAtStart));
    return started;
  }

  private follow(done: boolean): boolean {
    if (done) void this.syncList();
    return done;
  }

  private get deps(): ImgToMdViewDeps {
    return this.o.deps;
  }

  private get app(): App {
    return this.o.plugin.app;
  }

  private uiLang(): "en" | "de" {
    return getLang() === "de" ? "de" : "en";
  }

  private hostStrings(): Partial<PromptPanelStrings> {
    // Kopfzeile nur mit dem Namen der Notiz: das Kit-„Edit: …“ behauptet eine Bearbeitung, die eine Transkription nicht ist.
    return { instructionOptional: t("view.instructionHint"), targetEdit: (label) => label };
  }

  session(): ImgSession {
    return this.panelHost.session();
  }

  onChange(listener: () => void): () => void {
    return this.changes.on(listener);
  }

  private changed(): void {
    this.changes.emit();
  }

  destroy(): void {
    this.disposed = true;
    this.changes.clear();
    this.panelHost.destroy();
  }

  // ── Ziel und Liste ─────────────────────────────────────────────────────────

  private targetFor(path: string): Target {
    return { kind: "file", path, label: baseName(path) };
  }

  /** Die Notiz, auf der die Sitzung steht. */
  sourcePath(): string | null {
    const target = this.session().target;
    return target.kind === "file" ? target.path : null;
  }

  /** Die aktive Notiz hat gewechselt (`null`: der Klick traf kein Blatt mit Datei, dann bleibt alles stehen). Ohne ungeschriebenes Ergebnis zieht das Fenster mit; sonst bleibt es auf der alten Notiz
   *  („festgehalten“), bis geschrieben oder verworfen ist. */
  async offer(path: string | null): Promise<void> {
    if (path === null) return;
    const target = this.targetFor(path);
    if (!sameTarget(this.session().target, target)) {
      const free = !this.panelHost.busy() && !hasUnwritten(this.session());
      this.panelHost.offer(target);
      // Alles geschrieben oder gescheitert: die Karten der alten Notiz gehen, die neue kommt.
      if (free && this.session().cards.length > 0) this.panelHost.discard();
    }
    await this.syncList();
  }

  /** Das Fenster wird (neu) geöffnet: die Liste kommt frisch aus der Notiz. */
  async reopen(path: string | null): Promise<void> {
    this.listedPath = null;
    await this.offer(path);
    await this.syncList();
  }

  /** Die Liste folgt dem Ziel der Sitzung (nach Verwerfen, Neu und Notizwechsel). */
  async syncList(): Promise<void> {
    if (this.disposed) return;
    if (this.session().target.kind === "new") {
      const active = this.deps.getActivePath();
      if (active !== null && this.session().cards.length === 0 && !this.panelHost.busy()) this.panelHost.offer(this.targetFor(active));
    }
    if (this.sourcePath() !== this.listedPath) await this.rescan();
  }

  /** Scannt die Notiz der Sitzung neu; eine überholte Antwort wird verworfen. */
  async rescan(): Promise<void> {
    const path = this.sourcePath();
    const seq = ++this.scanSeq;
    this.listedPath = path;
    const items = path === null ? [] : await this.deps.scan(path);
    if (seq !== this.scanSeq || this.disposed) return;
    this.list.setItems(items);
    this.changed();
  }

  // ── Läufe ──────────────────────────────────────────────────────────────────

  /** Die Runde, die ein „Senden“ nachbessern würde; `null`: Senden startet einen Lauf über die Auswahl. */
  refinable(s: ImgSession = this.session()): number | null {
    return canRefineRound(s, s.rounds.active) ? s.rounds.active : null;
  }

  /** Legt die Karten der Auswahl in die Sitzung und gibt ihre Ziele für die Warteschlange. Leer: nichts gewählt oder das Fenster ist besetzt. */
  prepareBatch(): Target[] {
    if (this.panelHost.busy() || this.sourcePath() === null) return [];
    const units = cardUnits(this.list.selectedItems());
    if (units.length === 0) return [];
    const mode = this.deps.getMode() === "describe" ? "description" : "transcript";
    const { session, ids } = addBatch(this.session(), units, mode, this.nextId);
    this.nextId += units.length;
    this.lastModel = "";
    if (!this.panelHost.setSession(session)) return [];
    return ids.map((id) => this.queueTarget(id));
  }

  private queueTarget(cardId: number): Target {
    const target: Target = { kind: "file", path: `card-${String(cardId)}`, label: this.cardLabel(cardId) };
    this.cardOf.set(target, cardId);
    return target;
  }

  /** Startet einen Lauf über die Auswahl (Knopf neben der Liste, wenn „Senden“ gerade nachbessert). `false`: nichts gestartet. */
  startBatch(): boolean {
    const targets = this.prepareBatch();
    return targets.length > 0 && this.panelHost.enqueue(targets);
  }

  /** Karten ohne Ergebnis noch einmal laufen lassen. */
  retry(ids: number[]): boolean {
    if (this.panelHost.busy()) return false;
    const open = ids.filter((id) => { const c = cardById(this.session(), id); return c !== undefined && c.source === this.sourcePath() && cardStatus(this.session(), c) === "open"; });
    if (open.length === 0) return false;
    for (const id of open) this.errors.delete(id);
    return this.panelHost.enqueue(open.map((id) => this.queueTarget(id)));
  }

  failedIds(): number[] {
    const waiting = this.waitingIds();
    return this.session().cards.filter((c) => cardStatus(this.session(), c) === "open" && !waiting.has(c.id)).map((c) => c.id);
  }

  /** Karten, die in der Warteschlange warten oder laufen. */
  waitingIds(): Set<number> {
    const out = new Set<number>();
    for (const e of this.panelHost.queue()) {
      const id = this.cardOf.get(e.target);
      if (id !== undefined && (e.state === "waiting" || e.state === "running")) out.add(id);
    }
    return out;
  }

  cardIdOf(target: Target): number | undefined {
    return this.cardOf.get(target);
  }

  cardLabel(cardId: number): string {
    const c = cardById(this.session(), cardId);
    if (!c) return "";
    const name = baseName(c.item.link);
    return c.page === undefined ? t("view.cardHead", c.index, c.total, name) : t("view.cardHeadPage", name, c.page, c.total);
  }

  private async run(call: HostRunCall<ImgSession>): Promise<HostRunResult<ImgSession>> {
    if (call.queued) {
      const id = this.cardOf.get(call.queued.target);
      const card = id === undefined ? undefined : cardById(call.session, id);
      if (!card) return { ok: false, kind: "error", message: t("view.error") };
      return this.runCard(call, card);
    }
    return this.runRefine(call);
  }

  private async runCard(call: HostRunCall<ImgSession>, card: ImgCardState): Promise<HostRunResult<ImgSession>> {
    const { io, signal, instruction } = call;
    if (!card.source) return { ok: false, kind: "error", message: t("notice.noActiveNote") };
    this.errors.delete(card.id);
    const mode: ViewMode = card.mode === "description" ? "describe" : "transcribe";
    io.start();
    try {
      let result: ImgResult;
      if (card.mode === "description") {
        const r = await this.deps.describeStream(card.source, card.item, (x) => io.onToken(x), (x) => io.onReasoning(x), signal, () => io.onContentReset(), instruction);
        const parsed = parseDescription(r.raw, this.deps.getTaxonomy());
        result = { text: parsed.prose, reasoning: r.reasoning, model: r.model, truncated: isTruncated(r.finishReason), category: parsed.category, tags: parsed.tags };
      } else {
        const r = await this.deps.transcribeStream(card.source, card.item, (x) => io.onToken(x), (x) => io.onReasoning(x), signal, card.page, () => io.onContentReset(), instruction);
        result = { text: r.content, reasoning: r.reasoning, model: r.model, truncated: isTruncated(r.finishReason) };
      }
      if (signal.aborted) return this.aborted(card.id);
      if (!result.text.trim()) return this.failed(card.id, t(result.truncated ? "core.truncatedEmpty" : "core.emptyTranscript"));
      if (result.model) this.lastModel = result.model;
      return { ok: true, session: pushResult(call.session, card.id, result), message: result.truncated ? t("core.truncated") : t("view.cardDone", this.cardLabel(card.id)) };
    } catch (e) {
      if (signal.aborted) return this.aborted(card.id);
      const message = errorMessage(e);
      this.errors.set(card.id, message);
      if (this.deps.usesEndpoint(card.item, mode) && !(await this.deps.connectionStatus().catch(() => ({ ok: false }))).ok) return { ok: false, kind: "no-endpoint", detail: message };
      return { ok: false, kind: "error", message };
    }
  }

  private aborted(cardId: number): HostRunResult<ImgSession> {
    this.errors.set(cardId, t("view.aborted"));
    return { ok: false, kind: "aborted" };
  }

  private failed(cardId: number, message: string): HostRunResult<ImgSession> {
    this.errors.set(cardId, message);
    return { ok: false, kind: "error", message };
  }

  private async runRefine(call: HostRunCall<ImgSession>): Promise<HostRunResult<ImgSession>> {
    const { io, signal, session } = call;
    const index = this.refinable(session);
    const round = index === null ? undefined : session.rounds.rounds[index];
    if (index === null || round === undefined) return { ok: false, kind: "error", message: t("view.nothingToRun") };
    const feedback = call.instruction.trim();
    if (!feedback) return { ok: false, kind: "error", message: t("view.refineNeedText") };
    const { base, steps } = refineChain(session, index);
    io.start();
    try {
      const r = await this.deps.refine(base, steps, feedback, (x) => io.onToken(x), (x) => io.onReasoning(x), signal, () => io.onContentReset());
      if (signal.aborted) return { ok: false, kind: "aborted" };
      if (!r.content.trim()) return { ok: false, kind: "error", message: t("view.refineEmpty") };
      if (r.model) this.lastModel = r.model;
      return { ok: true, session: pushResult(session, round.cardId, { text: r.content, reasoning: r.reasoning, model: r.model, truncated: false }, { feedback, basedOn: index }), message: t("view.cardDone", this.cardLabel(round.cardId)) };
    } catch (e) {
      if (signal.aborted) return { ok: false, kind: "aborted" };
      return { ok: false, kind: "error", message: errorMessage(e) };
    }
  }

  /** Nach dem Ende eines Laufs (der ganzen Warteschlange): das real verwendete Modell nachziehen. Bei einer konkreten Wahl folgt sie dem Server (LM Studio ignoriert das model-Feld); „Automatisch“ bleibt.
   *  Eine seit dem Start geänderte Wahl (von Hand oder aus neu eingelesenen Einstellungen) ist jünger als der Lauf und bleibt stehen. */
  private async afterRun(chosenAtStart: string): Promise<void> {
    if (this.disposed || this.panelHost.running()) return;
    this.dropForeign();
    const actual = this.lastModel;
    this.lastModel = "";
    const chosen = this.deps.getModel();
    if (actual && chosen === "") this.modelNote = t("view.modelRan", actual);
    else if (actual && actual !== chosen && chosen === chosenAtStart) {
      try {
        await this.deps.llm.setModel(actual);
        if (this.deps.getModel() === actual) this.modelNote = t("view.modelChanged", actual);
      } catch (e) {
        this.modelNote = t("view.modelError", errorMessage(e));
      }
      this.onModelChanged?.();
    }
    this.changed();
  }

  /** Die offene Ansicht lädt ihre Modellzeile neu. */
  onModelChanged: (() => void) | null = null;

  // ── Schreiben ──────────────────────────────────────────────────────────────

  private forget(): void {
    this.next = null;
    this.after = null;
  }

  /** `fresh` des Halters: nach einem Schreiben die fortgeschriebene Sitzung, sonst leer auf dem angebotenen Ziel. */
  private fresh(target: Target): ImgSession {
    const carried = this.next;
    this.next = null;
    if (carried === null) return emptySession(target);
    if (!sameTarget(target, carried.target)) {
      const later = this.after;
      this.after = async () => { await later?.(); await this.offer(target.kind === "file" ? target.path : null); };
    }
    return carried;
  }

  /** Die Schreibwege der Fußzeile: die gewählte Karte anlegen bzw. aktualisieren (oder als Beschreibung speichern) und alle offenen Ergebnisse anwenden. */
  ways(s: ImgSession): PromptPanelAnyWay<ImgSession>[] {
    const round = activeRound(s.rounds);
    if (round === null) return [];
    const card = cardById(s, round.cardId);
    if (!card) return [];
    const written = (x: ImgSession): string | null => {
      const r = activeRound(x.rounds);
      const c = r === null ? undefined : cardById(x, r.cardId);
      return c !== undefined && cardStatus(x, c) === "written" ? t("view.alreadyWritten", c.writtenPath ?? "") : null;
    };
    const description = card.mode === "description";
    const label = description ? t("view.saveDescription") : card.item.existingTranscriptPath ? t("view.updateNote") : t("view.createNote");
    return [
      { id: description ? "save-description" : "write", label, blockedReason: written, apply: () => this.writeActive() },
      { id: "apply-all", label: t("view.applyLatest"), blockedReason: (x) => (hasUnwritten(x) ? null : t("view.nothingOpen")), apply: () => this.writeAll() },
    ];
  }

  async writeActive(): Promise<PromptPanelApplyResult | void> {
    const round = activeRound(this.session().rounds);
    if (round === null) return;
    return this.writeCards([round.cardId]);
  }

  async writeAll(): Promise<PromptPanelApplyResult | void> {
    return this.writeCards(this.session().cards.map((c) => c.id));
  }

  private async writeCards(wanted: number[]): Promise<PromptPanelApplyResult | void> {
    const revisions: { round: number; feedback: string }[] = [];
    const out = await this.panelHost.accept(async (s) => {
      const path = s.cards.find((c) => wanted.includes(c.id))?.source;
      if (!path) return { ok: false, message: t("notice.noActiveNote") };
      const ids = wanted.filter((id) => cardById(s, id)?.source === path);
      let current = s;
      const created: string[] = [];
      const waiting = new Set<number>();
      const view = (): ReturnType<typeof toImgCards> => toImgCards(current, this.errors, waiting);
      const mark = (cardId: number, notePath: string): void => {
        const round = chosenRound(current, cardId);
        if (round !== null) current = markWritten(current, cardId, round, notePath);
        created.push(notePath);
      };
      try {
        const open = current.cards.filter((c) => ids.includes(c.id) && cardStatus(current, c) === "done");
        const described = open.filter((c) => c.mode === "description");
        if (described.length) {
          const results = await this.deps.writeDescriptions(path, described.map((c) => ({ item: c.item, category: c.category ?? null, tags: c.tags ?? [], prose: textForWrite(current, c.id), model: current.rounds.rounds[chosenRound(current, c.id)!]?.model ?? "" })));
          described.forEach((c, k) => { const r = results[k]; if (r?.path) mark(c.id, r.path); });
        }
        const cards = view();
        const part = partitionDoneCards(cards);
        const idAt = (i: number): number => current.cards[i]?.id ?? -1;   // `view()` bildet die Karten eins zu eins ab
        const images = part.images.filter((x) => ids.includes(idAt(x.cardIndex)));
        if (images.length) {
          const entries = images.map((x) => {
            const op = x.card.item.existingTranscriptPath;
            return { item: x.card.item, content: x.card.text.trim(), model: x.card.model, knownBody: op ? this.sessionOwned.get(op) : undefined, truncated: x.card.truncated, revisable: x.card.mode !== "description" };
          });
          const results = await this.deps.writeTranscripts(path, entries);
          images.forEach((x, k) => {
            const r = results[k];
            if (!r) return;
            const cardId = idAt(x.cardIndex);
            if (r.revise !== undefined) revisions.push({ round: chosenRound(current, cardId)!, feedback: r.revise });
            if (r.path) {
              this.rememberWrite(r.path, r.body ?? x.card.text.trim(), r.partial);
              x.card.item.existingTranscriptPath ??= r.path;
              mark(cardId, r.path);
            }
          });
        }
        // PDF: alle Seiten derselben Quelle gehen in eine Notiz; beim Einzel-Weg die Gruppe der gewählten Seite.
        for (const g of part.pdfs.filter((x) => x.cardIndices.some((i) => ids.includes(idAt(i))))) await this.writePdfGroup(path, g, idAt, mark);
      } catch (e) {
        if (created.length === 0) return { ok: false, message: errorMessage(e) };
        this.next = current;
        this.after = async () => { await this.rescan(); };
        return { ok: true, message: errorMessage(e) };
      }
      const [first, ...more] = created;
      if (first === undefined) return { ok: false, message: t("view.notWritten") };
      this.next = current;
      this.after = async () => { await this.rescan(); };
      return { ok: true, message: more.length === 0 ? t("view.created", first) : t("view.createdMany", created.length) };
    });
    if (out && !this.disposed) this.panelHost.setStatus(out.ok ? "ok" : "warning", out.message);
    await this.revise(revisions);
  }

  /** Eine PDF-Gruppe als zusammengeführte Notiz: gewählter Bereich, sichtbare Platzhalter für gescheiterte Seiten. Karten gelten nur als geschrieben, wenn keine Seite fehlt. */
  private async writePdfGroup(path: string, g: PdfGroup, idAt: (i: number) => number, mark: (cardId: number, path: string) => void): Promise<void> {
    if (g.pending || !g.pages.length) return;
    const op = g.item.existingTranscriptPath;
    const { path: created, body, partial } = await this.deps.writePdf(
      path, g.raw, g.link,
      g.pages.map((p) => ({ page: p.page, content: p.content.trim(), model: p.model })),
      op, g.item.embed, g.range, op ? this.sessionOwned.get(op) : undefined,
    );
    if (!created || body === null) return;
    this.rememberWrite(created, body, partial);
    g.item.existingTranscriptPath ??= created;
    if (!g.failedPages.length) g.cardIndices.forEach((i) => mark(idAt(i), created));
  }

  /** Nach einer Teilübernahme nicht merken: sonst schriebe der nächste Klick das Abgelehnte doch. */
  private rememberWrite(path: string, body: string, partial: boolean | undefined): void {
    if (partial) this.sessionOwned.delete(path); else this.sessionOwned.set(path, body);
  }

  /** „Mit Rückmeldung nachschärfen“ aus dem Prüf-Dialog: je Karte eine neue Runde, nacheinander; geschrieben wird dabei nichts. */
  private async revise(revisions: { round: number; feedback: string }[]): Promise<void> {
    for (const r of revisions) {
      await this.panelHost.settled();
      const s = this.session();
      if (r.round >= s.rounds.rounds.length || !this.panelHost.setSession({ ...s, rounds: { ...s.rounds, active: r.round } })) return;
      if (!this.panelHost.start(r.feedback)) return;
    }
  }

  // ── Fenster ────────────────────────────────────────────────────────────────

  panelDeps(): PromptPanelDeps {
    const d = this.deps;
    return {
      app: this.app,
      lang: this.uiLang(),
      llm: d.llm,
      thinking: {
        family: () => d.thinkingState().family,
        backend: () => d.thinkingState().backend,
        current: () => d.thinkingState().level,
        onLevel: () => d.thinkingState().onLevel,
        setLevel: (l) => d.setThinkingLevel(l),
        levelPicker: () => true,   // Pflichtfeld des Kit-Typs; in der Modellzeile ist die Stufe immer eine Auswahl
      },
      readTargetText: (target) => (target.kind === "file" ? readNoteText(obsidianWritePorts(this.app), target.path).catch(() => null) : Promise.resolve(null)),
      openSettings: () => { this.o.openSettings(); },
      pluginId: this.o.plugin.manifest.id,
      ...(this.o.snapshots === undefined ? {} : { snapshots: this.o.snapshots }),
      accept: {
        app: this.app,
        ports: obsidianWritePorts(this.app),
        lastEditor: () => mainMarkdownView(this.app)?.view ?? null,
        strings: resolveAcceptStrings({ lang: this.uiLang() }),
        readingMode: "refuse",
      },
      ...(this.o.history === undefined ? {} : { history: this.o.history.step }),
      strings: this.hostStrings(),
    };
  }
}
