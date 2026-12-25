// vendored from obsidian-kit@0.171.1, src/apps/image-to-markdown/obsidian/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, PluginSettingTab, Setting, setIcon, Notice, type Plugin, type SettingDefinitionItem } from "obsidian";
import { clampPromptHistoryKeep, DEFAULT_PROMPT_HISTORY_KEEP, promptHistorySettingDefinitions } from "../../../kit-obsidian/prompt-history";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import { VisionClient } from "../core/vision-client";
import { modelVision } from "../../../kit/endpoint-source";
import { defaultLlmEndpoints } from "../../../kit/llm-settings";
import { resolveVisionProbe, visionDisplay, VISION_TEST_TOKEN, type VisionProbe } from "../core/capabilities";
import { t, getLang } from "../../../kit/i18n";
import { defaultVisionPrompt, SHIPPED_VISION_PROMPTS } from "../core/prompts";
import { normalizePromptOverride } from "../../../kit/prompt-override";
import { systemPromptSettingDefinition } from "../../../kit-obsidian/system-prompt-setting";
import type { PdfPageSeparator } from "../core/pdf-to-md";
import { DEFAULT_FM_MAP, type FrontmatterMap } from "../core/frontmatter-map";
import { settingsOverviewDefinitions, installSettingsOverviewRefresh, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { fieldMappingSettingDefinitions } from "../../../kit-obsidian/field-mapping-settings";
import { namedListSettingDefinition } from "../../../kit-obsidian/named-list-settings";
import { shortcutNameDefinition, shortcutTimeoutDefinition, timeoutUnits } from "../../../kit-obsidian/shortcut-settings";
import { DEFAULT_REQUEST_SETTINGS, type RequestSettings } from "../../../kit/sampling-profiles";
import { settingBodyHost, refreshSettingsTab } from "../../../kit-obsidian/settings_walker";
import { statusBarEnabled, statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";
import { crewPickerSettingDefinition } from "../../../kit-obsidian/crew-picker-setting";
import { fillMissingRowModels, migrateEndpointList, type EndpointConfig } from "../../../kit/endpoint_config";
import { FolderSuggest } from "../../../kit-obsidian/folder-suggest";
import type { EndpointChoice } from "../../../kit/endpoint-source";
import type { FunctionChoices } from "../../../kit/llm-settings";
import { functionChoiceStore, renderFunctionModelPicker, renderFunctionModels, type FunctionModelRow } from "../../../kit-obsidian/function-models-setting";
import type { SettingsLayout } from "../../../kit/shared-settings";

export const PROMPT_HISTORY_DEFAULT_FOLDER = "Image to Markdown/History";

export type { EndpointConfig };

/** Endpoint-Liste aus geladenen Settings → `EndpointConfig[]`. Deckt drei Alt-Stände ab:
 *  das ur-alte Einzelfeld `visionEndpoint`, die String-Liste `visionEndpoints` (bis 0.18.x)
 *  und bereits migrierte Configs. Delegiert an das Kit; hier bleibt nur die Feld-Zuordnung. */
export function migrateEndpoints(
  saved: { visionEndpoint?: string; visionEndpoints?: (string | EndpointConfig)[] } | null | undefined,
): EndpointConfig[] {
  return migrateEndpointList(saved?.visionEndpoint, saved?.visionEndpoints);
}

/** Das globale Modell `visionModel` ist abgeschafft (Welle 17): der Altwert geht einmal in jede Zeile ohne
 *  Modell. Aufruf NACH `migrateEndpoints` und dem Einsetzen der Default-Zeile; danach entfernt der Aufrufer
 *  den Schluessel aus den geladenen Settings, sonst fuellt jeder Start eine vom Nutzer geleerte Zeile
 *  wieder auf. `changed`: der Schluessel stand in den Rohdaten, also einmal neu speichern. */
export function migrateVisionModel(
  saved: { visionModel?: unknown } | null | undefined,
  endpoints: readonly EndpointConfig[],
): { endpoints: EndpointConfig[]; changed: boolean } {
  return { endpoints: fillMissingRowModels(endpoints, saved?.visionModel), changed: saved != null && "visionModel" in saved };
}

/** Funktionen mit wählbarem Modell. Umwandeln ist die Aufgabe des Plugins selbst und nimmt dessen Modell. */
export const FUNCTION_PDF_TEXT = "pdf-text";
export const FUNCTION_DESCRIBE = "describe";

export interface ImageToMarkdownSettings {
  visionEndpoints: EndpointConfig[];
  /** Wahl gegenüber dem LLM Endpoint Manager (Endpunkt + Modell). Leer = automatisch. Nur
   *  relevant, solange der Manager installiert ist; sonst gilt `visionEndpoints` + `visionModel`. */
  choice: EndpointChoice;
  /** Eigenes Modell je Funktion ({@link FUNCTION_PDF_TEXT}, {@link FUNCTION_DESCRIBE}); fehlt, wenn keine gewählt ist. */
  functions?: FunctionChoices;
  visionPrompt: string;
  promptPreset: string;
  pdfMaxPages: number;
  pdfRenderScale: number;
  pdfPageSeparator: PdfPageSeparator;
  pdfUseTextLayer: boolean;
  /** Anfrage-Einstellungen (Sampling-Profil, Modus `transform`): Denkstufe und Ueberschreibungen je
   *  Familie. Ersetzt das Altfeld `suppressThinking` (migriert in `request_params.ts`). */
  request: RequestSettings;
  /** Statusleisten-Eintrag, solange ein Lauf ohne offenes Fenster läuft oder ein Ergebnis wartet. */
  showStatusBar?: boolean;
  /** Aufbau der Einstellungsseite (Kit `settings-overview`): Menü mit Sprungmarken, Unterseiten oder eine Seite. */
  settingsLayout: SettingsLayout;
  describeTaxonomy: string[];
  frontmatterMap: FrontmatterMap;
  /** Zielordner für neue Transkript-/Beschreibungs-Notizen; leer = neben der Quellnotiz
   *  (Default-Verhalten, s. `resolveDestDir` in img_to_md.ts). */
  exportFolder: string;
  /** Crew von vault-crews, die neue Notizen bekommt; leer = keine Übergabe. */
  handoverCrew: string;
  mode: "transcribe" | "describe";
  /** Auftrags-Verlauf (Kit `prompt-history`): Ordner (leer = Vorgabe) und Aufbewahrung; 0 = aus. */
  promptHistoryFolder: string;
  promptHistoryKeep: number;
  /** OCR-Weg für Bilder (Spec Baustein 4): "vision" ist der bestehende Vision-LLM-Weg,
   *  "shortcut" die Apple-Kurzbefehl-Brücke (kein Streaming, reines OCR, ohne LLM-Endpunkt,
   *  v1 ohne PDF). */
  ocrMethod: "vision" | "shortcut";
  ocrShortcutName: string;
  ocrTimeoutMs: number;
}

/** Default-Settings zur Aufrufzeit (nach setLang) — der Default-Prompt folgt der UI-Sprache. */
export function defaultSettings(): ImageToMarkdownSettings {
  return {
    visionEndpoints: defaultLlmEndpoints(),
    choice: {},
    visionPrompt: "",   // leer = der mitgelieferte Text gilt (Kit-Vertrag der Systemprompt-Zeile)
    promptPreset: "default",
    pdfMaxPages: 25,
    pdfRenderScale: 2.0,
    pdfPageSeparator: "comment",
    pdfUseTextLayer: true,
    request: structuredClone(DEFAULT_REQUEST_SETTINGS),
    showStatusBar: true,
    settingsLayout: "jump",
    // Folgt der Sprache beim Anlegen; eine gespeicherte Liste bleibt, wie sie ist (mergeSettings: gespeichert schlaegt Default).
    describeTaxonomy: t("taxonomy.default").split("|"),
    frontmatterMap: { ...DEFAULT_FM_MAP },
    exportFolder: "",
    handoverCrew: "",
    mode: "transcribe",
    promptHistoryFolder: "",
    promptHistoryKeep: DEFAULT_PROMPT_HISTORY_KEEP,
    ocrMethod: "vision",
    ocrShortcutName: "Extract Text (Obsidian)",
    ocrTimeoutMs: 30000,
  };
}

/** Frontmatter-Mapping aus geladenen Settings: fehlende Keys werden aus DEFAULT_FM_MAP
 *  aufgefüllt. Load-bearing wegen des Shallow-Merges in mergeSettings() (vendor/kit/settings.ts):
 *  ein gespeichertes Teil-`frontmatterMap` ersetzt per Object.assign das GESAMTE Default-Objekt,
 *  nicht nur die vorhandenen Keys — ohne diesen Backfill blieben neu hinzugekommene Keys
 *  `undefined`, sobald data.json ein älteres/unvollständiges Mapping enthält. */
export function fmMapFromSettings(s: { frontmatterMap?: Partial<FrontmatterMap> }): FrontmatterMap {
  return { ...DEFAULT_FM_MAP, ...(s.frontmatterMap ?? {}) };
}

// 1x1-PNG-Fallback, falls Canvas/DOM nicht verfügbar (z.B. Test-Umgebung ohne 2d-Context).
const FALLBACK_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** Kleines PNG mit dem Token (für den aktiven Vision-Test). Canvas → Data-URL; Fallback bei fehlendem DOM. */
export function makeVisionTestImage(token: string = VISION_TEST_TOKEN): string {
  try {
    // Globales createEl (nicht node.createEl): die Node-Methode HÄNGT das Element an
    // ("append it to this node") — activeDocument.createEl("canvas") wirft dadurch
    // HierarchyRequestError. Die freie Funktion liefert ein detached Element, und genau
    // das braucht ein Offscreen-Canvas, das nie ins DOM soll.
    const canvas = createEl("canvas");
    canvas.width = 160; canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return FALLBACK_PNG;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000000"; ctx.font = "bold 40px sans-serif"; ctx.textBaseline = "middle";
    ctx.fillText(token, 16, 34);
    return canvas.toDataURL("image/png");
  } catch {
    return FALLBACK_PNG;
  }
}

/** Das, was der Tab vom Besitzer des Zustands braucht (`ImageToMarkdownApp`). */
export interface ImageSettingsHost {
  settings: ImageToMarkdownSettings;
  llm: LlmConnection;
  /** Das Modell für jeden Vision-Aufruf. */
  readonly model: string;
  /** Der offene Tab hängt hier die Fähigkeits-Anzeige ein. */
  onSourceResolved?: () => void;
  saveSettings(): Promise<void>;
  /** Der Verlauf-Knopf offener Ansichten folgt der Aufbewahrung. */
  refreshHistoryControls(): void;
  setStatusBarVisible(on: boolean): void;
  testVision(model: string, dataUrl: string): Promise<boolean>;
  offerFmMigration(oldMap: FrontmatterMap, newMap: FrontmatterMap): Promise<void>;
}

/** Grenzen des Kurzbefehl-Zeitlimits in Millisekunden; die Zeile zeigt sie in Sekunden (D8). */
const OCR_TIMEOUT_MS = { min: 1000, max: 300000 } as const;

export class ImageToMarkdownSettingTab extends PluginSettingTab {
  private confirmedModels = new Set<string>();
  /** Von der Capability-Hatch gesetzt; das Modell-Dropdown ruft sie nach einem Wechsel. */
  private showCaps: (model: string) => void = () => { /* bis die Capability-Zeile gerendert ist */ };

  /** D8: Zeitlimit in Sekunden anzeigen, in Millisekunden unter dem alten Schlüssel speichern (keine Migration). */
  private readonly units = timeoutUnits({ ocrTimeoutMs: "ms" });

  constructor(app: App, plugin: Plugin, private readonly owner: ImageSettingsHost) {
    super(app, plugin);
    installSettingsOverviewRefresh(this, () => this.areas(), plugin);
  }

  /** Vertragspflicht der Kit-Verbindung: `hideSettings()` verwirft die Modell-Listen des Tabs. Ohne
   *  das bliebe ein einmal als „nicht erreichbar“ gemessener Endpunkt die restliche Sitzung so
   *  stehen — wer seinen LLM-Server danach startet und die Einstellungen neu öffnet, sähe dauerhaft
   *  den alten Zustand, und kein Test schlüge an. */
  hide(): void {
    this.owner.llm.hideSettings();
    this.owner.onSourceResolved = undefined;
    super.hide();
  }

  /** Probe der Settings-UI (Fähigkeits-Anzeige): gegen den aufgelösten Endpunkt, GANZE Config, weil
   *  der Schlüssel nach dem Schlüsselbund-Umzug nicht mehr in den Settings steht, sondern nur in
   *  `(await llm.resolve()).config`. Ohne Endpunkt (z. B. Manager ohne Eintrag) bleibt die URL leer. */
  /** Sagt der Endpoint Manager „kein Vision“, gilt das; sonst („yes“, „unknown“, ohne Manager) prüft wie bisher der Server bzw. der Modellname. */
  private async visionOf(model: string): Promise<VisionProbe> {
    const r = await this.owner.llm.resolve();
    if (modelVision(model, r.models) === "no") return "no";
    if (r.config === null) return resolveVisionProbe(null, model);   // ohne Endpunkt gibt es niemanden zu fragen
    return new VisionClient(r.config.url, r.config.apiKey, r.config.allowInsecureHttp).visionProbe(model);
  }

  // ── Die eine Wahrheit ──────────────────────────────────────────────────────
  // Der Host zeichnet aus dieser Struktur (Floor 1.15.1, kein `display()`); nur so
  // erscheinen die Einstellungen in der Settings-Suche. Die Seite baut die Kit-Übersicht aus den
  // Bereichen von `areas()` (Hilfe-Zeile oben, ab 20 Zeilen eine Unterseite je Bereich).
  // Beim erneuten Zeigen laufen die `render`-Hatches neu („Letzte Anfrage“ und Abweichungen sind dann aktuell).
  //
  // Zeilen mit generischem Control sind deklarativ; alles Stateful (Endpunkt-Liste mit
  // Live-Erreichbarkeit, asynchron befülltes Modell-Dropdown) sind `render`-Hatches.
  getSettingDefinitions(): SettingDefinitionItem[] {
    return settingsOverviewDefinitions({
      help: { repo: "image-to-markdown" }, areas: this.areas(), lang: this.lang(),
      layout: {
        tab: this,
        value: () => this.owner.settings.settingsLayout,
        onChange: async (v) => {
          const before = this.owner.settings.settingsLayout;
          this.owner.settings.settingsLayout = v;
          // Scheitert das Speichern, gilt weiter der gespeicherte Stand (der Baustein meldet den Fehler und zeichnet neu).
          try { await this.owner.saveSettings(); } catch (e) { this.owner.settings.settingsLayout = before; throw e; }
        },
      },
    });
  }

  private lang(): "en" | "de" { return getLang() === "de" ? "de" : "en"; }

  /** Die Bereiche der Seite: Fachbereiche des Plugins, dann die festen (Ablage, Darstellung, Verbindung). */
  private areas(): SettingsArea[] {
    const lang = this.lang();
    const s = this.owner.settings;
    return [
      {
        kind: "fach", name: t("settings.area.read.name"), desc: t("settings.area.read.desc"),
        displayValue: () => t(s.ocrMethod === "shortcut" ? "settings.ocrMethod.shortcut" : "settings.ocrMethod.vision"),
        items: [
          this.promptRow(),
          { name: t("settings.ocrMethod.name"), desc: t("settings.ocrMethod.desc"),
            control: { type: "dropdown", key: "ocrMethod", options: {
              vision: t("settings.ocrMethod.vision"),
              shortcut: t("settings.ocrMethod.shortcut"),
            } } },
          // K2/D8: Name und Zeitlimit des Kurzbefehls aus dem Kit; `min`/`max`/`defaultValue` sind Sekunden, gespeichert wird in Millisekunden (`units`).
          // Nur beim Kurzbefehl-Weg sichtbar (`visible` statt Weglassen: die Zeilenzahl und damit die Gestalt der Seite bleiben gleich).
          { ...shortcutNameDefinition({ key: "ocrShortcutName", defaultName: defaultSettings().ocrShortcutName, desc: t("settings.ocrShortcutName.desc"), lang }), visible: () => this.owner.settings.ocrMethod === "shortcut" },
          { ...shortcutTimeoutDefinition({ key: "ocrTimeoutMs", defaultSeconds: defaultSettings().ocrTimeoutMs / 1000, minSeconds: OCR_TIMEOUT_MS.min / 1000, maxSeconds: OCR_TIMEOUT_MS.max / 1000, desc: t("settings.ocrTimeoutMs.desc"), lang }), visible: () => this.owner.settings.ocrMethod === "shortcut" },
          this.taxonomyList(),
        ],
      },
      {
        kind: "fach", name: t("settings.area.pdf.name"), desc: t("settings.area.pdf.desc"),
        items: [
          // min/max sind die UI-Seite derselben Grenze, die setControlValue erzwingt; die
          // Prüfung dort bleibt die verbindliche.
          { name: t("settings.pdfMaxPages.name"), desc: t("settings.pdfMaxPages.desc"),
            control: { type: "number", key: "pdfMaxPages", min: 1, max: 500, defaultValue: 25 } },
          { name: t("settings.pdfRenderScale.name"), desc: t("settings.pdfRenderScale.desc"),
            control: { type: "slider", key: "pdfRenderScale", min: 1, max: 4, step: 0.5 } },
          { name: t("settings.pdfPageSep.name"), desc: t("settings.pdfPageSep.desc"),
            control: { type: "dropdown", key: "pdfPageSeparator", options: {
              comment: t("settings.pdfPageSep.comment"),
              heading: t("settings.pdfPageSep.heading"),
              rule: t("settings.pdfPageSep.rule"),
              pagebreak: t("settings.pdfPageSep.pagebreak"),
              none: t("settings.pdfPageSep.none"),
            } } },
          { name: t("settings.pdfUseTextLayer.name"), desc: t("settings.pdfUseTextLayer.desc"),
            control: { type: "toggle", key: "pdfUseTextLayer" } },
        ],
      },
      {
        kind: "fach", name: t("settings.fmMap.heading"), desc: t("settings.area.fm.desc"),
        items: [
          // Reine Beschreibungszeile ohne eigenen Namen: der Walker setzt den Namen nur, wenn er nicht leer ist.
          { name: "", desc: t("settings.fmMap.desc"), render: () => { /* nur Text */ } },
          ...this.fmMappingRows(),
        ],
      },
      {
        kind: "storage",
        items: [
          { name: t("settings.exportFolder.name"), desc: t("settings.exportFolder.desc"),
            render: (row: Setting) => { this.renderExportFolder(row); } },
          crewPickerSettingDefinition({
            app: this.app,
            value: this.owner.settings.handoverCrew,
            onChange: async (id) => { this.owner.settings.handoverCrew = id ?? ""; await this.owner.saveSettings(); },
            strings: { lang },
          }),
          ...promptHistorySettingDefinitions({
            app: this.app, lang,
            folder: () => this.owner.settings.promptHistoryFolder,
            keep: () => this.owner.settings.promptHistoryKeep,
            defaultFolder: PROMPT_HISTORY_DEFAULT_FOLDER,
            configDir: this.app.vault.configDir,
            onChange: async (key, value) => {
              if (key === "folder") this.owner.settings.promptHistoryFolder = String(value);
              else this.owner.settings.promptHistoryKeep = clampPromptHistoryKeep(value);
              await this.owner.saveSettings();
              this.owner.refreshHistoryControls();
            },
          }),
        ],
      },
      {
        kind: "appearance",
        items: [
          // Kit-Baustein Statusleisten-Eintrag (UI-STANDARD § 8): Schalter für den Eintrag, solange ein Lauf ohne offenes Fenster läuft oder ein Ergebnis wartet.
          statusBarSettingDefinition({
            value: () => statusBarEnabled(this.owner.settings.showStatusBar),
            onChange: async (v) => {
              this.owner.settings.showStatusBar = v;
              this.owner.setStatusBarVisible(v);
              await this.owner.saveSettings();
            },
            strings: { lang },
          }),
        ],
      },
      {
        kind: "connection",
        items: [
          // Quelle, lokale Liste und Abschnitt „Anfrage“ zeichnet die Kit-Verbindung in einem Zug.
          { name: t("settings.endpoints.name"), desc: t("settings.endpoints.desc"),
            render: (row: Setting) => { this.renderConnection(row); } },
          { name: t("settings.capability.name"),
            render: (row: Setting) => { this.renderCapability(row); } },
          { name: t("settings.functions.name"), desc: t("settings.functions.desc"), aliases: [t("settings.functions.describe.name"), t("settings.functions.pdfText.name")],
            render: (row: Setting) => { this.renderFunctionGroup(row); } },
        ],
      },
    ];
  }

  /** K6: die Kategorien als Liste, eine Zeile je Kategorie, Bearbeiten im Fenster. Reine Namensliste: `{ name }` je Eintrag, gespeichert wird weiter `string[]` (Datenform unverändert). */
  private taxonomyList(): SettingDefinitionItem {
    return namedListSettingDefinition<{ name: string }>({
      app: this.app,
      heading: t("settings.taxonomy.heading"),
      lang: this.lang(),
      items: () => this.owner.settings.describeTaxonomy.map((name) => ({ name })),
      onChange: async (list) => {
        this.owner.settings.describeTaxonomy = list.map((e) => e.name.trim()).filter((n) => n !== "");
        await this.owner.saveSettings();
      },
      update: () => { refreshSettingsTab(this); },
      name: (e) => e.name,
      fields: [{ type: "text", key: "name", label: t("settings.taxonomy.name"), desc: t("settings.taxonomy.desc"), required: true }],
      createItem: () => ({ name: "" }),
    });
  }

  /** K7: eine Zeile je Frontmatter-Feld (Schlüssel-Textfeld mit Standard als Platzhalter). Ein geänderter Schlüssel kann eine vaultweite Migration auslösen: `offerFmMigration` fragt vorher per Fenster
   *  und speichert selbst; bei „Abbrechen“ bleibt der gespeicherte Stand, und die Zeile zeigt ihn wieder. Gelesen wird über `fmMapFromSettings`, weil ein älteres `data.json` Lücken haben kann. */
  private fmMappingRows(): SettingDefinitionItem[] {
    const fields: Array<[keyof FrontmatterMap, string]> = [
      ["sourceImage", "settings.fmMap.sourceImage"],
      ["sourcePdf", "settings.fmMap.sourcePdf"],
      ["sourceNote", "settings.fmMap.sourceNote"],
      ["category", "settings.fmMap.category"],
      ["tags", "settings.fmMap.tags"],
      ["authorTranscribed", "settings.fmMap.authorTranscribed"],
      ["authorDescribed", "settings.fmMap.authorDescribed"],
      ["created", "settings.fmMap.created"],
      ["pages", "settings.fmMap.pages"],
      ["truncated", "settings.fmMap.truncated"],
      ["kindKey", "settings.fmMap.kindKey"],
      ["kindTranscript", "settings.fmMap.kindTranscript"],
      ["kindDescription", "settings.fmMap.kindDescription"],
    ];
    return fieldMappingSettingDefinitions({
      lang: this.lang(),
      fields: fields.map(([id, labelKey]) => ({
        id, label: t(labelKey), defaultKey: DEFAULT_FM_MAP[id],
        key: () => fmMapFromSettings(this.owner.settings)[id],
        // Die Werte für „Art“ sind Werte, keine Schlüssel: sie dürfen gleich lauten.
        ...(id === "kindTranscript" || id === "kindDescription" ? { checkDuplicates: false } : {}),
      })),
      onKeyChange: async (id, key) => {
        const oldMap = fmMapFromSettings(this.owner.settings);
        await this.owner.offerFmMigration(oldMap, { ...oldMap, [id]: key });
      },
      // Kein eigenes onError: die Kit-Notice sagt dem Nutzer, dass der Schlüssel nicht übernommen wurde (ein Log allein ließe das Feld still zurückspringen).
    });
  }

  // ── Werte-Brücke für die deklarativen Controls ────────────────────────────
  getControlValue(key: string): unknown {
    return this.units.toDisplay(key, (this.owner.settings as unknown as Record<string, unknown>)[key]);
  }

  async setControlValue(key: string, rawValue: unknown): Promise<void> {
    const value = this.units.toStored(key, rawValue);
    const settings = this.owner.settings as unknown as Record<string, unknown>;
    // Zahlenfelder: ungültige oder unsinnige Eingaben werden verworfen statt gespeichert, sonst landet
    // NaN in den Settings und die PDF-Schleife läuft ins Leere.
    if (key === "pdfMaxPages") {
      const n = Number(value);
      if (!Number.isFinite(n) || n <= 0) return;
      settings[key] = Math.min(Math.floor(n), 500);
    } else if (key === "ocrTimeoutMs") {
      const n = Number(value);
      if (!Number.isFinite(n) || n <= 0) return;
      // Dieselben Grenzen wie die Zeile (1 bis 300 s): unter einer Sekunde liefe der Kurzbefehl praktisch immer ins Zeitlimit.
      settings[key] = Math.max(OCR_TIMEOUT_MS.min, Math.min(Math.floor(n), OCR_TIMEOUT_MS.max));
    } else {
      settings[key] = value;
    }
    await this.owner.saveSettings();
  }

  // ── Render-Hatches ───────────────────────────────────────────────────────

  /** Endpunkt-Quelle, lokale Liste und Abschnitt „Anfrage“ — die verbindlichen §8-Bausteine aus dem Kit,
   *  gezeichnet von `createLlmConnection().renderSettings` in EINEM eigenen Host (es leert ihn beim
   *  Neuzeichnen, nie den ganzen Tab). Die Kit-Texte kommen in der App-Sprache; was das Plugin anders
   *  sagt, wäre ein Teil-Bündel. */
  private renderConnection(setting: Setting): void {
    const host = settingBodyHost(setting);
    this.owner.llm.renderSettings(host, { lang: getLang() });
  }

  /** „Modell je Funktion“: Beschreiben und eingebetteter PDF-Text. Der PDF-Text geht ohne Bild an das Modell, seine Liste zeigt deshalb auch reine Textmodelle. */
  private renderFunctionGroup(setting: Setting): void {
    const { owner } = this;
    const choices = functionChoiceStore(() => owner.settings, () => owner.saveSettings());
    const row = (id: string, name: string, desc: string, allModels = false): FunctionModelRow => ({
      id, name, desc,
      render: (s) => { renderFunctionModelPicker(s, { llm: owner.llm, id, choices, name, desc, emptyLabel: t("settings.functions.empty"), allModels, lang: getLang() }); },
    });
    renderFunctionModels(settingBodyHost(setting), {
      title: t("settings.functions.name"), desc: t("settings.functions.desc"),
      rows: [
        row(FUNCTION_DESCRIBE, t("settings.functions.describe.name"), t("settings.functions.describe.desc")),
        row(FUNCTION_PDF_TEXT, t("settings.functions.pdfText.name"), t("settings.functions.pdfText.desc"), true),
      ],
    });
  }

  /** Export-Ordner: Textfeld mit Ordner-Autocomplete (Kit-`FolderSuggest`), leer = neben der
   *  Quellnotiz. */
  private renderExportFolder(setting: Setting): void {
    setting.addText(tx => {
      tx.setPlaceholder(t("settings.exportFolder.placeholder")).setValue(this.owner.settings.exportFolder);
      new FolderSuggest(this.app, tx.inputEl);   // FolderSuggest.selectSuggestion() feuert "input" selbst (s. dortiger Kopfkommentar)
      tx.onChange(async (v: string) => { this.owner.settings.exportFolder = v.trim(); await this.owner.saveSettings(); });
    });
  }

  /** Vision-Fähigkeit: Icon + Text (Bedeutung nie über Farbe allein) + aktiver Test. */
  private renderCapability(setting: Setting): void {
    const capEl = setting.descEl.createSpan({ cls: "img2md-cap" });
    const capIcon = capEl.createSpan();
    const capText = capEl.createSpan();
    const renderCap = (c: VisionProbe): void => {
      const d = visionDisplay(c);
      capIcon.empty(); setIcon(capIcon, d.icon);
      capText.setText(" " + d.text);
      capEl.toggleClass("is-ok", d.state === "ok");
      capEl.toggleClass("is-error", d.state === "error");
    };
    this.showCaps = (model: string): void => {
      if (this.confirmedModels.has(model)) { renderCap("confirmed"); return; }
      void this.visionOf(model).then(renderCap);
    };
    setting.addButton(b => b.setButtonText(t("settings.testVision")).onClick(async () => {
      const model = this.owner.model;
      b.setDisabled(true);
      try {
        const ok = await this.owner.testVision(model, makeVisionTestImage());
        if (ok) { this.confirmedModels.add(model); renderCap("confirmed"); } else { renderCap("no"); }
      } catch {
        new Notice(t("settings.endpointUnreachable"));
      } finally {
        b.setDisabled(false);
      }
    }));
    this.showCaps(this.owner.model);
    // Das Modell steht in der Endpunkt-Zeile: ändert sich die Auflösung, folgt die Anzeige.
    // Nur bei geändertem Modell: `showCaps` löst selbst auf (`probe`), ein bedingungsloser Aufruf liefe im Kreis.
    let angezeigt = this.owner.model;
    this.owner.onSourceResolved = () => {
      const m = this.owner.model;
      if (m === angezeigt) return;
      angezeigt = m;
      this.showCaps(m);
    };
  }

  /** Vision-Prompt als Systemprompt-Zeile des Kits (volle Breite, „Mitgelieferten Prompt bearbeiten“, Kopieren, Zurücksetzen). Der Wert wird erst beim Zeichnen gelesen, damit ein neu gezeichneter Tab den gespeicherten Stand zeigt. */
  private promptRow(): SettingDefinitionItem {
    const options = () => ({
      value: normalizePromptOverride(this.owner.settings.visionPrompt, defaultVisionPrompt(), SHIPPED_VISION_PROMPTS),
      shipped: defaultVisionPrompt(),
      legacy: SHIPPED_VISION_PROMPTS,
      onChange: async (v: string) => { this.owner.settings.visionPrompt = v; await this.owner.saveSettings(); },
      strings: { lang: this.lang(), name: t("settings.prompt.name"), desc: t("settings.prompt.desc") },
    });
    return { ...systemPromptSettingDefinition(options()), render: (row: Setting) => { void systemPromptSettingDefinition(options()).render(row, undefined as never); } };
  }
}
