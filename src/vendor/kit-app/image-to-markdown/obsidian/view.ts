// vendored from obsidian-kit@0.131.0, src/apps/image-to-markdown/obsidian/view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { ItemView, WorkspaceLeaf, setIcon } from "obsidian";
import { neutralizeModelMarkdown } from "../../../kit/safe-markdown";
import { splitList } from "../../../kit/split-list";
import { renderMarkdownGuarded } from "../../../kit-obsidian/dom-guard";
import type { WriteResult } from "../core/img-to-md";
import { ImgToMdState, ImgItem, PdfGroup, partitionDoneCards, actualModel, canRefine, refineRequest } from "../core/img-to-md-state";
import { truncateMiddle } from "../core/img-to-md";
import { getLang, t } from "../../../kit/i18n";
import { thinkingLevelTexts, thinkingOffTexts } from "../../../kit-obsidian/thinking-control";
import { buildModelBar, type ModelBar, type ModelBarConnection } from "../../../kit-obsidian/model-bar";
import { buildStatus, paintStatus, type StatusParts } from "../../../kit-obsidian/status-indicator";
import type { BackendId, FamilyId, ThinkingLevel } from "../../../kit/sampling-profiles";
import { CardCache } from "../core/card-cache";
import { parseDescription } from "../core/describe";
import { errorMessage } from "../../../kit/error-message";

export const VIEW_TYPE_IMGMD = "image-to-markdown-view";
export type ViewMode = "transcribe" | "describe";

/** Ob eine Karte im Beschreiben-Modus läuft: eine bereits gelaufene Karte behält ihren Modus
 *  (`card.mode` gesetzt — z. B. nach einem fehlgeschlagenen Beschreiben-Lauf, damit ein Retry
 *  auch dann richtig routet, wenn der globale Umschalter zwischenzeitlich umgesprungen ist);
 *  eine frische Karte (Modus noch unbekannt) folgt dem aktuellen globalen Modus. */
export function isDescribingCard(cardMode: "transcript" | "description" | undefined, defaultDescribing: boolean): boolean {
  if (cardMode === "description") return true;
  if (cardMode === "transcript") return false;
  return defaultDescribing;
}

type Selection = [number, number] | null;

/** Auswahl eines Textfelds; ein `type="number"`-Feld kennt keine (die Getter liefern null), dann gibt es nichts zu merken. */
function readSelection(f: HTMLInputElement): Selection {
  const a = f.selectionStart;
  return a === null ? null : [a, f.selectionEnd ?? a];
}

function writeSelection(f: HTMLInputElement, sel: Selection): void {
  if (!sel) return;
  try { f.setSelectionRange(sel[0], sel[1]); } catch { /* InvalidStateError bei type="number": der Cursor bleibt, wo der Browser ihn setzt */ }
}

interface CardRefs {
  cardEl: HTMLElement;
  headEl: HTMLElement;
  reasoningDet?: HTMLDetailsElement;
  reasoningLbl?: HTMLElement;
  reasoningBody?: HTMLElement;
  textEl?: HTMLElement;
  /** Der Text, der gerade als Markdown in `textEl` gezeichnet ist — damit ein erneutes Zeichnen ihn nicht noch einmal rendert. */
  renderedMd?: string;
  errorEl?: HTMLElement;
  truncatedEl?: HTMLElement;
  writtenEl?: HTMLElement;
  actionsEl?: HTMLElement;
  writeBtn?: HTMLElement;
  catRow?: HTMLElement;
  categoryInput?: HTMLInputElement;
  tagsInput?: HTMLInputElement;
  refineRow?: HTMLElement;
  refineInput?: HTMLInputElement;
  refineSubmit?: HTMLButtonElement;
  refineErrEl?: HTMLElement;
  refineLog?: HTMLElement;                    // scrollbarer Verlauf-Container
  refineOrigBlock?: HTMLElement;              // Original als erster Block im Log (Text/Reasoning/Aktionen hinein verschoben)
  refineEntryEls?: { entryEl: HTMLElement; writeBtn: HTMLElement; writeLbl: HTMLElement }[];  // je Runde (Karte + „Notiz anlegen")
  refineLiveEl?: HTMLElement;                 // transienter Live-Eintrag während des Streamens
  refineLiveReasoning?: HTMLElement;          // Reasoning-Body des Live-Eintrags (im <details>)
  refineLiveVersion?: HTMLElement;            // Versionstext des Live-Eintrags
  liveWas: boolean;
  autoCollapsed: boolean;
}

export interface ImgToMdViewDeps {
  getActivePath: () => string | null;
  scan: (sourcePath: string) => Promise<ImgItem[]>;
  transcribeStream: (sourcePath: string, item: ImgItem, onContent: (t: string) => void, onReasoning: (t: string) => void, signal: AbortSignal, page?: number, onContentReset?: () => void) => Promise<{ content: string; reasoning: string; model: string; finishReason?: string }>;
  writeTranscripts: (sourcePath: string, entries: { item: ImgItem; content: string; model: string; knownBody?: string; truncated?: boolean; revisable?: boolean }[]) => Promise<WriteResult[]>;
  writePdf: (sourcePath: string, raw: string, link: string, pages: { page: number; content: string; model: string }[], overwritePath?: string, embed?: boolean, range?: { from: number; to: number }, knownBody?: string) => Promise<WriteResult>;
  /** Modus des „Los"-Buttons (Transkribieren ⇄ Beschreiben). Rein Lauf-Typ-Steuerung — Bild-Auswahl
   *  und Karten-Rendering bleiben pro Karte an `card.mode` (aus setDone/setDescribed), nicht an diesem
   *  globalen Schalter, damit ein Moduswechsel mitten im Lauf keine bestehenden Karten umdeutet. */
  getMode: () => ViewMode;
  setMode: (m: ViewMode) => void;
  /** Wie transcribeStream, aber für den Beschreiben-Modus: liefert nur den Rohtext (`raw`) — das
   *  Parsen (CATEGORY:/TAGS:/Prosa) übernimmt die View via parseDescription. Kein page-Parameter
   *  (Beschreiben zielt auf Einzelbilder, nicht auf mehrseitige PDF-Läufe). */
  describeStream: (sourcePath: string, item: ImgItem, onContent: (t: string) => void, onReasoning: (t: string) => void, signal: AbortSignal, onContentReset?: () => void) => Promise<{ raw: string; reasoning: string; model: string; finishReason?: string }>;
  /** Iterative Nachbesserung einer Transkript-Karte (#7): baut (in main.ts) aus base + steps +
   *  feedback das Multi-Turn-Messages-Array und streamt es text-only. Modell/Endpoint/Sampling
   *  kommen aus den Settings — die View gibt nur Verlauf + neues Feedback + Stream-Callbacks. */
  refine: (base: string, steps: { feedback: string; text: string }[], feedback: string, onContent: (t: string) => void, onReasoning: (t: string) => void, signal: AbortSignal, onContentReset?: () => void) => Promise<{ content: string; reasoning: string; model: string }>;
  /** Setzt den Knopf „Stände dieser Datei“ in den Fuß (Kit `snapshot-browser`). */
  versionsButton?: (host: HTMLElement) => void;
  getTaxonomy: () => string[];
  writeDescriptions: (sourcePath: string, entries: { item: ImgItem; category: string | null; tags: string[]; prose: string; model: string }[]) => Promise<{ path: string | null }[]>;
  connectionStatus: () => Promise<{ ok: boolean; endpoint: string | null }>;
  /** Die Verbindung für die Modellzeile (Kit `model-bar`): `models`, `setModel`, `modelInUse`, `source`. */
  llm: ModelBarConnection;
  /** Das Modell, das ein Lauf jetzt benutzt (mit Manager auch die Wahl der Quelle): Vergleichswert des Post-Sync. */
  getModel: () => string;
  listPresets: () => { id: string; label: string }[];
  getPreset: () => string;
  setPreset: (id: string) => void;
  /** Stand der Denk-Steuerung: Familie der aufgeloesten Quelle, aktuelle und Ein-Stufe, Stufenwahl an/aus. */
  thinkingState: () => { family: FamilyId | null; backend?: BackendId | undefined; level: ThinkingLevel; onLevel: ThinkingLevel };
  /** Ob Denkprozess-Blöcke im Nachbesserungs-Verlauf standardmäßig aufgeklappt starten. */
  getReasoningExpanded: () => boolean;
  setThinkingLevel: (l: ThinkingLevel) => Promise<void>;
  openPath: (p: string) => void;
  copyText: (t: string) => void;
  cardCache: CardCache;
  /** Das Element mit dem Fokus (Produktion: `activeDocument.activeElement`). Eine Naht, weil das Fake-DOM der Tests keinen
   *  Fokus führt: `renderList` merkt sich damit das Seitenfeld einer PDF-Zeile und fokussiert es nach dem Neuaufbau wieder. */
  activeElement: () => Element | null;
}

export class ImgToMdView extends ItemView {
  private state = new ImgToMdState();
  private status: StatusParts | null = null;
  private presetSel: HTMLSelectElement | null = null;
  private modelStatusEl: HTMLElement | null = null;
  /** Die Kit-Modellzeile (Dropdown, Neu-laden, Denk-Steuerung); `null` vor `onOpen` und nach `onClose`. */
  private modelBar: ModelBar | null = null;
  /** Die Modelle der letzten Antwort von `llm.models()` — das Status-Symbol „geladen“ vergleicht die Wahl damit. */
  private loadedModels: string[] = [];
  private listEl: HTMLElement | null = null;
  /** Die Seitenfelder (Von/Bis) der PDF-Zeilen des letzten `renderList`, je mit dem Link ihrer Zeile — nicht dem Index, ein Scan kann umsortieren. */
  private pdfFields = new Map<Element, { link: string; which: "from" | "to" }>();
  private cardsEl: HTMLElement | null = null;
  private cardEls: CardRefs[] = [];
  /** Transiente, nicht-committete Refine-Streams je Karten-Index (Live-Anzeige; card.text/refine
   *  bleiben bis zum Commit unangetastet). Trägt Feedback + Text + Reasoning der laufenden Runde. */
  private refineDrafts = new Map<number, { feedback: string; text: string; reasoning: string }>();
  /** Transiente Refine-Fehlermeldung je Karten-Index (bis zum nächsten Versuch/Erfolg). */
  private refineErrors = new Map<number, string>();
  private toggleBtn: HTMLElement | null = null;
  private modeTranscribeBtn: HTMLElement | null = null;
  private modeDescribeBtn: HTMLElement | null = null;
  private runBtn: HTMLElement | null = null;
  private allBtn: HTMLElement | null = null;
  private retryAllBtn: HTMLElement | null = null;
  private clearBtn: HTMLElement | null = null;
  private controller: AbortController | null = null;
  private running = false;
  private cardsSourcePath: string | null = null;
  /** Laufende Nummer des jüngsten `rescan()`; eine ältere Antwort wird verworfen. */
  private scanFolge = 0;
  /** Notizen-Pfade, die diese Session bereits selbst geschrieben hat, gemappt auf den zuletzt
   *  geschriebenen Transkript-Body — Diff-Confirm-Gate feuert beim ERSTEN Override einer aus dem
   *  Scan vorgefundenen (fremden) Notiz UND erneut, wenn der on-disk-Body inzwischen vom zuletzt
   *  geschriebenen abweicht (z.B. manueller Edit zwischen zwei Writes derselben Session). */
  private sessionOwned = new Map<string, string>();

  constructor(leaf: WorkspaceLeaf, private deps: ImgToMdViewDeps) { super(leaf); }
  getViewType(): string { return VIEW_TYPE_IMGMD; }
  getDisplayText(): string { return t("view.title"); }
  getIcon(): string { return "scan-text"; }

  async onOpen(): Promise<void> {
    const c = this.contentEl; c.empty(); c.addClass("img2md-root");
    // Status-Indikator aus dem Kit (UI-STANDARD §8): Klasse, Symbol und Text je Phase; die Zeile ist zugleich der Knopf zum Neupruefen.
    const status = buildStatus(c, "img2md-status");
    status.iconEl.addClass("img2md-status-icon");
    status.labelEl.addClass("img2md-status-label");
    this.status = status;
    // Die Statuszeile ist selbst der Knopf zum Neupruefen: Name und Tooltip sagen es, die Tastatur erreicht sie.
    status.statusEl.setAttribute("role", "button");
    status.statusEl.setAttribute("tabindex", "0");
    status.statusEl.setAttribute("aria-label", t("view.recheck"));
    status.statusEl.setAttribute("title", t("view.recheck"));
    status.statusEl.addEventListener("click", () => void this.refreshStatus());
    status.statusEl.addEventListener("keydown", (ev: KeyboardEvent) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); void this.refreshStatus(); } });
    // Zeile 1: Modellzeile des Kits (Dropdown, Neu-laden, Denk-Steuerung) + das Status-Symbol „Modell geladen“ des Plugins.
    const modelRow = c.createDiv({ cls: "img2md-model-row" });
    const barHost = modelRow.createDiv({ cls: "img2md-model-bar-host" });
    this.modelStatusEl = modelRow.createSpan({ cls: "img2md-model-status" });
    this.modelBar = this.buildBar(barHost);
    this.updateModelStatus();
    // Zeile 2: Preset.
    const presetRow = c.createDiv({ cls: "img2md-preset-row" });
    this.presetSel = presetRow.createEl("select", { cls: "img2md-preset dropdown" });
    for (const p of this.deps.listPresets()) { const o = this.presetSel.createEl("option", { text: p.label }); o.value = p.id; }
    this.presetSel.value = this.deps.getPreset();
    this.presetSel.addEventListener("change", () => this.deps.setPreset(this.presetSel?.value ?? "default"));
    // Modus-Umschalter (Segmented-Control): steuert nur den Lauf-Typ des „Los"-Buttons — Bild-Auswahl/
    // Karten bleiben unverändert, ein Wechsel mitten im Lauf ist gesperrt (this.running-Guard in setMode).
    const modeRow = c.createDiv({ cls: "img2md-mode-row" });
    this.modeTranscribeBtn = modeRow.createEl("button", { cls: "img2md-mode-btn", text: t("view.modeTranscribe") });
    this.modeTranscribeBtn.addEventListener("click", () => this.setMode("transcribe"));
    this.modeDescribeBtn = modeRow.createEl("button", { cls: "img2md-mode-btn", text: t("view.modeDescribe") });
    this.modeDescribeBtn.addEventListener("click", () => this.setMode("describe"));
    this.renderModeSwitch();
    const head = c.createDiv({ cls: "img2md-head" });
    this.toggleBtn = head.createEl("button", { cls: "img2md-toggle", text: t("view.deselectAll") });
    this.toggleBtn.addEventListener("click", () => { this.state.toggleAll(); this.renderList(); });
    this.runBtn = head.createEl("button", { cls: "img2md-run mod-cta", text: this.runLabel() });
    this.runBtn.addEventListener("click", () => this.onRunClick());
    this.listEl = c.createDiv({ cls: "img2md-list" });
    this.cardsEl = c.createDiv({ cls: "img2md-cards" });
    const foot = c.createDiv({ cls: "img2md-foot" });
    // Links: „Ergebnisse verwerfen" (grau) + „Fehlgeschlagene erneut". Rechts: farbiger CTA „Anwenden".
    this.clearBtn = foot.createEl("button", { cls: "img2md-clear is-hidden", text: t("view.clearResults") });
    this.retryAllBtn = foot.createEl("button", { cls: "img2md-retry-all is-hidden", text: t("view.retryAllFailed") });
    this.retryAllBtn.addEventListener("click", () => void this.retryAll());
    this.allBtn = foot.createEl("button", { cls: "img2md-apply mod-cta is-hidden", text: t("view.applyLatest") });
    this.allBtn.addEventListener("click", () => void this.writeAll());
    this.deps.versionsButton?.(foot);
    this.clearBtn.addEventListener("click", () => {
      if (this.running) return;   // während eines Laufs kein Clear (Button ist dann ohnehin verborgen)
      this.state.clearCards();
      this.resetCards();
      if (this.cardsSourcePath) this.deps.cardCache.clear(this.cardsSourcePath);
      this.updateAllCards();
    });
    await this.refreshStatus();
    await this.rescan();
    this.restoreCardsFor(this.deps.getActivePath());
  }

  async refreshStatus(): Promise<void> {
    if (!this.status) return;
    this.setConnState(null, null);
    const { ok, endpoint } = await this.deps.connectionStatus();
    this.setConnState(ok, endpoint);
  }

  /** Verbindungsstatus per Icon-FORM (loader / circle-check / circle-x) + Text; Farbe nur
   *  sekundär — lesbar auch bei Farbsehschwäche (WCAG 1.4.1). */
  private setConnState(state: boolean | null, endpoint: string | null): void {
    const status = this.status;
    if (!status) return;
    if (state === null) paintStatus(status, "checking", t("view.checking"));
    else if (state) paintStatus(status, "ok", endpoint ? t("view.connectedVia", endpoint) : t("view.connected"));
    else paintStatus(status, "error", t("view.offline"));
    // Der Kit-Baustein setzt `aria-label` auf den Text; diese Zeile ist aber der Knopf zum Neupruefen, sein Name bleibt die Handlung.
    status.statusEl.setAttribute("aria-label", t("view.recheck"));
  }

  /** Baut die Modellzeile. Das Status-Symbol „Modell geladen“ bleibt Sache des Plugins und folgt der Liste der Zeile über `onRefreshed`
   *  (nach jedem abgeschlossenen Laden; das Kit meldet weder einen überholten Lauf noch nach `destroy()` noch bei einem Wurf). */
  private buildBar(host: HTMLElement): ModelBar {
    return buildModelBar({
      app: this.app,
      containerEl: host,
      llm: this.deps.llm,
      strings: { lang: getLang() },
      onRefreshed: (r) => { this.loadedModels = r.models; this.updateModelStatus(); },
      // Eine Pfeilfunktion statt `this.running`: die Zeile liest den Laufzustand bei jedem `update()` neu.
      disabled: () => this.running,
      onChange: () => { this.updateModelStatus(); },
      onError: (e) => { this.status?.labelEl.setText(t("view.modelError", errorMessage(e))); },
      // Denk-Steuerung in derselben Zeile: seit Kit 0.73.0 immer ein Dropdown mit den Stufen des Modells (`levelPicker` gilt in der Zeile nicht).
      // Die Familie kommt aus der Endpunkt-Aufloesung, nicht aus dem Modellnamen.
      thinking: {
        family: () => this.deps.thinkingState().family,
        backend: () => this.deps.thinkingState().backend,
        current: () => this.deps.thinkingState().level,
        onLevel: () => this.deps.thinkingState().onLevel,
        setLevel: (l) => this.deps.setThinkingLevel(l),
        levelPicker: () => true,   // Pflichtfeld des Kit-Typs; in der Modellzeile ist die Stufe immer eine Auswahl
        strings: {
          // Die Modellzeile zeigt die Stufe immer als Dropdown; Stufentexte, Namen und Zusatz bei xhigh/max sind die des Kits (EN/DE nach App-Sprache).
          ...thinkingLevelTexts(getLang()),
          button: (level) => thinkingLevelTexts(getLang()).level(level),   // Pflichtfeld des Kit-Typs, der Knopf entfällt in der Zeile
          // „aus“ nicht möglich (Gemma 4 auf LM Studio, Claude): Kit-Text mit Grund im Tooltip.
          offNotPossible: thinkingOffTexts(getLang()),
          pickerLabel: t("think.pickerLabel"),
        },
      },
    });
  }

  /** Status-Icon neben der Modellzeile. Die Form (circle-check vs. circle-slash) trägt die
   *  Bedeutung, Farbe nur sekundär — lesbar auch bei Farbsehschwäche (WCAG 1.4.1). */
  private updateModelStatus(): void {
    const el = this.modelStatusEl; if (!el) return;
    const cur = this.deps.llm.modelInUse();
    el.empty();
    const loaded = !!cur && this.loadedModels.includes(cur);
    if (loaded) { el.addClass("is-loaded"); setIcon(el, "circle-check"); el.setAttribute("title", t("view.modelLoaded")); }
    else { el.removeClass("is-loaded"); setIcon(el, "circle-slash"); el.setAttribute("title", t("view.modelNotLoaded")); }
  }

  /** Zeichnet die Modellzeile samt Denk-Steuerung aus dem Zustand neu (Modell, Familie oder Stufe hat sich außerhalb der Zeile
   *  geändert, etwa in den Einstellungen). Ohne Abruf und ohne neuen Scan der Notiz. */
  refreshThinking(): void { this.modelBar?.update(); this.updateModelStatus(); }

  /** Lädt die Modellliste der Zeile neu (der Endpunkt hat gewechselt). */
  reloadModels(): void { void this.modelBar?.refresh(); }

  /** Modell-Text als Markdown zeigen: erst neutralisieren (keine Bilder, keine Codeblock-Prozessoren), dann mit DOM-Waechter
   *  rendern; scheitert der Renderer, bleibt der Rohtext. Kopieren und Notiz anlegen lesen weiter den Rohtext, nie das DOM. */
  private showMarkdown(el: HTMLElement, text: string): void {
    el.empty();
    void renderMarkdownGuarded(this.app, neutralizeModelMarkdown(text), el, "", this)
      .catch(() => { el.empty(); el.setText(text); });
  }

  /** Label des „Los"-Buttons — folgt dem aktuellen Modus (nicht dem "Stop"-Zustand während des Laufs,
   *  der wird separat in runIndices() gesetzt). */
  private runLabel(): string { return t(this.deps.getMode() === "describe" ? "view.describe" : "view.transcribe"); }

  /** Aktiv-Zustand der Modus-Buttons synchronisieren (Form + aria-pressed, nicht nur Farbe — WCAG 1.4.1). */
  private renderModeSwitch(): void {
    const mode = this.deps.getMode();
    this.modeTranscribeBtn?.toggleClass("is-active", mode === "transcribe");
    this.modeDescribeBtn?.toggleClass("is-active", mode === "describe");
    this.modeTranscribeBtn?.setAttribute("aria-pressed", String(mode === "transcribe"));
    this.modeDescribeBtn?.setAttribute("aria-pressed", String(mode === "describe"));
  }

  /** Moduswechsel: während eines Laufs gesperrt (bestehende Karten dürfen nicht umgedeutet werden).
   *  Re-rendert Button-Label + Liste (die Idempotenz-Zeile je Bild hängt vom Modus ab). */
  private setMode(m: ViewMode): void {
    if (this.running) return;
    if (this.deps.getMode() === m) return;
    this.deps.setMode(m);
    this.renderModeSwitch();
    this.runBtn?.setText(this.runLabel());
    this.renderList();
  }

  /** Scannt die aktive Notiz neu. `false`, wenn ein neuerer Scan die Antwort überholt hat: dann
   *  bleibt die Liste unberührt (ein langsamer Scan der alten Notiz darf die neue nicht überschreiben). */
  async rescan(): Promise<boolean> {
    return this.scanFor(this.deps.getActivePath());
  }

  /** Scannt `path` (die Notiz, für die der Aufrufer sich entschieden hat) und übernimmt die Antwort, wenn kein neuerer Scan sie überholt hat. */
  private async scanFor(path: string | null): Promise<boolean> {
    const folge = ++this.scanFolge;
    const items = path ? await this.deps.scan(path) : [];
    if (folge !== this.scanFolge) return false;
    this.state.setItems(items);
    this.renderList();
    return true;
  }

  /** Aktive Notiz gewechselt → Karten der alten Notiz sichern, verwerfen + neu scannen,
   *  Karten der neuen Quelle (falls vorhanden) wiederherstellen. */
  async refresh(): Promise<void> {
    if (this.running) return;
    const path = this.deps.getActivePath();
    // active-leaf-change feuert auch bei Klicks IN der Sidebar (Leaf-Fokus) — dann ist der aktive
    // Pfad null oder unverändert. Nur bei einem ECHTEN Notizwechsel neu scannen/tauschen; sonst die
    // Karten NICHT anfassen (sonst „resettet" die Ansicht bei jedem Sidebar-Klick, weil der Cache
    // unter dem neuen Pfad — z.B. null — keinen Treffer hat und die Karten verworfen bleiben).
    if (path === null || path === this.cardsSourcePath) return;
    this.persistCards();
    this.state.clearCards();
    this.resetCards();
    this.refineErrors.clear();
    this.refineDrafts.clear();
    // Mit `path` scannen UND wiederherstellen, nicht mit der inzwischen aktiven Notiz: wechselt sie während des Scans, gehören die Zeilen zu `path`;
    // stünde die Quelle schon auf der neuen Notiz, hielte der nächste `refresh()` sie für gescannt und ließe die alten Zeilen stehen (B3 flackerte).
    if (!(await this.scanFor(path))) return;   // ein neuerer Wechsel hat übernommen
    this.restoreCardsFor(path);
  }

  /** Aktuelle Karten unter ihrer Quelle im Cache sichern (No-op ohne bekannte Quelle). */
  private persistCards(): void {
    if (this.cardsSourcePath) this.deps.cardCache.save(this.cardsSourcePath, this.state.cards);
  }

  /** Gecachte Karten für `path` (falls vorhanden) übernehmen + neu rendern; merkt sich `path`
   *  in jedem Fall als aktuelle Karten-Quelle (für den nächsten persistCards-Aufruf). */
  private restoreCardsFor(path: string | null): void {
    const cached = path ? this.deps.cardCache.load(path) : undefined;
    if (cached) { this.state.cards = cached; this.resetCards(); }
    else this.updateRetryAll();   // kein Cache-Treffer → Footer-Buttons (retryAll/clear) trotzdem an leere Kartenliste angleichen
    this.cardsSourcePath = path;
  }

  private basename(link: string): string { return link.split("/").pop() ?? link; }

  private renderList(): void {
    const el = this.listEl; if (!el) return;
    // `el.empty()` wirft die Felder weg: stand der Fokus in einem Seitenfeld, gehören Fokus, getippter (noch unbestätigter) Text und Auswahl danach dem neuen Feld derselben Zeile.
    const active = this.deps.activeElement();
    const held = active ? this.pdfFields.get(active) : undefined;
    const keep = held && active ? { ...held, value: (active as HTMLInputElement).value, sel: readSelection(active as HTMLInputElement) } : null;
    let refocus: HTMLInputElement | null = null;
    this.pdfFields.clear();
    el.empty();
    this.toggleBtn?.setText(this.state.allSelected() ? t("view.deselectAll") : t("view.selectAll"));
    if (!this.state.items.length) { el.createDiv({ cls: "img2md-empty", text: t("view.noImages") }); return; }
    for (const item of this.state.items) {
      const row = el.createDiv({ cls: "img2md-item" });
      const cb = row.createEl("input", { cls: "img2md-check" });
      cb.type = "checkbox";
      cb.checked = this.state.isSelected(item.link);
      cb.disabled = !item.supported;
      cb.addEventListener("change", () => { this.state.toggle(item.link); this.renderList(); });
      if (item.kind === "pdf") {
        const r = item.range ?? { from: 1, to: item.pageCount ?? 1 };
        const max = item.pageCount ?? 1;
        const name = row.createSpan({ cls: "img2md-name", text: this.basename(item.link) });
        name.setAttribute("title", t("view.pdfPages", this.basename(item.link), max));
        const range = row.createSpan({ cls: "img2md-pdf-range" });
        range.createSpan({ cls: "img2md-pdf-lbl", text: t("view.pdfRangePrefix") });
        const from = range.createEl("input", { cls: "img2md-pdf-from" }); from.type = "number"; from.value = String(r.from);
        from.setAttribute("min", "1"); from.setAttribute("max", String(max)); from.setAttribute("aria-label", t("view.pdfRangeFrom"));
        range.createSpan({ cls: "img2md-pdf-lbl", text: t("view.pdfRangeMid") });
        const to = range.createEl("input", { cls: "img2md-pdf-to" }); to.type = "number"; to.value = String(r.to);
        to.setAttribute("min", "1"); to.setAttribute("max", String(max)); to.setAttribute("aria-label", t("view.pdfRangeTo"));
        this.pdfFields.set(from, { link: item.link, which: "from" });
        this.pdfFields.set(to, { link: item.link, which: "to" });
        if (keep && keep.link === item.link) refocus = keep.which === "from" ? from : to;
        const clamp = () => {
          const f = Math.max(1, Math.min(max, Math.floor(Number(from.value) || 1)));
          const tt = Math.max(f, Math.min(max, Math.floor(Number(to.value) || max)));
          item.range = { from: f, to: tt }; from.value = String(f); to.value = String(tt);
        };
        from.addEventListener("change", clamp); to.addEventListener("change", clamp);
      } else {
        const label = item.supported ? this.basename(item.link) : t("view.unsupportedSuffix", this.basename(item.link));
        row.createSpan({ cls: "img2md-name", text: label });
      }
      if (item.selfSource) row.createSpan({ cls: "img2md-linked", text: t("view.thisFile") });
      else if (item.embed === false) row.createSpan({ cls: "img2md-linked", text: t("view.linked") });
      // Idempotenz-Zeile: eigene Achse je Modus (Transkript vs. Beschreibung existieren unabhängig
      // voneinander — siehe findExistingTranscript/findExistingDescription).
      if (this.deps.getMode() === "describe") {
        if (item.existingDescriptionPath) {
          row.createSpan({ cls: "img2md-exists", text: t("view.descriptionExists") });
          const open = row.createEl("a", { cls: "img2md-exists-open", text: t("view.open") });
          open.addEventListener("click", () => this.deps.openPath(item.existingDescriptionPath!));
        }
      } else if (item.existingTranscriptPath) {
        row.createSpan({ cls: "img2md-exists", text: t("view.transcriptExists") });
        const open = row.createEl("a", { cls: "img2md-exists-open", text: t("view.open") });
        open.addEventListener("click", () => this.deps.openPath(item.existingTranscriptPath!));
        row.setAttribute("title", t("view.overwriteHint"));
      }
    }
    if (refocus && keep) {
      refocus.value = keep.value;
      refocus.focus();
      writeSelection(refocus, keep.sel);
    }
  }

  /** Voll-Reset: einziger Ort mit empty(). Legt die Teilbäume aller Karten neu an. */
  private resetCards(): void {
    const el = this.cardsEl; if (!el) return;
    el.empty();
    this.cardEls = [];
    for (let i = 0; i < this.state.cards.length; i++) this.updateCard(i);
  }

  private updateAllCards(): void {
    for (let i = 0; i < this.state.cards.length; i++) this.updateCard(i);
    this.updateRetryAll();   // auch bei leerer Kartenliste ausführen (sonst bleibt retryAllBtn/clearBtn sichtbar hängen)
  }

  /** Idempotenter Sync EINER Karte auf ihren State: legt fehlende Knoten lazy an,
   *  aktualisiert Texte via setText. Mehrfachaufruf mit gleichem State ist ein No-op. */
  private updateCard(i: number): void {
    const el = this.cardsEl; if (!el) return;
    const card = this.state.cards[i]; if (!card) return;
    let refs = this.cardEls[i];
    if (!refs) {
      const cardEl = el.createDiv({ cls: "img2md-card" });
      const name = truncateMiddle(this.basename(card.item.link), 32);
      const head = card.page != null
        ? t("view.cardHeadPage", name, card.page, card.total)
        : t("view.cardHead", card.index, card.total, name);
      const headEl = cardEl.createDiv({ cls: "img2md-card-head", text: head });
      refs = this.cardEls[i] = { cardEl, headEl, liveWas: false, autoCollapsed: false };
    }
    const { cardEl } = refs;
    const live = card.status === "streaming" && card.text === "";
    // Reasoning-Block (lazy).
    if (card.reasoning) {
      if (!refs.reasoningDet) {
        const det = cardEl.createEl("details", { cls: "img2md-reasoning" });
        det.open = live;
        const sum = det.createEl("summary", { cls: "img2md-reasoning-sum" });
        const icon = sum.createSpan({ cls: "img2md-reasoning-icon" });
        setIcon(icon, "brain");
        const lbl = sum.createSpan({ cls: "img2md-reasoning-lbl" });
        const body = det.createDiv({ cls: "img2md-reasoning-body" });
        refs.reasoningDet = det; refs.reasoningLbl = lbl; refs.reasoningBody = body;
        refs.liveWas = live;
      }
      refs.reasoningLbl!.setText(live ? t("view.thinking") : t("view.thoughts"));
      refs.reasoningBody!.setText(card.reasoning);
      // Einmaliger Auto-Collapse beim Übergang live -> nicht-live; danach gehört .open dem User.
      if (refs.liveWas && !live && !refs.autoCollapsed) {
        refs.reasoningDet.open = false;
        refs.autoCollapsed = true;
      }
      refs.liveWas = live;
    }
    // Transkript-Text (lazy, inkrementell). Sobald ein Refine existiert oder läuft, bleibt der obere
    // Text auf der Original-Version fixiert (card.refine.rounds[0]) — die gewählte Version erscheint im
    // Verlauf (syncRefineLog), nicht hier, damit ein Versionswechsel den oberen Text nicht ersetzt.
    const draft = this.refineDrafts.get(i);
    const shownText = (card.refine || draft) ? (card.refine?.rounds[0]?.text ?? card.text) : card.text;
    if (shownText) {
      if (!refs.textEl) refs.textEl = cardEl.createDiv({ cls: "img2md-text" });
      if (card.status === "done") {
        // Fertig: als Markdown zeigen (Tabellen, Listen); waehrend des Stroms bleibt es Rohtext, ein Render je Token waere teurer als der Lauf.
        if (refs.renderedMd !== shownText) { refs.renderedMd = shownText; this.showMarkdown(refs.textEl, shownText); }
      } else {
        refs.renderedMd = undefined;
        refs.textEl.setText(shownText);
      }
    }
    // Abschneide-Hinweis (lazy, bei card.truncated): das Modell hat am Token-Limit aufgehört.
    // Kein Fehler — der Teiltext ist gueltig und anlegbar; ohne diese Zeile endete der Lauf still
    // und ein halbes Transkript sähe aus wie ein vollstaendiges.
    if (card.truncated && !refs.truncatedEl) {
      const warn = cardEl.createDiv({ cls: "img2md-truncated" });
      const icon = warn.createSpan({ cls: "img2md-truncated-icon" });
      setIcon(icon, "alert-triangle");
      warn.createSpan({ cls: "img2md-truncated-msg", text: t("core.truncated") });
      refs.truncatedEl = warn;
    }
    // Fehlerzeile (lazy, bei error) — Meldung + Retry-Button (re-läuft genau diese Seite/Karte).
    if (card.status === "error" && !refs.errorEl) {
      const errLine = cardEl.createDiv({ cls: "img2md-error" });
      errLine.createSpan({ cls: "img2md-error-msg", text: card.error ?? t("view.error") });
      const retry = errLine.createEl("button", { cls: "img2md-retry clickable-icon", attr: { "aria-label": t("view.retry"), title: t("view.retry") } });
      setIcon(retry, "refresh-cw");
      retry.addEventListener("click", () => void this.retryOne(i));
      refs.errorEl = errLine;
    }
    // Nach einem Refine einer geschriebenen Karte (written → done) ist die „✓ created"-Zeile stale.
    if (card.status !== "written" && refs.writtenEl) { cardEl.removeChild(refs.writtenEl); refs.writtenEl = undefined; }
    // „angelegt"-Zeile (lazy, bei written).
    if (card.status === "written" && !refs.writtenEl) {
      const w = cardEl.createDiv({ cls: "img2md-written", text: t("view.created", card.writtenPath ?? "") });
      w.addEventListener("click", () => { const c = this.state.cards[i]; if (c?.writtenPath) this.deps.openPath(c.writtenPath); });
      refs.writtenEl = w;
    }
    // Kategorie/Tags-Zeile (nur Beschreiben-Karten, sobald fertig) — editierbar vor dem Speichern
    // (der „assistierte" Teil, siehe Spec §4). Spec §2 verlangt "Dropdown der Taxonomie + freie
    // Eingabe": ein Text-Input mit Taxonomie-Datalist als Vorschlag, aber frei überschreibbar — die
    // vom Modell vorgeschlagene Kategorie ist ein Vorschlag, kein Zwang.
    if (card.mode === "description" && card.status === "done") {
      if (!refs.catRow) {
        const row = cardEl.createDiv({ cls: "img2md-cat-row" });
        const dlId = `img2md-cat-dl-${i}`;
        const input = row.createEl("input", { cls: "img2md-category", attr: { list: dlId } });
        input.type = "text";
        input.setAttribute("aria-label", t("view.category"));
        const datalist = row.createEl("datalist", { cls: "img2md-category-list", attr: { id: dlId } });
        for (const cat of this.deps.getTaxonomy()) { const o = datalist.createEl("option", { text: cat }); o.value = cat; }
        input.addEventListener("change", () => { const c = this.state.cards[i]; if (c) c.category = input.value.trim() || null; });
        const tagsInput = row.createEl("input", { cls: "img2md-tags" });
        tagsInput.type = "text";
        tagsInput.setAttribute("aria-label", t("view.tags"));
        tagsInput.addEventListener("change", () => {
          const c = this.state.cards[i]; if (!c) return;
          c.tags = splitList(tagsInput.value);
        });
        refs.catRow = row; refs.categoryInput = input; refs.tagsInput = tagsInput;
      }
      refs.categoryInput!.value = card.category ?? "";
      refs.tagsInput!.value = (card.tags ?? []).join(", ");
    }
    if (canRefine(card)) {
      if (!refs.refineRow) {
        const row = cardEl.createDiv({ cls: "img2md-refine-row" });
        const input = row.createEl("input", { cls: "img2md-refine-input", attr: { placeholder: t("view.refinePlaceholder"), "aria-label": t("view.refine") } });
        input.type = "text";
        const submit = row.createEl("button", { cls: "img2md-refine-submit", text: t("view.refine") });
        submit.addEventListener("click", () => { const v = input.value; input.value = ""; void this.refineCard(i, v); });
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") { const v = input.value; input.value = ""; void this.refineCard(i, v); } });
        refs.refineRow = row; refs.refineInput = input; refs.refineSubmit = submit;
      }
      const locked = this.running;
      refs.refineInput!.disabled = locked;
      refs.refineSubmit!.disabled = locked;
      const err = this.refineErrors.get(i);
      if (err) {
        if (!refs.refineErrEl) refs.refineErrEl = refs.refineRow.createDiv({ cls: "img2md-refine-error" });
        refs.refineErrEl.setText(err);
      } else if (refs.refineErrEl) { refs.refineRow.removeChild(refs.refineErrEl); refs.refineErrEl = undefined; }
    }
    // Aktionen (lazy, sobald Text da): Kopieren immer; „Notiz anlegen"/„Beschreibung speichern" nur bei done.
    if (card.text) {
      if (!refs.actionsEl) {
        const actions = cardEl.createDiv({ cls: "img2md-card-actions" });
        const copyBtn = actions.createEl("button", { cls: "img2md-copy clickable-icon", attr: { "aria-label": t("view.copyTranscript") } });
        setIcon(copyBtn, "copy");
        // Der obere Block IST das Original — bei vorhandenem Verlauf kopiert/schreibt er die Basis-Version
        // (nicht card.text, das der zuletzt geschriebenen Runde folgt).
        copyBtn.addEventListener("click", () => { const c = this.state.cards[i]; if (c) this.deps.copyText(c.refine?.rounds[0]?.text ?? c.text); });
        refs.actionsEl = actions;
      }
      // Schreiben nur bei done UND wenn kein Lauf aktiv ist — sonst no-op'te ein Klick still,
      // solange eine Schwester-Seite (PDF) noch streamt (writePdfGroup schiebt bei pending auf).
      if (card.status === "done" && !this.running && !refs.writeBtn) {
        const isDescription = card.mode === "description";
        const wb = refs.actionsEl.createEl("button", { cls: "img2md-write" });
        const wbIcon = wb.createSpan({ cls: "img2md-write-icon" });
        setIcon(wbIcon, "file-plus");
        // Verb create vs. update: trifft die Karte eine bestehende Notiz (Idempotenz-Treffer oder nach
        // einem eigenen Write), heißt der Button „aktualisieren" statt „anlegen". Beschreibungen kennen
        // (noch) keine Update-Semantik → bleiben bei „speichern".
        const writeLblKey = isDescription
          ? "view.saveDescription"
          : (card.item.existingTranscriptPath ? "view.updateNote" : "view.createNote");
        wb.createSpan({ cls: "img2md-write-lbl", text: t(writeLblKey) });
        wb.addEventListener("click", () => {
          const c = this.state.cards[i];
          if (!c) return;
          if (!isDescription && c.refine) this.state.selectRefineVersion(i, 0);   // Original schreiben (Basis)
          void (isDescription ? this.writeDescriptionOne(i) : this.writeOne(i));
        });
        refs.writeBtn = wb;
      } else if ((card.status !== "done" || this.running) && refs.writeBtn) {
        refs.actionsEl.removeChild(refs.writeBtn);
        refs.writeBtn = undefined;
      }
    }
    // Verlauf zuletzt — dann existieren alle Original-Elemente (Text/Reasoning/Aktionen) und können in
    // den scrollbaren Log verschoben werden, damit die Ursprungstranskription gleichwertig mitscrollt.
    this.syncRefineLog(i, refs, cardEl);
    this.updateRetryAll();
  }

  /** Text einer Version: 0 = Original, k = k-te Runde. */
  private versionText(i: number, versionIdx: number): string {
    const c = this.state.cards[i]; const r = c?.refine;
    if (!r) return c?.text ?? "";
    return r.rounds[versionIdx]?.text ?? "";
  }

  /** Baut eine [Kopieren][Notiz anlegen]-Aktionszeile für eine Version (0 = Original, k = Runde k) —
   *  identisch zur Ursprungstranskription. „Notiz anlegen" wählt die Version (spiegelt card.text) und
   *  schreibt sie; Kopieren kopiert genau diese Version. Label + Sichtbarkeit werden pro Render gepflegt. */
  private addVersionActions(host: HTMLElement, i: number, versionIdx: number): { writeBtn: HTMLElement; writeLbl: HTMLElement } {
    const actions = host.createDiv({ cls: "img2md-card-actions" });
    const copyBtn = actions.createEl("button", { cls: "img2md-copy clickable-icon", attr: { "aria-label": t("view.copyTranscript") } });
    setIcon(copyBtn, "copy");
    copyBtn.addEventListener("click", () => this.deps.copyText(this.versionText(i, versionIdx)));
    const wb = actions.createEl("button", { cls: "img2md-write" });
    setIcon(wb.createSpan({ cls: "img2md-write-icon" }), "file-plus");
    const writeLbl = wb.createSpan({ cls: "img2md-write-lbl" });
    wb.addEventListener("click", () => { this.state.selectRefineVersion(i, versionIdx); void this.writeOne(i); });
    return { writeBtn: wb, writeLbl };
  }

  /** Rendert/aktualisiert den Nachbesserungs-Verlauf inkrementell: je committete Runde eine Karte
   *  (Feedback-Kopf, Thinking-<details>, Versionstext, [Kopieren][Notiz anlegen] — gleicher Aufbau
   *  wie das Original oben), plus einen transienten Live-Eintrag beim Streamen. Auto-Scroll (stick-
   *  to-bottom), solange der Nutzer nicht selbst hochgescrollt hat. */
  private syncRefineLog(i: number, refs: CardRefs, cardEl: HTMLElement): void {
    const card = this.state.cards[i];
    if (!card) return;
    const draft = this.refineDrafts.get(i);
    const rounds = card.refine?.rounds.slice(1) ?? [];   // ohne das Original (rounds[0]): der Verlauf zeigt es als eigenen Block
    // Verlauf nur bei Transkript-Karten mit ≥1 Runde ODER laufender Nachbesserung.
    if (card.mode === "description" || (!card.refine && !draft)) {
      // Kein Verlauf (mehr) — einen zuvor angelegten Container vollständig abräumen, sonst bleibt nach
      // einem fehlgeschlagenen/abgebrochenen ERSTEN Refine ein Geister-Live-Eintrag im DOM hängen.
      if (refs.refineLog) {
        // Teardown greift nur ohne committete Runde (card.refine falsy) — dann wurde der Original-Block
        // nie angelegt (er entsteht erst bei card.refine), die Original-Elemente liegen also noch
        // top-level und überleben. refineOrigBlock ist hier immer undefined; defensiv trotzdem genullt.
        cardEl.removeChild(refs.refineLog);
        refs.refineLog = undefined; refs.refineEntryEls = undefined; refs.refineOrigBlock = undefined;
        refs.refineLiveEl = undefined; refs.refineLiveReasoning = undefined; refs.refineLiveVersion = undefined;
      }
      return;
    }

    if (!refs.refineLog) {
      // Verlauf entsteht in natürlicher DOM-Reihenfolge NACH dem Feedback-Eingabefeld (das schon
      // vorher existiert) — „Notiz anlegen" der letzten Runde bleibt damit das unterste Element der
      // Karte. Vor 0.24.0 wurde das Eingabefeld hierher verschoben ("Chat-Stil: Eingabe immer
      // unten") — genau das schob den Schreiben-Knopf über die Eingabe und damit von ganz unten weg
      // (Quicktask 2026-09-12, Johannes' Beobachtung).
      const log = cardEl.createDiv({ cls: "img2md-refine-log" });
      refs.refineLog = log; refs.refineEntryEls = [];
    }
    const log = refs.refineLog;
    const entries = refs.refineEntryEls!;

    // Original als ERSTEN, gleichwertigen Block IN den scrollbaren Verlauf ziehen — erst nachdem eine
    // Runde committet ist (card.refine gesetzt), NICHT während des Streamens: schlägt der erste Refine
    // fehl, wird der Log abgeräumt und die noch top-level liegenden Original-Elemente bleiben erhalten.
    // Vorhandene Elemente werden wiederverwendet (kein Neubau/kein Doppel). Einmalig via !refineOrigBlock.
    if (card.refine && !refs.refineOrigBlock) {
      const orig = log.createDiv({ cls: "img2md-refine-round img2md-refine-orig" });
      orig.createDiv({ cls: "img2md-refine-round-head", text: t("view.refineOriginal") });
      if (refs.reasoningDet) { cardEl.removeChild(refs.reasoningDet); orig.appendChild(refs.reasoningDet); }
      if (refs.textEl) { cardEl.removeChild(refs.textEl); orig.appendChild(refs.textEl); }
      if (refs.actionsEl) { cardEl.removeChild(refs.actionsEl); orig.appendChild(refs.actionsEl); }
      refs.refineOrigBlock = orig;
    }

    // Committete Runden inkrementell als abgegrenzte Karten anhängen — je Runde derselbe Aufbau wie das
    // Original oben: Titel, aufklappbarer Denkprozess, Versionstext, [Kopieren][Notiz anlegen].
    for (let k = entries.length; k < rounds.length; k++) {
      const r = rounds[k];
      if (!r) continue;
      const round = log.createDiv({ cls: "img2md-refine-round" });
      round.createDiv({ cls: "img2md-refine-round-head", text: t("view.refineYou", r.feedback) });
      if (r.reasoning.trim()) {
        const det = round.createEl("details", { cls: "img2md-reasoning" });
        det.open = this.deps.getReasoningExpanded();
        const sum = det.createEl("summary", { cls: "img2md-reasoning-sum" });
        setIcon(sum.createSpan({ cls: "img2md-reasoning-icon" }), "brain");
        sum.createSpan({ cls: "img2md-reasoning-lbl", text: t("view.thoughts") });
        det.createDiv({ cls: "img2md-reasoning-body" }).setText(r.reasoning);
      }
      this.showMarkdown(round.createDiv({ cls: "img2md-refine-version" }), r.text);
      const { writeBtn, writeLbl } = this.addVersionActions(round, i, k + 1);   // Runde k → Version k+1
      entries.push({ entryEl: round, writeBtn, writeLbl });
    }

    // Pro Render: „Notiz anlegen" je Runde nur bei done (kein Lauf) sichtbar; Label create vs. update.
    const writable = card.status === "done" && !this.running;
    entries.forEach((e) => {
      e.writeBtn.toggleClass("is-hidden", !writable);
      e.writeLbl.setText(t(card.item.existingTranscriptPath ? "view.updateNote" : "view.createNote"));
    });

    // Live-Eintrag (transient) während des Streamens — Denkprozess als aufklappbarer Block, beim Denken offen.
    if (draft) {
      if (!refs.refineLiveEl) {
        const live = log.createDiv({ cls: "img2md-refine-round img2md-refine-live" });
        live.createDiv({ cls: "img2md-refine-round-head", text: t("view.refineYou", draft.feedback) });
        const det = live.createEl("details", { cls: "img2md-reasoning" });
        det.open = true;
        const sum = det.createEl("summary", { cls: "img2md-reasoning-sum" });
        setIcon(sum.createSpan({ cls: "img2md-reasoning-icon" }), "brain");
        sum.createSpan({ cls: "img2md-reasoning-lbl", text: t("view.thinking") });
        refs.refineLiveReasoning = det.createDiv({ cls: "img2md-reasoning-body" });
        refs.refineLiveVersion = live.createDiv({ cls: "img2md-refine-version" });
        refs.refineLiveEl = live;
      }
      refs.refineLiveReasoning?.setText(draft.reasoning);
      refs.refineLiveVersion?.setText(draft.text);
    } else if (refs.refineLiveEl) {
      log.removeChild(refs.refineLiveEl);
      refs.refineLiveEl = undefined; refs.refineLiveReasoning = undefined; refs.refineLiveVersion = undefined;
    }

    // Stick-to-bottom: nur nachziehen, wenn der Nutzer ohnehin (fast) unten steht.
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
    if (draft && nearBottom) log.scrollTop = log.scrollHeight;
  }

  /** Footer-Button „Fehlgeschlagene erneut" nur einblenden, wenn es Fehler-Karten gibt. */
  private updateRetryAll(): void {
    // „Anwenden" (CTA rechts) sichtbar, sobald es mind. eine fertige Karte gibt — schreibt die jeweils
    // aktuellste Version (card.text) aller fertigen Karten. Die granulare Auswahl bleibt pro Version.
    const doneCount = this.state.cards.filter(c => c.status === "done").length;
    this.allBtn?.toggleClass("is-hidden", doneCount < 1 || this.running);
    const btn = this.retryAllBtn; if (!btn) return;
    if (this.state.cards.some(c => c.status === "error")) btn.removeClass("is-hidden");
    else btn.addClass("is-hidden");
    this.clearBtn?.toggleClass("is-hidden", this.state.cards.length === 0 || this.running);
  }

  /** Baut die DOM einer Karte für einen Retry frisch auf (an gleicher Stelle): verwirft alte
   *  Knoten/Refs, legt nur den Kopf neu an; updateCard füllt den Rest beim Streamen. */
  private resetCardDom(i: number): void {
    const refs = this.cardEls[i];
    const card = this.state.cards[i];
    if (!refs || !card) { this.updateCard(i); return; }
    refs.cardEl.empty();
    const name = truncateMiddle(this.basename(card.item.link), 32);
    const head = card.page != null
      ? t("view.cardHeadPage", name, card.page, card.total)
      : t("view.cardHead", card.index, card.total, name);
    const headEl = refs.cardEl.createDiv({ cls: "img2md-card-head", text: head });
    this.cardEls[i] = { cardEl: refs.cardEl, headEl, liveWas: false, autoCollapsed: false };
    this.updateCard(i);
  }

  private onRunClick(): void {
    if (this.running) { this.controller?.abort(); return; }
    void this.run();
  }

  async run(): Promise<void> {
    if (this.running) return;
    const path = this.deps.getActivePath();
    if (!path) return;
    const cards = this.state.startCards();
    this.cardsSourcePath = path;
    this.resetCards();
    this.updateRetryAll();   // Footer-Sichtbarkeit auch im Leer-Fall (nichts ausgewählt) synchron halten
    if (!cards.length) return;
    await this.runIndices(path, cards.map((_, i) => i), false);
  }

  /** Re-läuft genau eine fehlgeschlagene Karte (per-Karte „Retry"). */
  async retryOne(i: number): Promise<void> {
    if (this.running) return;
    const path = this.deps.getActivePath();
    const card = this.state.cards[i];
    if (!path || !card || card.status !== "error") return;
    await this.runIndices(path, [i], true);
  }

  /** Re-läuft alle fehlgeschlagenen Karten („Fehlgeschlagene erneut"). */
  async retryAll(): Promise<void> {
    if (this.running) return;
    const path = this.deps.getActivePath();
    if (!path) return;
    const idx = this.state.failedCardIndices();
    if (!idx.length) return;
    await this.runIndices(path, idx, true);
  }

  /** Nachbessern einer Transkript-Karte (#7): streamt die neue Version in einen Draft (card.text
   *  bleibt bis zum Commit die alte Version), committet nur bei nicht-leerem Erfolg. Bei Fehler
   *  bleibt die aktuelle Version intakt; die Meldung erscheint transient an der Karte. */
  async refineCard(i: number, feedback: string): Promise<void> {
    if (this.running) return;
    const card = this.state.cards[i];
    if (!card || !canRefine(card)) return;
    const fb = feedback.trim();
    if (!fb) return;
    this.refineErrors.delete(i);
    this.running = true; this.runBtn?.setText(t("view.stop")); this.modelBar?.update();
    this.controller = new AbortController();
    const signal = this.controller.signal;
    const { base, steps: rounds } = refineRequest(card);
    this.refineDrafts.set(i, { feedback: fb, text: "", reasoning: "" });
    this.updateAllCards();
    try {
      const r = await this.deps.refine(
        base, rounds, fb,
        (t) => { const d = this.refineDrafts.get(i); if (d) { d.text += t; this.updateCard(i); } },
        (t) => { const d = this.refineDrafts.get(i); if (d) { d.reasoning += t; this.updateCard(i); } },
        signal,
        () => { const d = this.refineDrafts.get(i); if (d) { d.text = ""; this.updateCard(i); } },
      );
      if (!signal.aborted) {
        if (r.content.trim()) { card.model = r.model; this.state.commitRefineRound(i, fb, r.content, r.reasoning); }
        else this.refineErrors.set(i, t("view.refineEmpty"));
      }
    } catch (e) {
      if (!signal.aborted) this.refineErrors.set(i, errorMessage(e));
    } finally {
      this.refineDrafts.delete(i);
      this.running = false; this.runBtn?.setText(this.runLabel()); this.modelBar?.update();
      this.controller = null;
      this.updateAllCards();
    }
  }

  /** Gemeinsamer Lauf-Loop für run() und Retry — verzweigt je aktuellem Modus zwischen Transkribieren
   *  (transcribeStream → setDone) und Beschreiben (describeStream → parseDescription → setDescribed).
   *  Bei isRetry werden die Ziel-Karten zuvor zurückgesetzt (State + DOM in-place); sonst laufen
   *  frische Karten aus startCards. */
  private async runIndices(path: string, indices: number[], isRetry: boolean): Promise<void> {
    this.running = true; this.runBtn?.setText(t("view.stop")); this.modelBar?.update();
    this.controller = new AbortController();
    const signal = this.controller.signal;
    const defaultDescribing = this.deps.getMode() === "describe";
    for (const i of indices) {
      if (signal.aborted) break;
      if (isRetry) { this.state.resetCard(i); this.resetCardDom(i); }
      const card = this.state.cards[i];
      if (!card) continue;
      const describing = isDescribingCard(card.mode, defaultDescribing);
      try {
        if (describing) {
          card.mode = "description";   // vor dem Await setzen: auch der Fehlerpfad kennt so die Absicht (Retry-Routing)
          const r = await this.deps.describeStream(
            path, card.item,
            (t) => { this.state.appendContent(i, t); this.updateCard(i); },
            (t) => { this.state.appendReasoning(i, t); this.updateCard(i); },
            signal,
            () => { this.state.resetContent(i); this.updateCard(i); },
          );
          const parsed = parseDescription(r.raw, this.deps.getTaxonomy());
          this.state.setDescribed(i, parsed, r.model, r.finishReason);
        } else {
          card.mode = "transcript";
          const r = await this.deps.transcribeStream(
            path, card.item,
            (t) => { this.state.appendContent(i, t); this.updateCard(i); },
            (t) => { this.state.appendReasoning(i, t); this.updateCard(i); },
            signal, card.page,
            () => { this.state.resetContent(i); this.updateCard(i); },
          );
          card.model = r.model;
          this.state.setDone(i, r.finishReason);
        }
      } catch (e) {
        if (signal.aborted) break;   // Stop gedrückt — Rest unten als „Abgebrochen" markieren
        this.state.setError(i, errorMessage(e));
      }
      this.updateCard(i);
    }
    // Nach Abbruch: noch laufende Karten kennzeichnen (bei Retry sind nur die Ziel-Karten betroffen).
    for (let i = 0; i < this.state.cards.length; i++) if (this.state.cards[i]?.status === "streaming") this.state.setError(i, t("view.aborted"));
    this.running = false; this.runBtn?.setText(this.runLabel()); this.modelBar?.update();
    this.controller = null;
    // Post-Sync: das real verwendete Modell (response.model). Bei einer konkreten Wahl folgt sie dem Server (LM Studio ignoriert das
    // model-Feld, ein JIT geladenes Modell antwortet unter anderem Namen); „Automatisch“ bleibt Automatisch: dann nennt nur die Statuszeile das Modell.
    const actual = actualModel(this.state.cards);
    const chosen = this.deps.getModel();
    if (actual && chosen === "") {
      this.status?.labelEl.setText(t("view.modelRan", actual));
    } else if (actual && actual !== chosen) {
      try { await this.deps.llm.setModel(actual); } catch (e) { this.status?.labelEl.setText(t("view.modelError", errorMessage(e))); }
      await this.modelBar?.refresh({ force: true });   // ein JIT geladenes Modell steht jetzt in der Liste
      if (this.deps.getModel() === actual) this.status?.labelEl.setText(t("view.modelChanged", actual));
    }
    this.updateAllCards();
  }
  /** Schreibt EINE PDF-Gruppe als zusammengeführte Notiz — ehrlich (gewählte Range + sichtbare
   *  Platzhalter für fehlgeschlagene Seiten). Setzt nach dem ersten Anlegen existingTranscriptPath,
   *  damit Folge-Writes (z.B. nach Retry) dieselbe Notiz überschreiben statt zu duplizieren. Markiert
   *  Karten nur „angelegt", wenn vollständig — bei offenen Fehlern bleiben done-Karten „done", damit
   *  ein späterer kompletter Override sie via Partition wieder einbezieht. */
  private async writePdfGroup(path: string, g: PdfGroup): Promise<void> {
    if (g.pending || !g.pages.length) return;
    const op = g.item.existingTranscriptPath;
    const knownBody = op ? this.sessionOwned.get(op) : undefined;
    const { path: created, body, partial } = await this.deps.writePdf(
      path, g.raw, g.link,
      g.pages.map(p => ({ page: p.page, content: p.content.trim(), model: p.model })),
      g.item.existingTranscriptPath, g.item.embed, g.range, knownBody,
    );
    if (!created || body === null) return;
    this.rememberWrite(created, body, partial);
    if (!g.item.existingTranscriptPath) g.item.existingTranscriptPath = created;
    if (!g.failedPages.length) g.cardIndices.forEach(j => this.state.markWritten(j, created));
  }

  async writeOne(i: number): Promise<void> {
    const path = this.deps.getActivePath();
    const card = this.state.cards[i];
    if (!path || !card || card.status !== "done") return;
    if (card.item.kind === "pdf") {
      const g = partitionDoneCards(this.state.cards).pdfs.find(x => x.raw === card.item.raw);
      if (g) await this.writePdfGroup(path, g);
    } else {
      const op = card.item.existingTranscriptPath;
      const knownBody = op ? this.sessionOwned.get(op) : undefined;
      const transcript = card.text.trim();
      const [res] = await this.deps.writeTranscripts(path, [{ item: card.item, content: transcript, model: card.model, knownBody, truncated: card.truncated, revisable: canRefine(card) }]);
      if (res?.revise !== undefined) { await this.reviseAfterReview(path, [{ i, feedback: res.revise }]); return; }
      if (res?.path) {
        this.rememberWrite(res.path, res.body ?? transcript, res.partial);
        if (!card.item.existingTranscriptPath) card.item.existingTranscriptPath = res.path;
        this.state.markWritten(i, res.path);
      }
    }
    this.updateAllCards();
    await this.rescan();
  }

  /** Speichert EINE fertige Beschreiben-Karte als Beschreibungs-Notiz (embed-frei, kein Diff-Gate —
   *  Beschreibungen sind regenerierbarer Maschinen-Output, siehe Spec „außerhalb Scope"). */
  async writeDescriptionOne(i: number): Promise<void> {
    const path = this.deps.getActivePath();
    const card = this.state.cards[i];
    if (!path || !card || card.status !== "done" || card.mode !== "description") return;
    const [res] = await this.deps.writeDescriptions(path, [{ item: card.item, category: card.category ?? null, tags: card.tags ?? [], prose: card.text, model: card.model }]);
    if (res?.path) this.state.markWritten(i, res.path);
    this.updateAllCards();
    await this.rescan();
  }

  async writeAll(): Promise<void> {
    const path = this.deps.getActivePath();
    if (!path) return;
    // Beschreiben-Karten: eigener Pfad (writeDescriptions), getrennt von partitionDoneCards
    // (die schließt mode==="description" bewusst aus — kein Transkript-Merge für Beschreibungen).
    const descIdx = this.state.cards.map((c, k) => ({ c, k })).filter(x => x.c.status === "done" && x.c.mode === "description");
    if (descIdx.length) {
      const entries = descIdx.map(x => ({ item: x.c.item, category: x.c.category ?? null, tags: x.c.tags ?? [], prose: x.c.text, model: x.c.model }));
      const results = await this.deps.writeDescriptions(path, entries);
      descIdx.forEach((x, n) => { const r = results[n]; if (r?.path) this.state.markWritten(x.k, r.path); });
    }
    const part = partitionDoneCards(this.state.cards);
    const revisions: { i: number; feedback: string }[] = [];
    if (part.images.length) {
      const transcripts = part.images.map(x => x.card.text.trim());
      const entries = part.images.map((x, k) => {
        const op = x.card.item.existingTranscriptPath;
        return { item: x.card.item, content: transcripts[k] ?? "", model: x.card.model, knownBody: op ? this.sessionOwned.get(op) : undefined, truncated: x.card.truncated, revisable: canRefine(x.card) };
      });
      const results = await this.deps.writeTranscripts(path, entries);
      part.images.forEach((x, k) => {
        const r = results[k];
        if (r?.revise !== undefined) revisions.push({ i: x.cardIndex, feedback: r.revise });
        if (r?.path) {
          this.rememberWrite(r.path, r.body ?? transcripts[k] ?? "", r.partial);
          if (!x.card.item.existingTranscriptPath) x.card.item.existingTranscriptPath = r.path;
          this.state.markWritten(x.cardIndex, r.path);
        }
      });
    }
    for (const g of part.pdfs) await this.writePdfGroup(path, g);
    this.updateAllCards();
    await this.rescan();
    await this.reviseAfterReview(path, revisions);
  }

  /** Was diese Sitzung in eine Notiz geschrieben hat, darf sie ohne Rückfrage neu fassen. Nach einer Teilübernahme nicht: sonst schriebe der nächste Klick das Abgelehnte doch. */
  private rememberWrite(path: string, body: string, partial: boolean | undefined): void {
    if (partial) this.sessionOwned.delete(path); else this.sessionOwned.set(path, body);
  }

  /** „Mit Rückmeldung nachschärfen“ aus dem Prüf-Dialog: eine neue Runde je Karte, nacheinander; geschrieben wird dabei nichts. */
  private async reviseAfterReview(path: string, revisions: { i: number; feedback: string }[]): Promise<void> {
    for (const r of revisions) {
      if (this.cardsSourcePath !== path) return;
      await this.refineCard(r.i, r.feedback);
    }
    if (revisions.length) this.updateAllCards();
  }

  onClose(): Promise<void> {
    this.persistCards();
    this.controller?.abort();
    this.modelBar?.destroy();
    this.modelBar = null;
    this.cardEls = [];
    this.contentEl.removeClass("img2md-root");
    return Promise.resolve();
  }
}
