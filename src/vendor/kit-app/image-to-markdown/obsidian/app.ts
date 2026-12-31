// vendored from obsidian-kit@0.174.0, src/apps/image-to-markdown/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { type App, type Plugin, WorkspaceLeaf, Notice, Editor, Menu, Platform, type TFile } from "obsidian";
import { FUNCTION_DESCRIBE, FUNCTION_PDF_TEXT, migrateVisionModel, defaultSettings, ImageToMarkdownSettings, ImageToMarkdownSettingTab, migrateEndpoints, fmMapFromSettings } from "./settings";
import { mergeSettings } from "../../../kit/settings";
import { normalizePromptOverride } from "../../../kit/prompt-override";
import { setHttp } from "../core/vision-client";
import { ENDPOINT_CALLER } from "../core/resolve-endpoint";
import { endpointKeyOf, sanitizeChoice } from "../../../kit/endpoint-source";
import { functionModelAt, sanitizeFunctionChoices } from "../../../kit/llm-settings";
import { findEndpointManager, onEndpointManagerChanged } from "../../../kit-obsidian/endpoint-source";
import { createLlmConnection, type CompleteHandlers, type LlmConnection, type LlmConnectionSettings } from "../../../kit-obsidian/llm-connection";
import type { ChatWireMessage } from "../../../kit-obsidian/chat-client";
import { loadRequestSettings, onLevelFor, thinkingFor, type BackendId, type FamilyId, type RequestSettings, type ThinkingLevel } from "../../../kit/sampling-profiles";
import { MODE, REQUEST_MIGRATIONS } from "../core/request-params";
import { chatOutOrThrow, type ChatOut } from "./llm-call";
import { VISION_TEST_PROMPT, isVisionConfirmed } from "../core/capabilities";
import { obsidianHttp } from "./http";
import { runImgToMd, findImageEmbeds, ImgToMdIO, writeTranscripts, writeDescriptions, type OverwriteChoice, SUPPORTED_EXTS, classifySource, extOf, buildSelfSourceItem, resolveDestDir, basenameNoExt } from "../core/img-to-md";
import { findExistingTranscript, findExistingDescription, BacklinkLookup } from "../core/backlinks";
import { resolvePromptText, isPromptPreset, PROMPT_PRESETS, promptPresetLabel, normalizePreset, defaultVisionPrompt, SHIPPED_VISION_PROMPTS } from "../core/prompts";
import { ImgToMdView, VIEW_TYPE_IMGMD } from "./view";
import { ImgDesk, type ImgToMdViewDeps } from "./desk";
import { registerThinkingCommand } from "../../../kit-obsidian/model-bar";
import { statusBarEnabled } from "../../../kit-obsidian/status-bar-item";
import { saveDataOrThrow } from "../../../kit-obsidian/save-checked";
import { withHint } from "../core/prompts";
import { ImgItem } from "../core/img-to-md-state";
import { buildDescribePrompt } from "../core/describe";
import { buildRefineMessages } from "../core/refine";
import { t, getLang } from "../../../kit/i18n";
import { binaryToDataUrl } from "../../../kit/data-url";
import { localDate } from "../../../kit/local-stamp";
import { createPdfRenderer, type PdfEngine, type PdfRenderer } from "../../../kit-obsidian/pdf-render";
import { writePdfTranscript, countNonWhitespace, PDF_TEXTLAYER_MIN_CHARS } from "../core/pdf-to-md";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { readNoteText } from "../../../kit/note-edit";
import { MIGRATION_RUN_ORIGIN, currentNoteText, editNoteText, replaceNoteText, runMigrationWrites } from "./guarded-write";
import { CHANGE_REVIEW_DEFAULT, changeFeedbackText, createChangeReviewHook, openChangeReview } from "../../../kit-obsidian/change-review";
import { addSnapshotBrowserCommand, type SnapshotBrowserOptions } from "../../../kit-obsidian/snapshot-browser";
import { resolveSnapshotBrowserStrings } from "../../../kit-obsidian/snapshot-strings";
import type { ChangeReviewHook } from "../../../kit/change-review";
import { diffMappings, planMigration, type MigrationPlan } from "../core/fm-migration";
import { cliState, imageCliActions } from "./cli";
import { registerCliActions } from "../../../kit-obsidian/cli-actions";
import { askMigration } from "./migration-modal";
import type { FrontmatterMap } from "../core/frontmatter-map";
import { createShortcutsBridge, type ShortcutsBridge } from "../../../kit-obsidian/shortcuts-bridge";
import type { OcrOptions, OcrProviderApi, OcrProviderError } from "../../../kit/ocr-provider";
import type { DescribeProviderApi, DescribeProviderError } from "../../../kit/describe-provider";
import { createDescribeProviderApi, type DescribeRawOut } from "../core/describe-api";
import { createOcrProviderApi, shortcutResultToOcr } from "../core/ocr-api";
import { createNote } from "../../../kit-obsidian/create-note";
import { crewHandoverNotice, handOverToCrew } from "../../../kit-obsidian/crew-handover";
import { openNote } from "../../../kit-obsidian/open-note";
import { openPluginSettings } from "../../../kit-obsidian/plugin-settings";
import { rasterizeSvg } from "../../../kit-obsidian/rasterize-svg";
import { resolveLinkTarget } from "../../../kit-obsidian/resolve-link";
import { addOpenSidebarCommand, openSidebarView } from "../../../kit-obsidian/sidebar-view";
import { vaultDirname } from "../../../kit/vault-path";
import { errorMessage } from "../../../kit/error-message";
import { noEndpointText, resolveLlmConnectionStrings } from "../../../kit-obsidian/llm-connection-strings";
import { SETTINGS_LAYOUTS } from "../../../kit/shared-settings";
import { clampPromptHistoryKeep, createPromptHistory } from "../../../kit-obsidian/prompt-history";
import type { ImgRound } from "../core/session";
import { PROMPT_HISTORY_DEFAULT_FOLDER } from "./settings";
import { imageMessage } from "../../../kit/image-message";
import { createMermaidCheck } from "../../../kit-obsidian/mermaid-check";
import { listFences } from "../../../kit/fences";
import type { TextMessage } from "../../../kit/answer-retry";
import { askUntilValid } from "../../../kit/answer-retry";
import { isTruncated } from "../../../kit/sampling-profiles";

/** Die Handler eines Stream-Aufrufs der View. */
function streamHandlers(onToken: (t: string) => void, onReasoning: (t: string) => void, signal?: AbortSignal, onContentReset?: () => void): CompleteHandlers {
  return { onToken, onReasoning, ...(signal ? { signal } : {}), ...(onContentReset ? { onContentReset } : {}) };
}

/** Breiten, in denen ein SVG noch einmal gerastert wird, wenn es in Originalgröße `too-costly` oder `too-large` ist (siehe `imageDataUrl`). */
const SVG_FALLBACK_WIDTHS = [1024, 768] as const;
/** Kleiner geht kein SVG an das Modell: ein Symbol mit viewBox 24×24 käme sonst als 24 px breites Bild an. */
const SVG_MIN_WIDTH = 512;
/** Fläche, die das Vergrößern höchstens belegt (2048×2048); ein sehr schmales, hohes SVG bleibt lieber klein. */
const SVG_UPSCALE_MAX_PX = 4_194_304;
/** Byte-Grenze von `checkSvg` (code-kit `web/svg-guard`, dort nicht exportiert; ein Test hält beide gleich), schon vor dem Lesen geprüft. */
const SVG_MAX_BYTES = 1_000_000;

/** Holt pdf.js erst beim ersten Aufruf; ein gescheiterter Versuch wird beim nächsten wiederholt. */
function lazyPdfRenderer(load: () => Promise<PdfEngine>): PdfRenderer {
  let loaded: Promise<PdfRenderer> | null = null;
  const renderer = (): Promise<PdfRenderer> => (loaded ??= load().then(createPdfRenderer).catch((e: unknown) => { loaded = null; throw e; }));
  return {
    pageCount: async (bytes) => (await renderer()).pageCount(bytes),
    renderPage: async (bytes, page, scale) => (await renderer()).renderPage(bytes, page, scale),
    extractPageText: async (bytes, page) => (await renderer()).extractPageText(bytes, page),
    smokeTest: async () => (await renderer()).smokeTest(),
  };
}

type MermaidCheck = NonNullable<Awaited<ReturnType<typeof createMermaidCheck>>>;

/** Besteht der Text ganz aus genau einem Mermaid-Block? Nur dann darf die Prüfschleife ihn ersetzen, sonst verschwände der Text um das Diagramm. */
function isOnlyMermaid(text: string): boolean {
  const body = text.trim();
  const [fence, ...more] = listFences(body);
  return fence !== undefined && more.length === 0 && fence.closed && fence.lang === "mermaid" && fence.openLine === 0 && fence.closeLine === body.split("\n").length - 1;
}

export class ImageToMarkdownApp {
  settings!: ImageToMarkdownSettings;
  private readonly pdf: PdfRenderer;

  private settingTab: ImageToMarkdownSettingTab | null = null;

  constructor(readonly plugin: Plugin, engine: PdfEngine | (() => Promise<PdfEngine>)) {
    this.pdf = typeof engine === "function" ? lazyPdfRenderer(engine) : createPdfRenderer(engine);
  }

  private get app(): App { return this.plugin.app; }
  /** Die ganze LLM-Anbindung (Kit `createLlmConnection`): Endpunkt-Quelle (Manager zuerst, sonst die
   *  lokale Liste mit Schlüsselbund), gemerkte Auflösung, Modellliste, Anfrage-Profil, Client mit
   *  Transport und Fristen, Schwärzung, Prüfung der Antwort und die Settings-Abschnitte. */
  llm!: LlmConnection;
  /** Das Modell für jeden Vision-Aufruf: die Quelle entscheidet (Zeilen-Modell bzw. Wahl beim Manager). */
  get model(): string {
    // Nach `invalidate()` ist die Auflösung bis zur nächsten neutral: mit Manager steht die Wahl dann in
    // `choice.model`, nicht in der Zeile. `modelInUse()` nennt auch eine noch ausstehende Wahl von `setModel`.
    return this.llm.modelInUse() || (findEndpointManager(this.app) ? this.settings.choice.model : undefined) || "";
  }
  /** Der offene Settings-Tab hängt hier die Fähigkeits-Anzeige ein: sie folgt dem Modell der Zeile. */
  onSourceResolved?: () => void;
  /** Ablauf und Sitzung des Auftrags-Fensters; lebt mit dem Plugin. */
  desk!: ImgDesk;
  private viewDeps!: ImgToMdViewDeps;
  /** Anbieter-API v1 (Spec Baustein 4/D, Kit-Vertrag `ocr-provider`) — Konsumenten fragen
   *  `app.plugins.plugins["image-to-markdown"].api`, nie die Brücke direkt. Sofort in onload
   *  gesetzt (Muster lingotuner): sobald das Plugin-Objekt sichtbar ist, soll `api` da sein. */
  api!: OcrProviderApi & DescribeProviderApi;
  private shortcutsBridge!: ShortcutsBridge;

  private openPath = (p: string): void => {
    const f = this.app.vault.getFileByPath(p);
    if (f !== null) void openNote(this.app, f);
  };

  /** Der eine Prüfweg für das Gespeicherte: Start und externe Änderung. Bewusst `mergeSettings` statt `validateSettings` (code-kit): gespeicherte
   *  Felder, die dieser Stand nicht kennt, bleiben erhalten, und die Migrationen unten brauchen die Altschlüssel. */
  private readSettings(saved: Partial<ImageToMarkdownSettings> | null): ReturnType<typeof migrateVisionModel> {
    this.settings = mergeSettings(defaultSettings(), saved);
    // Anfrage-Einstellungen: laden, Altfeld `suppressThinking` nachziehen und danach entfernen.
    const { request, dropped } = loadRequestSettings(saved, REQUEST_MIGRATIONS);
    this.settings.request = request;
    delete (this.settings as { suppressThinking?: unknown }).suppressThinking;
    this.settings.promptHistoryKeep = clampPromptHistoryKeep(this.settings.promptHistoryKeep);
    if (typeof this.settings.promptHistoryFolder !== "string") this.settings.promptHistoryFolder = "";
    if (dropped.length > 0) {
      new Notice(t("request.dropped", String(dropped.length)));
      console.warn("image-to-markdown: request settings dropped", dropped);
    }
    const migratedEps = migrateEndpoints(saved);
    const folded = migrateVisionModel(saved as { visionModel?: unknown } | null, migratedEps.length ? migratedEps : defaultSettings().visionEndpoints);
    this.settings.visionEndpoints = folded.endpoints;
    delete (this.settings as { visionModel?: unknown }).visionModel;
    // „Expand thinking by default“ ist entfallen (Chat-Kanon E4: im Lauf offen, danach zu): das Feld still entfernen.
    delete (this.settings as { reasoningExpanded?: unknown }).reasoningExpanded;
    this.settings.choice = sanitizeChoice(this.settings.choice);
    const functions = sanitizeFunctionChoices(this.settings.functions);
    if (functions) this.settings.functions = functions; else delete this.settings.functions;
    this.settings.promptPreset = normalizePreset(this.settings.promptPreset);
    if (!SETTINGS_LAYOUTS.includes(this.settings.settingsLayout)) this.settings.settingsLayout = "jump";
    // Ein früher mitgespeicherter Standardtext ist keine eigene Fassung: leer, dann gilt der ausgelieferte Text in der Sprache der Oberfläche.
    this.settings.visionPrompt = normalizePromptOverride(this.settings.visionPrompt, defaultVisionPrompt(), SHIPPED_VISION_PROMPTS);
    return folded;
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start; abhängige Zustände und der Einstellungs-Tab ziehen nach. */
  reloadSettings(data: Record<string, unknown>): void {
    this.readSettings(data);
    this.refreshHistoryControls();
    this.llm.invalidate();
    void this.reconnect().then(() => { this.reloadModelBars(); });
    this.refreshThinkingControls();
    this.setStatusBarVisible(statusBarEnabled(this.settings.showStatusBar));
    this.settingTab?.update();
  }

  async load(): Promise<void> {
    setHttp(obsidianHttp);   // nur noch für die Fähigkeits-Probe der Settings
    const saved = (await this.plugin.loadData()) as Partial<ImageToMarkdownSettings> | null;
    const folded = this.readSettings(saved);
    this.llm = createLlmConnection({
      app: this.app,
      pluginId: this.plugin.manifest.id,
      caller: ENDPOINT_CALLER,
      capability: "vision",
      // Nur Modelle anbieten, die Bilder lesen: ausgeblendet wird, was der Endpoint Manager als „no“ führt; „unknown“ und Modelle ohne Eintrag bleiben (den Hinweis gibt die Fähigkeitszeile).
      modelFilter: ({ info }) => info?.vision !== "no",
      mode: MODE,   // kein maxTokens: i2m sendet kein Budget, ein abgeschnittenes Transkript meldet finish_reason length
      // Claude (Anthropic-API) des LLM Endpoint Managers ist ausdrücklich wählbar, „Automatisch“ nimmt es nie: Bilder gehen sonst ohne Rückfrage an einen Cloud-Anbieter (Kit 0.73.0).
      transports: { anthropic: "explicit" },
      // Zusage der README: Bilder gehen nur an den eingestellten Endpunkt. Fällt der gewählte aus, wird nichts gesendet.
      strictChoice: true,
      lang: () => getLang(),
      onResolved: () => { this.onSourceResolved?.(); },
      getSettings: () => ({
        endpoints: this.settings.visionEndpoints,
        choice: this.settings.choice,
        request: this.settings.request,
      }),
      // Erst in die Settings schreiben, dann speichern: die Endpunkt-Liste liest ihre Zeilen danach zurück.
      persist: (patch: Partial<LlmConnectionSettings>) => {
        if (patch.endpoints !== undefined) this.settings.visionEndpoints = patch.endpoints;
        if (patch.choice !== undefined) this.settings.choice = patch.choice;
        if (patch.request !== undefined) this.settings.request = patch.request;
        const saved = this.saveSettings();
        // Modell, Endpunkt oder Denkstufe haben sich geändert (auch aus dem Settings-Tab): die Modellzeile der Sidebar zieht nach.
        this.refreshThinkingControls();
        return saved;
      },
    });
    if (folded.changed) await this.saveSettings();
    void this.llm.resolve().then(() => { this.refreshThinkingControls(); }).catch(() => { /* source() bleibt neutral */ });
    // Der Manager kommt, geht oder wechselt den Endpunkt: neu auflösen, die Modellzeile der Sidebar lädt ihre Liste neu.
    this.plugin.register(onEndpointManagerChanged(this.app, () => { void this.reconnect().then(() => { this.reloadModelBars(); }); }));

    this.shortcutsBridge = createShortcutsBridge(this.plugin, { protocolAction: "image-to-markdown-shortcut" });
    // OCR und Beschreiben auf demselben api-Objekt (beide Kit-Verträge fordern version 1).
    this.api = createDescribeProviderApi(createOcrProviderApi({ extractText: (p, o) => this.extractTextViaOcr(p, o) }), {
      taxonomy: () => this.settings.describeTaxonomy,
      defaultLang: () => getLang(),
      describeRaw: (p, o) => this.describeRawViaLlm(p, o),
    });
    this.registerCli();

    this.settingTab = new ImageToMarkdownSettingTab(this.app, this.plugin, this);
    this.plugin.addSettingTab(this.settingTab);
    this.viewDeps = this.makeImgViewDeps();
    const { onRestored: _restored, pluginId: _id, ...snapshots } = this.versionOptions();
    this.desk = new ImgDesk({
      plugin: this.plugin,
      deps: this.viewDeps,
      open: () => { void this.activateImgMdView(); },
      statusBar: () => statusBarEnabled(this.settings.showStatusBar),
      snapshots,
      history: createPromptHistory<ImgRound>({
        app: this.app, pluginId: this.plugin.manifest.id, lang: getLang() === "de" ? "de" : "en",
        folder: () => this.settings.promptHistoryFolder, defaultFolder: PROMPT_HISTORY_DEFAULT_FOLDER,
        keep: () => this.settings.promptHistoryKeep, roundText: (round) => round.text,
      }),
      openSettings: () => { openPluginSettings(this.app, this.plugin.manifest.id); },
    });
    this.plugin.register(() => this.desk.destroy());
    this.plugin.registerView(VIEW_TYPE_IMGMD, (leaf: WorkspaceLeaf) => new ImgToMdView(leaf, this.viewDeps, this.desk));
    registerThinkingCommand(this.plugin, () => this.imgViews()[0]?.thinkingTarget(), { strings: { lang: getLang() === "de" ? "de" : "en" } });
    this.plugin.addCommand({ id: "open-request-history", name: t("cmd.openHistory"), checkCallback: (checking) => {
      const view = this.settings.promptHistoryKeep > 0 ? this.imgViews()[0] : undefined;
      if (!view) return false;
      if (!checking) view.openHistory();
      return true;
    } });
    this.plugin.addRibbonIcon("scan-text", "Image → Markdown", () => this.activateImgMdView());
    addSnapshotBrowserCommand(this.plugin, this.versionOptions());
    addOpenSidebarCommand(this.plugin, { lang: getLang(), open: () => this.activateImgMdView() });
    this.plugin.addCommand({ id: "transcribe-active-note", name: t("cmd.transcribeActive"), callback: () => {
      const f = this.app.workspace.getActiveFile();
      if (!f) { new Notice(t("notice.noActiveNote")); return; }
      void this.withCrewHandover((io) => runImgToMd(io, f.path, { map: this.fmMap() }));
    } });
    this.plugin.addCommand({ id: "transcribe-image-under-cursor", name: t("cmd.transcribeUnderCursor"), editorCheckCallback: (checking: boolean, editor: Editor) => {
      const run = this.transcribeAtCursor(editor);
      if (run === null) return false;
      if (!checking) run();
      return true;
    } });
    this.plugin.registerEvent(this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor) => {
      const run = this.transcribeAtCursor(editor);
      if (run === null) return;
      menu.addItem(item => item.setTitle("Image → Markdown").setIcon("scan-text").onClick(run));
    }));
    this.plugin.registerEvent(this.app.workspace.on("active-leaf-change", () => this.refreshImgViews()));
  }

  /** Der Lauf für das Bild unter dem Cursor (steht er auf keinem, das erste der Zeile); `null` ohne eingebettetes Bild in der Zeile.
   *  Nur Embeds: reine Links sind Sache der Seitenleiste. */
  private transcribeAtCursor(editor: Editor): (() => void) | null {
    const cur = editor.getCursor();
    const line = editor.getLine(cur.line);
    const embeds = findImageEmbeds(line).filter(e => e.embed);
    const f = this.app.workspace.getActiveFile();
    const under = embeds.find(e => { const start = line.indexOf(e.raw); return start >= 0 && cur.ch >= start && cur.ch <= start + e.raw.length; });
    const chosen = under ?? embeds[0];
    if (!chosen || !f) return null;
    return () => { void this.withCrewHandover((io) => runImgToMd(io, f.path, { onlyRaw: chosen.raw, map: this.fmMap() })); };
  }

  /** Die Befehle am Obsidian-CLI (`image-to-markdown:status` und die Aktionen aus `cli.ts`); auf einer App ohne die API geschieht nichts. */
  private registerCli(): void {
    registerCliActions(this.plugin, imageCliActions({
      api: this.api,
      ocrMethod: () => this.settings.ocrMethod,
      checkConnection: () => this.checkConnection(),
      resolveReason: () => this.llm.source().reason,
      endpointSource: () => this.endpointSource(),
      fmMap: () => this.fmMap(),
      planFmMigration: (oldMap, newMap) => this.planFmMigration(oldMap, newMap),
      timers: window,
    }), {
      state: () => cliState(this.settings, {
        endpointSource: this.endpointSource(),
        model: this.model,
        resolveReason: this.llm.source().reason,
        sidebarOpen: this.app.workspace.getLeavesOfType(VIEW_TYPE_IMGMD).length > 0,
      }),
    });
  }

  private endpointSource(): "manager" | "local" {
    return findEndpointManager(this.app) ? "manager" : "local";
  }

  /** Endpunkt neu auflösen und die Denk-Knöpfe nachziehen: Statuszeile der Sidebar und CLI `check-connection`. */
  async checkConnection() {
    const src = await this.llm.resolve({ force: true });
    this.refreshThinkingControls();
    return src;
  }

  /** Nachrichten für ein Bild (Text-Prompt + Bild als image_url-Data-URL). Bildteile baut das Plugin
   *  selbst — die Verbindung nimmt fertige `messages`. */
  /** Prüfnaht des GUI-Smoke (am Plugin-Objekt sichtbar). */
  imageMessages(dataUrl: string, prompt: string): ChatWireMessage[] {
    return [imageMessage(prompt, [dataUrl])];
  }

  /** Ein Bild-Aufruf mit dem gewählten Preset. Bei „Diagramm → Mermaid“ prüft Mermaid die Antwort (`askMermaid`). */
  private async callVision(dataUrl: string, prompt: string, h: CompleteHandlers, retry = false): Promise<ChatOut> {
    const check = this.settings.promptPreset === "mermaid" ? await createMermaidCheck() : null;
    if (!check) return this.callLlm(this.imageMessages(dataUrl, prompt), h, retry);
    return this.askMermaid(check, [{ role: "user", content: prompt }], h, ([first, ...rest]) => this.callLlm([...this.imageMessages(dataUrl, first?.content ?? prompt), ...rest], h, retry));
  }

  /** Fragt bis zu dreimal nach einem lesbaren Diagramm, mit Mermaids Meldung als Rückfrage (`onContentReset` leert vorher die Karte). Bleibt die Antwort ungültig oder scheitert eine Rückfrage,
   *  kommt die letzte Antwort mit `invalid` zurück und eine Meldung nennt den Grund; automatisch geschrieben wird sie nie. */
  private async askMermaid(check: MermaidCheck, messages: readonly TextMessage[], h: CompleteHandlers, send: (messages: TextMessage[]) => Promise<ChatOut>): Promise<ChatOut> {
    let last: ChatOut | null = null;
    let problem = "";
    try {
      const result = await askUntilValid(async (turns) => {
        if (last !== null) h.onContentReset?.();
        const reply = await send(turns);
        if (reply.content.trim() || last === null) last = reply;
        else h.onToken?.(last.content);
        return { content: reply.content, truncated: isTruncated(reply.finishReason) };
      }, async (content) => {
        const verdict = await check(content);
        if (!verdict.ok) problem = verdict.problem;
        return verdict;
      }, { messages, instruction: "Answer with exactly one valid ```mermaid block and nothing else.", maxRetries: 2, stopOnTruncated: true, maxEcho: 4000 });
      const answered = last as ChatOut | null;
      if (result.ok && answered !== null) return { ...answered, content: "```mermaid\n" + result.value + "\n```" };
    } catch (e) {
      // Eine gescheiterte Rückfrage (Überlauf, Zeitlimit) verwirft die schon vorhandene Antwort nicht; der erste Aufruf und ein Abbruch bleiben Fehler.
      if (last === null || h.signal?.aborted || (e instanceof Error && e.name === "AbortError")) throw e;
      h.onContentReset?.();
      h.onToken?.((last as ChatOut).content);
    }
    const out = last as ChatOut | null;
    if (out === null) throw new Error(t("chat.err.response", ""));
    if (!out.content.trim()) return out;
    new Notice(t("core.mermaidInvalid", problem));
    // Ein offener Zaun verschluckte beim Zusammenführen mehrerer Seiten alles Folgende.
    const tail = listFences(out.content).at(-1);
    const marker = tail && !tail.closed ? /^\s*(`{3,}|~{3,})/.exec(out.content.split("\n")[tail.openLine] ?? "")?.[1] : undefined;
    return { ...out, content: marker ? `${out.content.trimEnd()}\n${marker}` : out.content, invalid: problem };
  }

  /** EIN Aufruf der Verbindung mit Ergebnis oder Fehler im Format der View. Mit `retry`: schlägt er
   *  fehl (und wurde nicht abgebrochen), löst die Verbindung neu auf — ein anderer Endpunkt der Liste
   *  kann inzwischen erreichbar sein — und versucht es einmal erneut. */
  /** Mit `fn` das eigene Modell dieser Funktion, sofern es an dem Endpunkt gewählt wurde, der gerade antwortet; je Versuch neu bestimmt.
   *  Prüfnaht des GUI-Smoke (am Plugin-Objekt sichtbar). */
  async callLlm(messages: readonly ChatWireMessage[], h: CompleteHandlers, retry = false, fn?: string): Promise<ChatOut> {
    // Kam schon Text an (die Karte hängt ihn an), würde ein zweiter Lauf ihn doppeln: dann kein Retry.
    let received = false;
    const withImage = messages.some((m) => Array.isArray(m.content));
    const run = async (): Promise<ChatOut> => {
      const model = fn === undefined ? "" : functionModelAt(this.settings.functions, fn, endpointKeyOf(await this.llm.resolve()));
      return chatOutOrThrow(await this.llm.complete({ messages }, {
        ...h, ...(model !== "" ? { model } : {}), onToken: (text: string) => { received = true; h.onToken?.(text); },
      }), withImage);
    };
    if (!retry) return run();
    try {
      return await run();
    } catch (err) {
      if (received || h.signal?.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
      this.llm.invalidate();
      const src = await this.llm.resolve({ force: true }).catch(() => null);
      this.refreshThinkingControls();
      if (src?.config) return run();
      throw err;
    }
  }

  /** Nach einer Änderung an Modell oder Liste: gemerkte Auflösung verwerfen, neu auflösen und die
   *  Denk-Knöpfe der Sidebar nachziehen (Familie kann sich geändert haben). */
  async reconnect(): Promise<void> {
    this.llm.invalidate();
    await this.llm.resolve().catch(() => undefined);
    this.refreshThinkingControls();
  }

  /** Aktiver Vision-Test der Settings: schickt das Test-Bild und prüft, ob die Antwort das erwartete
   *  Token enthält. Wirft bei Netz-/HTTP-Fehler (Endpunkt nicht erreichbar). */
  async testVision(model: string, dataUrl: string): Promise<boolean> {
    const r = await this.llm.complete({ messages: this.imageMessages(dataUrl, VISION_TEST_PROMPT) }, { model, stream: false });
    return isVisionConfirmed(chatOutOrThrow(r).content);
  }

  async saveRequestSettings(next: RequestSettings): Promise<void> {
    this.settings.request = next;
    await this.saveSettings();
    this.refreshThinkingControls();
  }

  /** Stellt die Denkstufe aus der Sidebar. Bei `≠ off` merkt sich `lastOnLevel`, auf welche Stufe
   *  der Zwei-Zustands-Knopf beim Wiedereinschalten springt. */
  async setThinkingLevel(level: ThinkingLevel): Promise<void> {
    const r = this.settings.request;
    const next: RequestSettings = {
      ...r,
      thinking: { ...r.thinking, [MODE]: level },
      lastOnLevel: level === "off" ? r.lastOnLevel : { ...r.lastOnLevel, [MODE]: level },
    };
    await this.saveRequestSettings(next);
  }

  thinkingState(): { family: FamilyId | null; backend: BackendId; level: ThinkingLevel; onLevel: ThinkingLevel } {
    const r = this.settings.request;
    const src = this.llm.source();
    return { family: src.family, backend: src.backend, level: thinkingFor(r, MODE, this.llm.thinkingContext()), onLevel: onLevelFor(r, MODE) };
  }

  /** Zeichnet die Modellzeile samt Denk-Steuerung jeder offenen Sidebar aus dem Zustand neu (ohne Abruf). */
  private refreshThinkingControls(): void {
    for (const view of this.imgViews()) view.refreshThinking();
  }

  /** Der Verlauf-Knopf folgt der Aufbewahrung. */
  refreshHistoryControls(): void {
    for (const view of this.imgViews()) view.refreshHistory();
  }

  private imgViews(): ImgToMdView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE_IMGMD).flatMap((leaf) => (leaf.view instanceof ImgToMdView ? [leaf.view] : []));
  }

  /** Lädt die Modellliste jeder offenen Modellzeile neu (der Endpunkt hat gewechselt). */
  private reloadModelBars(): void {
    for (const view of this.imgViews()) view.reloadModels();
  }

  /** Die Bilddatei als Data-URL für das Modell. Ein SVG (fremder Inhalt möglich) geht nur gerastert hinaus: `rasterizeSvg`
   *  prüft es mit `checkSvg` samt Kosten- und Pixelgrenze (Spec DrawPad Abschnitt 9). Weißer Grund, sonst stünde dunkle
   *  Tinte auf Transparenz. Wirft, wenn es abgelehnt wird oder sich nicht rastern lässt. */
  private async imageDataUrl(path: string, ext: string): Promise<string> {
    if (ext.toLowerCase() !== "svg") return binaryToDataUrl(await this.app.vault.adapter.readBinary(path), ext);
    const size = (await this.app.vault.adapter.stat(path))?.size;
    if (size !== undefined && size > SVG_MAX_BYTES) throw new Error(t("core.svgNotRendered", `${size} bytes exceed the limit of ${SVG_MAX_BYTES}`));
    const text = await this.app.vault.adapter.read(path);
    // Erst in Originalgröße; ist das zu teuer oder zu groß, kleiner (die Höhe folgt dem Seitenverhältnis). Die Kosten wachsen mit der Fläche:
    // gemessen in chrome-headless-shell 159 ist ein Diagramm mit 300 Linien und 100 Beschriftungen bei 800×600 ein PNG, bei 1600×1200 `too-costly`.
    // Ein vom Wächter abgelehntes SVG wird nicht noch einmal versucht.
    let png = await rasterizeSvg(text, { format: "png", background: "#ffffff" });
    for (const width of SVG_FALLBACK_WIDTHS) {
      if (png.ok || (png.kind !== "too-costly" && png.kind !== "too-large")) break;
      png = await rasterizeSvg(text, { format: "png", background: "#ffffff", width });
    }
    if (png.ok && png.width < SVG_MIN_WIDTH) {
      const larger = await rasterizeSvg(text, { format: "png", background: "#ffffff", width: SVG_MIN_WIDTH, maxPx: SVG_UPSCALE_MAX_PX });
      if (larger.ok) png = larger;
    }
    if (!png.ok) throw new Error(t("core.svgNotRendered", png.detail));
    return binaryToDataUrl(png.bytes, "png");
  }

  /** Backend-Auswahl der Anbieter-API (Spec Baustein 4/D): abstrahiert über die WEGE
   *  (Kurzbefehl mobil, Vision-LLM desktop), nie über die Brücke — ein Konsument des `api`
   *  merkt den Unterschied nie. v1 ohne PDF (Spec § Nicht-Ziele): eine PDF-Quelle ist "unsupported". */
  private async extractTextViaOcr(vaultPath: string, opts?: OcrOptions): Promise<string | OcrProviderError> {
    if (this.settings.ocrMethod === "shortcut") {
      // Der Kurzbefehl läse die Datei selbst, am Wächter vorbei.
      if (/\.svg$/i.test(vaultPath)) return { error: "unsupported", message: t("core.svgNoShortcut") };
      const r = await this.shortcutsBridge.run({
        shortcut: this.settings.ocrShortcutName,
        input: vaultPath,
        timeoutMs: this.settings.ocrTimeoutMs,
      });
      return shortcutResultToOcr(r);
    }
    const f = this.app.vault.getFileByPath(vaultPath);
    if (f === null) return { error: "not-found", message: `Datei nicht gefunden: ${vaultPath}` };
    const ext = f.extension.toLowerCase();
    if (!SUPPORTED_EXTS.includes(ext)) return { error: "unsupported", message: `Dateityp nicht unterstützt: .${ext}` };
    const src = await this.llm.resolve();
    if (!src.config) return { error: "backend-unavailable", message: noEndpointText(resolveLlmConnectionStrings({ lang: getLang() }), src, src.reason ?? "") };
    try {
      const dataUrl = await this.imageDataUrl(vaultPath, ext);
      // Der Vertrag sagt Text zu, deshalb nie das Diagramm-Preset.
      const prompt = resolvePromptText(this.settings.promptPreset === "mermaid" ? "default" : this.settings.promptPreset, this.settings.visionPrompt);
      // Ohne Denken: ein Konsument (Koda read_image) will den Text, nicht den Gedankengang — manche Backends (gemma-4 unter LM Studio)
      // schreiben ihn sonst in den Inhalt. Die Stufe der Sidebar bleibt unberuehrt (nur dieser Aufruf).
      const { content } = await this.callLlm(this.imageMessages(dataUrl, prompt), { stream: false, thinking: "off", ...(opts?.signal ? { signal: opts.signal } : {}) });
      return content;
    } catch (e) {
      if (opts?.signal?.aborted || (e instanceof Error && e.name === "AbortError")) return { error: "aborted", message: "abgebrochen" };
      return { error: "failed", message: errorMessage(e) };
    }
  }

  /** Backend der Beschreiben-API (Kit-Vertrag `describe-provider`): immer das Vision-LLM, nie der Kurzbefehl (der liefert nur OCR-Text).
   *  Ohne Denken, wie bei `extractTextViaOcr`: der Konsument will die Beschreibung im festen Kopf-Format, nicht den Gedankengang.
   *  v1 ohne PDF: eine PDF-Quelle ist "unsupported". Prompt und Parser stehen in `describe_provider.ts`. */
  private async describeRawViaLlm(vaultPath: string, o: { prompt: string; signal?: AbortSignal }): Promise<DescribeRawOut | DescribeProviderError> {
    const f = this.app.vault.getFileByPath(vaultPath);
    if (f === null) return { error: "not-found", message: `Datei nicht gefunden: ${vaultPath}` };
    const ext = f.extension.toLowerCase();
    if (!SUPPORTED_EXTS.includes(ext)) return { error: "unsupported", message: `Dateityp nicht unterstützt: .${ext}` };
    const src = await this.llm.resolve();
    if (!src.config) return { error: "backend-unavailable", message: noEndpointText(resolveLlmConnectionStrings({ lang: getLang() }), src, src.reason ?? "") };
    const dataUrl = await this.imageDataUrl(vaultPath, ext);
    const r = await this.callLlm(this.imageMessages(dataUrl, o.prompt), { stream: false, thinking: "off", ...(o.signal ? { signal: o.signal } : {}) }, false, FUNCTION_DESCRIBE);
    return { raw: r.content, model: r.model, ...(r.finishReason !== undefined ? { finishReason: r.finishReason } : {}) };
  }

  // Kein Caching: die Settings-UI mutiert this.settings live, jeder Aufruf muss den aktuellen Stand lesen.
  private fmMap() { return fmMapFromSettings(this.settings); }

  /** Bietet vor dem Übernehmen eines geänderten Frontmatter-Mappings die Vault-weite Migration an.
   *  Ohne Diff (keine Vault-Notiz betroffen) wird `newMap` still übernommen — sonst entscheidet
   *  der Nutzer per MigrationModal zwischen "migrieren+anwenden", "nur anwenden" und "abbrechen".
   *  `frontmatterMap` wird ausschließlich hier persistiert (settings.ts committet nur bei blur
   *  und ruft diese Methode auf; bei "cancel" bleibt der gespeicherte Stand unverändert). */
  async offerFmMigration(oldMap: FrontmatterMap, newMap: FrontmatterMap): Promise<void> {
    const changes = diffMappings(oldMap, newMap);
    if (changes.length === 0) return;

    try {
      const plan = await this.planFmMigration(oldMap, newMap);

      if (plan.migrations.length === 0 && plan.conflicts.length === 0) {
        await this.saveFmMap(newMap);
        return;
      }

      const choice = await askMigration(this.app, plan, changes);
      if (choice === "migrate") {
        // Gespeichert wird die neue Zuordnung erst, wenn der Lauf angelegt ist: ohne Stände bleiben Notizen UND Zuordnung beim Alten.
        const { ok, failed, started, failedPaths = [] } = await runMigrationWrites(this.app, this.plugin.manifest.id, plan.migrations, () => this.saveFmMap(newMap));
        new Notice(started ? t("migration.reportDone", String(ok), String(failed), String(plan.conflicts.length)) : t("migration.noRun"));
        if (failedPaths.length > 0) new Notice(t("migration.failedNotes", failedPaths.slice(0, 5).join(", ") + (failedPaths.length > 5 ? ` (+${failedPaths.length - 5})` : "")), 15000);
      } else if (choice === "apply") {
        await this.saveFmMap(newMap);
        new Notice(t("migration.appliedNoMigrate", String(plan.migrations.length + plan.conflicts.length)));
      }
      // "cancel": nichts speichern — settings.ts rendert das Feld aus dem unveränderten settings neu.
    } catch (e) {
      console.error("[i2m-migration]", e);
      new Notice(t("migration.failed", errorMessage(e)));
    }
  }

  /** Setzt und speichert die Zuordnung; scheitert das Speichern, gilt auch im Speicher wieder die bisherige. */
  private async saveFmMap(next: FrontmatterMap): Promise<void> {
    const before = this.settings.frontmatterMap;
    this.settings.frontmatterMap = next;
    // Danach werden Notizen umgeschrieben, und ein verlorenes Schreiben wirft in Obsidian nicht: zurücklesen.
    await saveDataOrThrow(this.plugin, () => this.settings, {
      kept: (found) => JSON.stringify((found as { frontmatterMap?: unknown } | null)?.frontmatterMap) === JSON.stringify(next),
      // Nur den eigenen Wert: gilt inzwischen ein Stand vom anderen Gerät, bleibt er.
      undo: () => { if (this.settings.frontmatterMap === next) this.settings.frontmatterMap = before; },
    });
  }

  /** Liest alle Notizen und plant die Migration, ohne zu schreiben: Dialog der Einstellungen und CLI `fm-migration-preview`. */
  private async planFmMigration(oldMap: FrontmatterMap, newMap: FrontmatterMap): Promise<MigrationPlan> {
    const files = this.app.vault.getMarkdownFiles();
    // Wie geschrieben wird: aus dem offenen Editor, sonst von der Platte.
    const ports = obsidianWritePorts(this.app);
    const withContent = await Promise.all(files.map(async f => ({ path: f.path, content: await readNoteText(ports, f.path) })));
    return planMigration(withContent, oldMap, newMap);
  }

  /** Prüfnaht des GUI-Smoke (am Plugin-Objekt sichtbar). */
  makeImgIO(): ImgToMdIO {
    return {
      date: () => localDate(new Date()),
      // Notizen im Vault so, wie sie im offenen Editor stehen: gegen genau diesen Text wird geprüft und geschrieben.
      readNote: (p) => this.app.vault.getFileByPath(p) !== null ? currentNoteText(this.app, p) : this.app.vault.adapter.read(p),
      replaceNote: (p, c, expected) => replaceNoteText(this.app, this.plugin.manifest.id, p, c, expected),
      editNote: (p, edit) => editNoteText(this.app, this.plugin.manifest.id, p, edit),
      createNote: async (p, c) => {
        const r = await createNote(this.app, { folder: vaultDirname(p), name: basenameNoExt(p), content: c, caller: this.plugin.manifest.id });
        if (!r.ok) throw new Error(r.message);
        return r.path;
      },
      resolveImage: (link, src) => { const f = this.linkedFile(link, src); return f ? { path: f.path, ext: f.extension } : null; },
      readImageDataUrl: (p, ext) => this.imageDataUrl(p, ext),
      // Ohne Stream (Befehl „Transcribe active note“, Kontextmenü): die Fristen bleiben die der Volltext-Antwort.
      transcribe: (dataUrl) => this.callVision(dataUrl, resolvePromptText(this.settings.promptPreset, this.settings.visionPrompt), { stream: false }),
      notify: (m) => { new Notice(m); },
      confirmOverwrite: (ctx) => this.reviewOverwrite(ctx),
    };
  }

  /** Führt EINEN Schreibweg aus und übergibt die dabei neu angelegten Notizen an die gewählte Crew (Kit `handOverToCrew`).
   *  Nur was durch `createNote` entsteht: nie die Quellnotiz, nichts Überschriebenes. Die Übergabe ist Zugewinn: ohne
   *  gewählte Crew oder ohne vault-crews geschieht nichts, und das Schreiben wartet nicht auf sie. */
  private async withCrewHandover<T>(write: (io: ImgToMdIO) => Promise<T>): Promise<T> {
    const io = this.makeImgIO();
    const created: string[] = [];
    try {
      return await write({ ...io, createNote: async (p, c) => { const path = await io.createNote(p, c); created.push(path); return path; } });
    } finally {
      void handOverToCrew(this.app, this.settings.handoverCrew, created, { caller: this.plugin.manifest.id }).then((outcome) => {
        const message = crewHandoverNotice(outcome, { lang: getLang() === "de" ? "de" : "en" });
        if (message !== null) new Notice(message);
      });
    }
  }

  /** Zwei Haken, weil nur Bildkarten nachschärfen können; jeder merkt sich die Entscheidungen zum letzten Vorschlag. */
  private readonly reviewHooks = new Map<boolean, ChangeReviewHook>();

  private reviewHook(revisable: boolean): ChangeReviewHook {
    let hook = this.reviewHooks.get(revisable);
    if (hook === undefined) {
      // „In der Notiz prüfen“ wird noch nicht angeboten (Task im Cockpit obsidian-kit: critic-editor streicht bei einer Ersetzung auch den neuen Text durch).
      hook = createChangeReviewHook(this.app, { mode: () => CHANGE_REVIEW_DEFAULT, strings: { lang: getLang() }, open: (o) => openChangeReview({ ...o, revise: revisable }) });
      this.reviewHooks.set(revisable, hook);
    }
    return hook;
  }

  /** „Änderungen prüfen“ vor dem Überschreiben einer Transkript-Notiz. Den Stand davor sichert `replaceNoteText`. */
  private async reviewOverwrite(ctx: { path: string; before: string; after: string; revisable: boolean }): Promise<OverwriteChoice> {
    const verdict = await this.reviewHook(ctx.revisable)({ path: ctx.path, label: basenameNoExt(ctx.path), before: ctx.before, after: ctx.after, savesBefore: true, check: () => null });
    if (verdict.action === "revise") return { revise: changeFeedbackText(verdict.feedback, { lang: getLang() }) };
    if (verdict.action !== "apply" || verdict.text === ctx.before) return null;
    return verdict.text;
  }

  /** „Stände dieser Datei“: Einzelstände und die Läufe der Frontmatter-Migration. */
  private versionOptions(): Omit<SnapshotBrowserOptions, "path"> {
    const strings = { lang: getLang() };
    return {
      pluginId: this.plugin.manifest.id,
      strings,
      runLabel: (run) => {
        if (run.manifest.origin === MIGRATION_RUN_ORIGIN) return t("versions.migrationRun");
        return run.manifest.origin.startsWith("restore:") ? resolveSnapshotBrowserStrings(strings).beforeRestore : run.manifest.origin;
      },
      onRestored: () => { this.refreshImgViews(); void this.desk.rescan(); },
    };
  }

  private backlinkLookup(): BacklinkLookup {
    return {
      resolvedLinks: this.app.metadataCache.resolvedLinks,
      frontmatterLinks: (notePath) => {
        const f = this.app.vault.getFileByPath(notePath);
        const cache = f !== null ? this.app.metadataCache.getFileCache(f) : null;
        return (cache?.frontmatterLinks ?? []).map(fl => ({ key: fl.key, link: fl.link }));
      },
      resolveLink: (link, fromPath) => this.linkedFile(link, fromPath)?.path ?? null,
      frontmatterValue: (notePath, key) => {
        const f = this.app.vault.getFileByPath(notePath);
        if (f === null) return null;
        const cache = this.app.metadataCache.getFileCache(f);
        if (!cache?.frontmatter) return null;
        const value: unknown = cache.frontmatter[key];
        return typeof value === "string" ? value : null;
      },
    };
  }

  /** Prüfnaht des GUI-Smoke (am Plugin-Objekt sichtbar). */
  makeImgViewDeps(): ImgToMdViewDeps {
    return {
      getActivePath: () => this.app.workspace.getActiveFile()?.path ?? null,
      scan: async (sourcePath: string): Promise<ImgItem[]> => {
        const lookup = this.backlinkLookup();
        const cls = classifySource(extOf(sourcePath));
        if (cls) {   // aktive Datei IST ein Bild/PDF → Selbst-Quelle
          const existingTranscriptPath = findExistingTranscript(lookup, sourcePath, this.fmMap()) ?? undefined;
          const existingDescriptionPath = findExistingDescription(lookup, sourcePath, this.fmMap()) ?? undefined;
          let pageCount: number | undefined;
          if (cls === "pdf") {
            try { pageCount = await this.pdf.pageCount(await this.app.vault.adapter.readBinary(sourcePath)); } catch { pageCount = 0; }
          }
          const item = buildSelfSourceItem(sourcePath, { pageCount, existingTranscriptPath, pdfMaxPages: this.settings.pdfMaxPages });
          if (item) item.existingDescriptionPath = existingDescriptionPath;
          return item ? [item] : [];
        }
        let content: string;
        try { content = await this.app.vault.adapter.read(sourcePath); } catch { return []; }
        const seen = new Set<string>();
        const items: ImgItem[] = [];
        for (const e of findImageEmbeds(content)) {
          if (seen.has(e.link)) continue; seen.add(e.link);
          const resolved = this.linkedFile(e.link, sourcePath);
          const existingTranscriptPath = resolved ? (findExistingTranscript(lookup, resolved.path, this.fmMap()) ?? undefined) : undefined;
          const existingDescriptionPath = resolved ? (findExistingDescription(lookup, resolved.path, this.fmMap()) ?? undefined) : undefined;
          if (e.kind === "pdf") {
            let pageCount = 0;
            if (resolved) {
              try { pageCount = await this.pdf.pageCount(await this.app.vault.adapter.readBinary(resolved.path)); } catch { pageCount = 0; }
            }
            const supported = pageCount > 0;
            const cappedTo = Math.min(pageCount, this.settings.pdfMaxPages);
            items.push({ raw: e.raw, link: e.link, ext: e.ext, supported, kind: "pdf", pageCount, range: { from: 1, to: cappedTo > 0 ? cappedTo : 1 }, existingTranscriptPath, existingDescriptionPath, embed: e.embed });
          } else {
            items.push({ raw: e.raw, link: e.link, ext: e.ext, supported: SUPPORTED_EXTS.includes(e.ext.toLowerCase()), kind: "image", existingTranscriptPath, existingDescriptionPath, embed: e.embed });
          }
        }
        return items;
      },
      transcribeStream: async (sourcePath, item, onContent, onReasoning, signal, page, onContentReset, hint) => {
        let filePath: string; let ext: string;
        if (item.selfSource) { filePath = sourcePath; ext = item.ext; }
        else {
          const resolved = this.linkedFile(item.link, sourcePath);
          if (!resolved) throw new Error(t("core.imageNotFound", item.link));
          filePath = resolved.path; ext = resolved.extension;
        }
        // Apple-Kurzbefehl-Weg (Spec Baustein 4): nur fuer Bilder, v1 ohne PDF — eine PDF-Quelle
        // laeuft unveraendert ueber den Vision-Weg unten. Kein Streaming: einmalige Lieferung
        // ueber denselben onContent-Callback, den auch der Vision-Weg nutzt (Karten-UI bleibt
        // unveraendert). Ein Fehler wirft, der bestehende Karten-Fehlerzustand faengt ihn auf.
        if (this.settings.ocrMethod === "shortcut" && item.kind !== "pdf") {
          const r = await this.extractTextViaOcr(filePath);
          if (typeof r !== "string") throw new Error(r.message);
          onContent(r);
          return { content: r, reasoning: "", model: "apple-shortcut" };
        }
        let dataUrl: string;
        if (item.kind === "pdf") {
          if ((item.range?.to ?? 1) - (item.range?.from ?? 1) + 1 > this.settings.pdfMaxPages) {
            throw new Error(t("core.pdfTooManyPages", item.pageCount ?? 0, this.settings.pdfMaxPages));
          }
          const scale = Platform.isMobile ? Math.min(this.settings.pdfRenderScale, 1.5) : this.settings.pdfRenderScale;
          const bytes = await this.app.vault.adapter.readBinary(filePath);
          // Ein Diagramm steht im Bild, nicht im Text-Layer.
          if (this.settings.pdfUseTextLayer && this.settings.promptPreset !== "mermaid") {
            // Extraktions-Fehler (kaputter/partieller Text-Layer) → "" → Fallback auf Render+OCR,
            // statt die Seite scheitern zu lassen (die das Vision-Modell evtl. gerettet hätte).
            let layerText = "";
            try { layerText = await this.pdf.extractPageText(bytes, page ?? 1); } catch { layerText = ""; }
            if (countNonWhitespace(layerText) >= PDF_TEXTLAYER_MIN_CHARS) {
              const fmt = t("pdf.textLayerPrompt");
              return this.callLlm([{ role: "user", content: `${withHint(fmt, hint)}\n\n${layerText}` }], streamHandlers(onContent, onReasoning, signal, onContentReset), true, FUNCTION_PDF_TEXT);
            }
          }
          dataUrl = await this.pdf.renderPage(bytes, page ?? 1, scale);
        } else {
          dataUrl = await this.imageDataUrl(filePath, ext);
        }
        const prompt = withHint(resolvePromptText(this.settings.promptPreset, this.settings.visionPrompt), hint);
        return this.callVision(dataUrl, prompt, streamHandlers(onContent, onReasoning, signal, onContentReset), true);
      },
      writeTranscripts: async (sourcePath, entries) => {
        const self = classifySource(extOf(sourcePath)) !== null;
        const selfDir = self ? this.app.fileManager.getNewFileParent(sourcePath).path : undefined;
        const destDir = resolveDestDir(this.settings.exportFolder, selfDir);
        const { results } = await this.withCrewHandover((io) => writeTranscripts(io, sourcePath, entries.map(e => ({ raw: e.item.raw, link: e.item.link, content: e.content, model: e.model, overwritePath: e.item.existingTranscriptPath, embed: e.item.embed, knownBody: e.knownBody, truncated: e.truncated, revisable: e.revisable })), { selfSource: self, destDir, map: this.fmMap() }));
        return results;
      },
      writePdf: async (sourcePath, raw, link, pages, overwritePath, embed, range, knownBody) => {
        const self = classifySource(extOf(sourcePath)) !== null;
        const selfDir = self ? this.app.fileManager.getNewFileParent(sourcePath).path : undefined;
        const destDir = resolveDestDir(this.settings.exportFolder, selfDir);
        return this.withCrewHandover((io) => writePdfTranscript(io, sourcePath, { raw, link }, pages, this.settings.pdfPageSeparator, overwritePath, embed, { selfSource: self, destDir, range, knownBody, map: this.fmMap() }));
      },
      describeStream: async (sourcePath, item, onContent, onReasoning, signal, onContentReset, hint) => {
        let filePath: string; let ext: string;
        if (item.selfSource) { filePath = sourcePath; ext = item.ext; }
        else {
          const resolved = this.linkedFile(item.link, sourcePath);
          if (!resolved) throw new Error(t("core.imageNotFound", item.link));
          filePath = resolved.path; ext = resolved.extension;
        }
        let dataUrl: string;
        if (item.kind === "pdf") {
          // Beschreiben-Modus kennt (anders als transcribeStream) keine einzelne Karten-Seite in der
          // Deps-Signatur — pragmatisch: erste Seite der gewählten Range (typischer Anwendungsfall
          // von "beschreiben" sind Einzelbilder, nicht mehrseitige Dokumente).
          const scale = Platform.isMobile ? Math.min(this.settings.pdfRenderScale, 1.5) : this.settings.pdfRenderScale;
          const bytes = await this.app.vault.adapter.readBinary(filePath);
          dataUrl = await this.pdf.renderPage(bytes, item.range?.from ?? 1, scale);
        } else {
          dataUrl = await this.imageDataUrl(filePath, ext);
        }
        const prompt = withHint(buildDescribePrompt(this.settings.describeTaxonomy, getLang()), hint);
        const r = await this.callLlm(this.imageMessages(dataUrl, prompt), streamHandlers(onContent, onReasoning, signal, onContentReset), true, FUNCTION_DESCRIBE);
        return { raw: r.content, reasoning: r.reasoning, model: r.model, finishReason: r.finishReason };
      },
      refine: async (base, steps, feedback, onContent, onReasoning, signal, onContentReset) => {
        const messages = buildRefineMessages(base, steps, feedback, t("refine.systemPrompt"));
        const handlers = streamHandlers(onContent, onReasoning, signal, onContentReset);
        const check = isOnlyMermaid(base) ? await createMermaidCheck() : null;
        if (!check) return this.callLlm(messages, handlers, true);
        return this.askMermaid(check, messages, handlers, (turns) => this.callLlm(turns, handlers, true));
      },
      getTaxonomy: () => this.settings.describeTaxonomy,
      writeDescriptions: async (sourcePath, entries) => {
        const self = classifySource(extOf(sourcePath)) !== null;
        const selfDir = self ? this.app.fileManager.getNewFileParent(sourcePath).path : undefined;
        const destDir = resolveDestDir(this.settings.exportFolder, selfDir);
        const { results } = await this.withCrewHandover((io) => writeDescriptions(
          io, sourcePath,
          entries.map(e => ({ link: e.item.link, category: e.category, tags: e.tags, prose: e.prose, model: e.model })),
          { selfSource: self, destDir, map: this.fmMap() },
        ));
        return results;
      },
      getMode: () => this.settings.mode,
      setMode: (m) => { this.settings.mode = m; void this.saveSettings(); },
      connectionStatus: async () => {
        const src = await this.checkConnection();
        // Nur mit Manager ein Grund: `strictChoice`, es springt keiner ein. Ohne Manager sagt die Zeile „offline“.
        const reason = src.kind === "manager" && src.config === null ? noEndpointText(resolveLlmConnectionStrings({ lang: getLang() }), src, src.reason ?? "") : undefined;
        return { ok: src.config !== null, endpoint: src.config?.url ?? null, ...(reason === undefined ? {} : { reason }) };
      },
      // Mit Manager gibt es keinen lokalen Rückfall — ohne aufgelösten Endpunkt bleibt die Liste leer.
      // Die Modellzeile (Kit model-bar) spricht die Verbindung direkt an. Mit Manager gehört das Modell zur Wahl (choice.model),
      // ohne Manager zur aktiven Zeile — beides macht die Verbindung.
      llm: this.llm,
      getModel: () => this.model,
      listPresets: () => PROMPT_PRESETS.map(id => ({ id, label: promptPresetLabel(id) })),
      getPreset: () => this.settings.promptPreset,
      setPreset: (id: string) => { this.settings.promptPreset = isPromptPreset(id) ? id : "default"; void this.saveSettings(); },
      thinkingState: () => this.thinkingState(),
      setThinkingLevel: (l: ThinkingLevel) => this.setThinkingLevel(l),
      openPath: this.openPath,
      usesEndpoint: (item, mode) => !(this.settings.ocrMethod === "shortcut" && mode === "transcribe" && item.kind !== "pdf"),
    };
  }

  private refreshImgViews(): void {
    for (const view of this.imgViews()) void view.refresh();
  }

  async activateImgMdView() {
    // Kit `openSidebarView`: vorhandenes Blatt aufdecken, sonst rechts anlegen und aufdecken (revealLeaf auch am neuen Blatt, sonst
    // entsteht die View im zugeklappten Split mit 0x0 px; gemessen 2026-08-30 im GUI-Smoke, Prüfpunkt A2).
    await openSidebarView(this.app.workspace, VIEW_TYPE_IMGMD);
  }

  /** Datei zu einem Link oder Embed-Ziel, wie Obsidian beim Klick auflöst (Kit `resolveLinkTarget`); `null`, wenn keine passt. */
  private linkedFile(link: string, sourcePath: string): TFile | null {
    const r = resolveLinkTarget(this.app, link, sourcePath);
    return r.ok ? r.file : null;
  }

  async saveSettings() { await this.plugin.saveData(this.settings); }

  /** Der Schalter „Statusleiste“ der Einstellungen. */
  setStatusBarVisible(on: boolean): void { this.desk.panelHost.setStatusBarVisible(on); }
}
