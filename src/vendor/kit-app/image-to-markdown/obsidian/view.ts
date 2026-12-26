// vendored from obsidian-kit@0.171.2, src/apps/image-to-markdown/obsidian/view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Seitenleiste im Auftrags-Fenster des Kits (`buildPromptPanel`). Der Rahmen trägt Ziel, Modellzeile, Auftragsfeld, „Abbrechen“ und „Alle abbrechen“, Gedankenblock, Kopieren, Runden, Übernehmen,
// Verwerfen, „Stände“ und Schließen; hier steht nur das Eigene: Verbindungsstatus, Preset, Modus, Bild-Auswahl, gescheiterte Karten, Vorschau je Karte und Kategorie/Tags. Ablauf und Sitzung: `./desk`.
import { Component, ItemView, setIcon, type WorkspaceLeaf } from "obsidian";
import { letModEnterThrough } from "../../../kit-obsidian/mod-enter";
import { buildPromptPanel, type PromptPanel, type PromptPanelSlots } from "../../../kit-obsidian/prompt-panel";
import { renderMarkdownGuarded } from "../../../kit-obsidian/dom-guard";
import { buildStatus, paintStatus, type StatusParts } from "../../../kit-obsidian/status-indicator";
import { buildReasoningBlock } from "../../../kit-obsidian/stream-area";
import type { ModelBarThinkingResult } from "../../../kit-obsidian/model-bar";
import { neutralizeModelMarkdown } from "../../../kit/safe-markdown";
import { splitList } from "../../../kit/split-list";
import { activeRound } from "../../../kit/rounds";
import type { HostQueueEntry } from "../../../kit/panel-host";
import { t } from "../../../kit/i18n";
import { baseName } from "../../../kit/rel-path";
import { truncateMiddle } from "../../../kit/text-clip";
import type { ImgItem } from "../core/img-to-md-state";
import { cardById, cardStatus, setCardMeta, type ImgRound, type ImgSession } from "../core/session";
import type { ImgDesk, ImgToMdViewDeps } from "./desk";
import { makeActivatable } from "../../../kit-obsidian/activatable";

export const VIEW_TYPE_IMGMD = "image-to-markdown-view";
export type { ImgToMdViewDeps, ViewMode } from "./desk";


export class ImgToMdView extends ItemView {
  private panel: PromptPanel | null = null;
  private status: StatusParts | null = null;
  private modelStatus: HTMLElement | null = null;
  /** Die zuletzt gemeldete Modell-Liste des Endpunkts. */
  private loadedModels: string[] = [];
  private connection: { ok: boolean; endpoint: string | null; reason?: string } | null = null;
  private offs: (() => void)[] = [];
  /** Besitzer des gerenderten Markdowns der Vorschau. */
  private md: Component | null = null;
  private modelNoteSeen = "";

  constructor(
    leaf: WorkspaceLeaf,
    private readonly deps: ImgToMdViewDeps,
    private readonly desk: ImgDesk,
  ) {
    super(leaf);
  }

  getViewType(): string { return VIEW_TYPE_IMGMD; }
  getDisplayText(): string { return t("view.title"); }
  getIcon(): string { return "scan-text"; }

  async onOpen(): Promise<void> {
    letModEnterThrough(this);
    this.release();
    const root = this.contentEl;
    root.empty();
    root.addClass("img2md-root");
    this.buildStatusRow(root);
    this.modelNoteSeen = this.desk.modelNote;
    this.panel = buildPromptPanel<ImgRound, ImgSession>(root, this.desk.panelHost, this.desk.panelDeps(), this.slots());
    this.offs.push(this.desk.onChange(() => { this.onDeskChange(); }));
    this.offs.push(this.deps.llm.subscribe(() => { this.paintModelStatus(); }));
    await Promise.all([this.refreshStatus(), this.desk.reopen(this.deps.getActivePath())]);
    this.panel?.refreshControls();
  }

  onClose(): Promise<void> {
    // Läuft ein Lauf, läuft er beim Halter weiter; Obsidian wartet in onClose nicht auf eine Rückfrage, sie erreicht den Halter auch nach destroy().
    const panel = this.panel;
    this.panel = null;
    if (panel) {
      void panel.requestClose();
      panel.destroy();
    }
    this.release();
    this.contentEl.empty();
    this.contentEl.removeClass("img2md-root");
    return Promise.resolve();
  }

  private release(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.panel?.destroy();
    this.panel = null;
    this.md?.unload();
    this.md = null;
    this.status = null;
    this.modelStatus = null;
  }

  /** Die aktive Notiz hat gewechselt. */
  async refresh(): Promise<void> {
    await this.desk.offer(this.deps.getActivePath());
    this.panel?.refreshAccept();
  }

  /** Ziel von `registerThinkingCommand`. */
  openHistory(): boolean {
    return this.panel?.openHistory() === true;
  }

  refreshHistory(): void {
    this.panel?.refreshControls();
  }

  thinkingTarget(): { toggleThinking(): Promise<ModelBarThinkingResult> } | null {
    return this.panel;
  }

  /** Modell, Familie oder Denkstufe haben sich außerhalb des Fensters geändert. */
  refreshThinking(): void { this.panel?.refreshModelBar(); }

  /** Der Endpunkt hat gewechselt. */
  reloadModels(): void {
    this.panel?.reloadModels();
    void this.refreshModels();
  }

  private onDeskChange(): void {
    if (this.desk.modelNote !== this.modelNoteSeen) {
      this.modelNoteSeen = this.desk.modelNote;
      this.reloadModels();
      this.paintConnection();
    }
    this.panel?.refreshControls();
  }

  // ── Verbindung ─────────────────────────────────────────────────────────────

  private buildStatusRow(root: HTMLElement): void {
    const row = root.createDiv({ cls: "img2md-status-row" });
    const status = buildStatus(row, "img2md-status");
    status.iconEl.addClass("img2md-status-icon");
    status.labelEl.addClass("img2md-status-label");
    this.status = status;
    this.modelStatus = row.createSpan({ cls: "img2md-model-status", attr: { role: "img" } });
    // Die Zeile ist selbst der Knopf zum Neuprüfen: Name und Tooltip sagen es, die Tastatur erreicht sie.
    status.statusEl.setAttribute("role", "button");
    status.statusEl.setAttribute("tabindex", "0");
    status.statusEl.setAttribute("title", t("view.recheck"));
    status.statusEl.addEventListener("click", () => void this.refreshStatus());
    status.statusEl.addEventListener("keydown", (ev: KeyboardEvent) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); void this.refreshStatus(); } });
  }

  async refreshStatus(): Promise<void> {
    this.connection = null;
    this.desk.modelNote = "";
    this.modelNoteSeen = "";
    this.paintConnection();
    this.connection = await this.deps.connectionStatus();
    this.paintConnection();
    await this.refreshModels();
  }

  private async refreshModels(): Promise<void> {
    this.loadedModels = (await this.deps.llm.models().catch(() => ({ models: [] as string[] }))).models;
    this.paintModelStatus();
  }

  /** Ist das gewählte Modell in der Liste des Endpunkts? Die Form (circle-check / circle-slash) trägt die Aussage, die Farbe ist der zweite Kanal. */
  private paintModelStatus(): void {
    const el = this.modelStatus;
    if (!el) return;
    const cur = this.deps.llm.modelInUse();
    const loaded = !!cur && this.loadedModels.includes(cur);
    el.empty();
    el.toggleClass("is-loaded", loaded);
    setIcon(el, loaded ? "circle-check" : "circle-slash");
    const label = t(loaded ? "view.modelLoaded" : "view.modelNotLoaded");
    el.setAttribute("title", label);
    el.setAttribute("aria-label", label);
  }

  /** Verbindungsstatus per Symbol-FORM und Text (WCAG 1.4.1); eine Meldung zum Modell nach einem Lauf geht vor. */
  private paintConnection(): void {
    const status = this.status;
    if (!status) return;
    const c = this.connection;
    if (this.desk.modelNote) paintStatus(status, "ok", this.desk.modelNote);
    else if (c === null) paintStatus(status, "checking", t("view.checking"));
    else if (c.ok) paintStatus(status, "ok", c.endpoint ? t("view.connectedVia", c.endpoint) : t("view.connected"));
    else paintStatus(status, "error", c.reason ?? t("view.offline"));
    // Der Kit-Baustein setzt `aria-label` auf den Text; diese Zeile ist aber der Knopf zum Neuprüfen.
    status.statusEl.setAttribute("aria-label", t("view.recheck"));
  }

  // ── Slots ──────────────────────────────────────────────────────────────────

  private slots(): PromptPanelSlots<ImgRound, ImgSession> {
    const desk = this.desk;
    return {
      renderPreview: (host, round) => { this.renderPreview(host, round); },
      renderChanges: () => {},
      roundLabel: (round) => (round.feedback ? t("view.refineRound", desk.cardLabel(round.cardId), round.feedback) : desk.cardLabel(round.cardId)),
      roundMeta: (round) => round.model,
      roundText: (round) => round.text,
      quality: () => ({ measured: true, text: "" }),
      acceptWays: (s) => desk.ways(s),
      sendLabel: (s) => (desk.refinable(s) !== null ? t("view.refine") : t(this.deps.getMode() === "describe" ? "view.describe" : "view.transcribe")),
      instructionOptional: true,
      queueTargets: (s) => (desk.refinable(s) === null ? desk.prepareBatch() : []),
      renderQueue: (host, items) => { this.renderQueue(host, items); },
      renderControls: (host) => { this.renderControls(host); },
      renderEditor: (host, round, _s, ctx) => { this.renderCategory(host, round, ctx); },
      editorKey: (s) => { const r = activeRound(s.rounds); return r === null ? "" : `${String(r.cardId)}:${cardById(s, r.cardId)?.mode ?? ""}`; },
    };
  }

  /** Station 3: Preset, Modus, Bild-Auswahl, und was neben „Senden“ nötig ist (neuer Lauf, während nachgebessert wird; gescheiterte Karten). */
  private renderControls(host: HTMLElement): void {
    const presetRow = host.createDiv({ cls: "img2md-preset-row" });
    const preset = presetRow.createEl("select", { cls: "img2md-preset dropdown" });
    preset.setAttribute("aria-label", t("view.preset"));
    for (const p of this.deps.listPresets()) { const o = preset.createEl("option", { text: p.label }); o.value = p.id; }
    preset.value = this.deps.getPreset();
    preset.addEventListener("change", () => this.deps.setPreset(preset.value));
    const modeRow = host.createDiv({ cls: "img2md-mode-row" });
    for (const mode of ["transcribe", "describe"] as const) {
      const on = this.deps.getMode() === mode;
      const b = modeRow.createEl("button", { cls: on ? "img2md-mode-btn is-active" : "img2md-mode-btn", text: t(mode === "describe" ? "view.modeDescribe" : "view.modeTranscribe"), attr: { type: "button", "aria-pressed": String(on) } });
      b.addEventListener("click", () => {
        if (this.desk.panelHost.busy() || this.deps.getMode() === mode) return;
        this.deps.setMode(mode);
        this.panel?.refreshModelBar();   // liest auch die Beschriftung von „Senden“ neu
        this.panel?.refreshControls();
      });
    }
    this.renderList(host);
    this.renderOpenCards(host);
  }

  private renderList(host: HTMLElement): void {
    const list = this.desk.list;
    if (list.items.length) {
      const head = host.createDiv({ cls: "img2md-head" });
      const toggle = head.createEl("button", { cls: "img2md-toggle", text: t(list.allSelected() ? "view.deselectAll" : "view.selectAll"), attr: { type: "button" } });
      toggle.addEventListener("click", () => { list.toggleAll(); this.panel?.refreshControls(); });
      if (this.desk.refinable() !== null) {
        const batch = head.createEl("button", { cls: "img2md-batch", text: t(this.deps.getMode() === "describe" ? "view.describeSelection" : "view.transcribeSelection"), attr: { type: "button" } });
        batch.addEventListener("click", () => { this.desk.startBatch(); });
      }
    }
    const el = host.createDiv({ cls: "img2md-list" });
    if (!list.items.length) { el.createDiv({ cls: "img2md-empty", text: t("view.noImages") }); return; }
    for (const item of list.items) this.renderItem(el, item);
  }

  private renderItem(el: HTMLElement, item: ImgItem): void {
    const list = this.desk.list;
    const row = el.createDiv({ cls: "img2md-item" });
    const cb = row.createEl("input", { cls: "img2md-check" });
    cb.type = "checkbox";
    cb.checked = list.isSelected(item.link);
    cb.disabled = !item.supported;
    cb.setAttribute("aria-label", baseName(item.link));
    cb.addEventListener("change", () => { list.toggle(item.link); this.panel?.refreshControls(); });
    if (item.kind === "pdf") {
      const r = item.range ?? { from: 1, to: item.pageCount ?? 1 };
      const max = item.pageCount ?? 1;
      const name = row.createSpan({ cls: "img2md-name", text: baseName(item.link) });
      name.setAttribute("title", t("view.pdfPages", baseName(item.link), max));
      const range = row.createSpan({ cls: "img2md-pdf-range" });
      range.createSpan({ cls: "img2md-pdf-lbl", text: t("view.pdfRangePrefix") });
      const from = range.createEl("input", { cls: "img2md-pdf-from" }); from.type = "number"; from.value = String(r.from);
      from.setAttribute("min", "1"); from.setAttribute("max", String(max)); from.setAttribute("aria-label", t("view.pdfRangeFrom"));
      range.createSpan({ cls: "img2md-pdf-lbl", text: t("view.pdfRangeMid") });
      const to = range.createEl("input", { cls: "img2md-pdf-to" }); to.type = "number"; to.value = String(r.to);
      to.setAttribute("min", "1"); to.setAttribute("max", String(max)); to.setAttribute("aria-label", t("view.pdfRangeTo"));
      const clamp = (): void => {
        const f = Math.max(1, Math.min(max, Math.floor(Number(from.value) || 1)));
        const tt = Math.max(f, Math.min(max, Math.floor(Number(to.value) || max)));
        item.range = { from: f, to: tt }; from.value = String(f); to.value = String(tt);
      };
      from.addEventListener("change", clamp); to.addEventListener("change", clamp);
      // Beschreiben schickt nur ein Bild je Quelle (`describeStream`): bei mehreren Seiten wird das gesagt.
      if (this.deps.getMode() === "describe" && max > 1) row.createSpan({ cls: "img2md-pdf-lbl", text: t("view.pdfDescribeFirstPage") });
    } else {
      row.createSpan({ cls: "img2md-name", text: item.supported ? baseName(item.link) : t("view.unsupportedSuffix", baseName(item.link)) });
    }
    if (item.selfSource) row.createSpan({ cls: "img2md-linked", text: t("view.thisFile") });
    else if (item.embed === false) row.createSpan({ cls: "img2md-linked", text: t("view.linked") });
    // Eigene Achse je Modus: Transkript und Beschreibung gibt es unabhängig voneinander.
    const existing = this.deps.getMode() === "describe" ? item.existingDescriptionPath : item.existingTranscriptPath;
    if (existing) {
      row.createSpan({ cls: "img2md-exists", text: t(this.deps.getMode() === "describe" ? "view.descriptionExists" : "view.transcriptExists") });
      const open = row.createEl("a", { cls: "img2md-exists-open", text: t("view.open") });
      makeActivatable(open, () => this.deps.openPath(existing), { role: "link" });
      if (this.deps.getMode() !== "describe") row.setAttribute("title", t("view.overwriteHint"));
    }
  }

  /** Karten ohne Ergebnis (gescheitert oder abgebrochen), je mit „erneut“. */
  private renderOpenCards(host: HTMLElement): void {
    const ids = this.desk.failedIds();
    if (!ids.length) return;
    const box = host.createDiv({ cls: "img2md-failed" });
    for (const id of ids) {
      const line = box.createDiv({ cls: "img2md-error" });
      line.createSpan({ cls: "img2md-error-msg", text: `${truncateMiddle(this.desk.cardLabel(id), 40)}: ${this.desk.errors.get(id) ?? t("view.aborted")}` });
      const retry = line.createEl("button", { cls: "img2md-retry clickable-icon", attr: { type: "button", "aria-label": t("view.retry"), title: t("view.retry") } });
      setIcon(retry, "refresh-cw");
      retry.addEventListener("click", () => { this.desk.retry([id]); });
    }
    if (ids.length > 1) {
      const all = box.createEl("button", { cls: "img2md-retry-all", text: t("view.retryAllFailed"), attr: { type: "button" } });
      all.addEventListener("click", () => { this.desk.retry(this.desk.failedIds()); });
    }
  }

  /** Station 3 im Lauf: der Stand je Karte. */
  private renderQueue(host: HTMLElement, items: readonly HostQueueEntry[]): void {
    const box = host.createDiv({ cls: "img2md-queue" });
    for (const item of items) {
      const row = box.createDiv({ cls: `img2md-queue-item is-${item.state}` });
      const icon = row.createSpan({ cls: "img2md-queue-icon" });
      setIcon(icon, item.state === "done" ? "circle-check" : item.state === "running" ? "loader" : item.state === "waiting" ? "clock" : "circle-x");
      row.createSpan({ cls: "img2md-queue-label", text: item.target.kind === "file" ? item.target.label : "" });
      row.createSpan({ cls: "img2md-queue-state", text: t(`view.queue.${item.state}`) });
      if (item.state === "error" && item.message) row.createDiv({ cls: "img2md-error-msg", text: item.message });
    }
  }

  /** Station 5: die gewählte Runde mit Kopf, Abschneide-Hinweis, Denkprozess (zu, mit Kopieren), Markdown und „angelegt“. */
  private renderPreview(host: HTMLElement, round: ImgRound | null): void {
    this.md?.unload();
    this.md = null;
    if (round === null) return;
    const s = this.desk.session();
    const card = cardById(s, round.cardId);
    const el = host.createDiv({ cls: "img2md-card" });
    el.createDiv({ cls: "img2md-card-head", text: this.desk.cardLabel(round.cardId) });
    if (round.truncated) {
      const warn = el.createDiv({ cls: "img2md-truncated" });
      setIcon(warn.createSpan({ cls: "img2md-truncated-icon" }), "alert-triangle");
      warn.createSpan({ cls: "img2md-truncated-msg", text: t("core.truncated") });
    }
    if (round.reasoning.trim()) {
      buildReasoningBlock(el, { text: round.reasoning, strings: { summary: t("view.thoughts"), copyReasoning: t("view.copyReasoning"), copiedReasoning: t("notice.copied") } });
    }
    const text = el.createDiv({ cls: "img2md-text" });
    const owner = new Component();
    owner.load();
    this.md = owner;
    // Modell-Text: erst neutralisieren (keine Bilder, keine Codeblock-Prozessoren), dann mit DOM-Wächter rendern; scheitert der Renderer, bleibt der Rohtext.
    void renderMarkdownGuarded(this.app, neutralizeModelMarkdown(round.text), text, "", owner).catch(() => { text.empty(); text.addClass("is-raw"); text.setText(round.text); });
    if (card && cardStatus(s, card) === "written" && card.writtenPath) {
      const path = card.writtenPath;
      const w = el.createEl("button", { cls: "img2md-written", text: t("view.created", path), attr: { type: "button" } });
      w.addEventListener("click", () => this.deps.openPath(path));
    }
  }

  /** Beschreibungen: Kategorie (Vorschläge aus der Taxonomie, frei überschreibbar) und Tags, vor dem Speichern änderbar. */
  private renderCategory(host: HTMLElement, round: ImgRound | null, ctx: { session(): ImgSession; setSession(s: ImgSession): void }): void {
    if (round === null) return;
    const card = cardById(ctx.session(), round.cardId);
    if (!card || card.mode !== "description") return;
    const row = host.createDiv({ cls: "img2md-cat-row" });
    const dlId = `img2md-cat-dl-${String(card.id)}`;
    const input = row.createEl("input", { cls: "img2md-category", attr: { list: dlId, "aria-label": t("view.category") } });
    input.type = "text";
    const datalist = row.createEl("datalist", { cls: "img2md-category-list", attr: { id: dlId } });
    for (const cat of this.deps.getTaxonomy()) { const o = datalist.createEl("option", { text: cat }); o.value = cat; }
    input.value = card.category ?? "";
    input.addEventListener("change", () => ctx.setSession(setCardMeta(ctx.session(), card.id, { category: input.value.trim() || null })));
    const tags = row.createEl("input", { cls: "img2md-tags", attr: { "aria-label": t("view.tags") } });
    tags.type = "text";
    tags.value = (card.tags ?? []).join(", ");
    tags.addEventListener("change", () => ctx.setSession(setCardMeta(ctx.session(), card.id, { tags: splitList(tags.value) })));
  }
}
