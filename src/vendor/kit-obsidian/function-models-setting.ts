// vendored from obsidian-kit@0.174.0, src/obsidian/function-models-setting.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/* Die zugeklappte Gruppe „Modell je Funktion“. Das Kit zeichnet nur Rahmen und Zeilen; die Modellwahl jeder Zeile (Liste,
 * Rückfall „wie Plugin“) zeichnet der Aufrufer in `render`, die Wahl selbst liegt in `LlmSettings.functions`
 * (`pure/llm-settings`). Ein Plugin mit nur einer Funktion bekommt nichts: dort ist die Wahl des Plugins schon die je Funktion. */
import { Notice, Setting, type SettingDefinitionRender } from "obsidian";
import { resolveModelChoice, type ModelChoice } from "../kit/model-choice";
import type { ModelListResult } from "../kit/model-list-cache";
import { collapsibleSection, type CollapsibleStorage } from "./collapsible";
import type { EndpointChoice } from "../kit/endpoint-source";
import { functionChoice, functionModelAt, withFunctionChoice, type FunctionChoices } from "../kit/llm-settings";
import type { LlmConnection } from "./llm-connection";
import { resolveLlmConnectionStrings } from "./llm-connection-strings";
import { renderModelPicker } from "./model-picker";

export interface FunctionModelRow {
  /** Stabile Kennung, dieselbe wie in LLM Lab und in `LlmSettings.functions`. */
  id: string;
  name: string;
  desc?: string;
  render(setting: Setting): void;
}

export interface FunctionModelsOptions {
  title: string;
  desc?: string;
  rows: readonly FunctionModelRow[];
}

/** Der Auf/Zu-Zustand lebt für die Laufzeit: ein Neuzeichnen der Seite klappt die Gruppe sonst wieder zu. */
const memoryStorage: CollapsibleStorage = (() => {
  const m = new Map<string, boolean>();
  return { getCollapsed: (k) => m.get(k), setCollapsed: (k, c) => { m.set(k, c); } };
})();

/** Zeichnet die Gruppe in `host`; `false`, wenn es weniger als zwei Funktionen gibt und nichts gezeichnet wurde.
 *  Der Konsument braucht `COLLAPSIBLE_CSS` (`obsidian/collapsible`). */
export function renderFunctionModels(host: HTMLElement, opts: FunctionModelsOptions): boolean {
  if (opts.rows.length < 2) return false;
  const body = collapsibleSection(host.createDiv({ cls: "okit-function-models" }), { title: opts.title, key: "function-models", storage: memoryStorage });
  if (opts.desc) body.createEl("p", { cls: "setting-item-description", text: opts.desc });
  for (const row of opts.rows) {
    const setting = new Setting(body).setName(row.name);
    if (row.desc) setting.setDesc(row.desc);
    row.render(setting);
  }
  return true;
}

/** Wo das Plugin die Wahl je Funktion hält: `functions` seiner Einstellungen. */
export interface FunctionChoiceStore {
  get(): FunctionChoices | undefined;
  set(next: FunctionChoices | undefined): void;
  save(): Promise<void>;
}

/** Der übliche Store: `functions` in den Einstellungen des Plugins, ohne Einträge fehlt das Feld. `settings` wird je Zugriff gefragt, weil ein Sync das
 *  Objekt austauscht. */
export function functionChoiceStore(settings: () => { functions?: FunctionChoices }, save: () => Promise<void>): FunctionChoiceStore {
  return {
    get: () => settings().functions,
    set: (next) => { const s = settings(); if (next) s.functions = next; else delete s.functions; },
    save,
  };
}

export interface FunctionModelPickerOptions {
  /** Die Verbindung des Plugins: die Liste kommt von dem Endpunkt, an den auch die Anfrage geht. */
  llm: Pick<LlmConnection, "models" | "endpointKey" | "subscribe">;
  /** Kennung der Funktion, dieselbe wie in LLM Lab. */
  id: string;
  choices: FunctionChoiceStore;
  /** Name der Zeile, als Beschriftung des Felds. */
  name: string;
  desc?: string;
  /** Name der leeren Wahl, etwa „Modell des Chats“. */
  emptyLabel: string;
  /** Ohne den `modelFilter` der Verbindung: für eine Funktion, die anderes braucht als das Plugin (Text statt Bild). */
  allModels?: boolean;
  lang?: "en" | "de";
}

/** Der jüngste Aufbau je Zeile: eine späte Antwort eines älteren zeichnet nichts mehr, und ein neuer meldet das Abo des alten ab. */
const drawing = new WeakMap<Setting, { turn: symbol; release(): void }>();

/** Das Feld einer Funktion in ihrer Zeile: Modelle des aktiven Endpunkts, vorn die leere Wahl. Geschickt wird das Modell mit
 *  `complete(…, { model: functionModelAt(functions, id, llm.endpointKey()) })`; der Endpunkt bleibt der des Plugins. **Die Wahl gilt nur an dem Endpunkt,
 *  an dem sie getroffen wurde**; wechselt er, solange die Zeile steht, zeichnet sie sich neu. Auch für eine einzelne Zeile außerhalb der Gruppe. */
export function renderFunctionModelPicker(setting: Setting, opts: FunctionModelPickerOptions): void {
  const { llm, choices } = opts;
  const texts = resolveLlmConnectionStrings({ lang: opts.lang ?? "en" });
  const st = texts.endpointSource;
  // Der Stand auf der Platte, solange Schreibvorgänge laufen: ein später Fehlschlag dreht eine neuere Wahl nicht zurück.
  let running = 0;
  let saved = functionChoice(choices.get(), opts.id);
  const store = async (choice: EndpointChoice): Promise<void> => {
    if (running === 0) saved = functionChoice(choices.get(), opts.id);
    running++;
    const next = withFunctionChoice(choices.get(), opts.id, choice);
    const mine = functionChoice(next, opts.id);
    choices.set(next);
    try {
      await choices.save();
      saved = mine;
    } catch (e) {
      const now = functionChoice(choices.get(), opts.id);
      if (now.model === mine.model && now.endpointId === mine.endpointId) choices.set(withFunctionChoice(choices.get(), opts.id, saved));
      throw e;
    } finally { running--; }
  };

  // Ohne auflösbaren Endpunkt gibt es nichts, wozu die Wahl nicht passt: die Zeile zeigt, was gespeichert ist, und nennt den Grund.
  const current = (key: string | undefined, reachable: boolean): string =>
    (key === undefined && !reachable ? functionChoice(choices.get(), opts.id).model?.trim() ?? "" : functionModelAt(choices.get(), opts.id, key));
  let drawnKey: string | undefined;
  const show = (choice: ModelChoice, key: string | undefined, noEndpoint = false): void => {
    setting.controlEl.empty();
    // Ohne Endpunkt bleibt die Beschreibung stehen und nennt den Grund dazu: „nicht erreichbar“ träfe nicht, wenn für diese Funktion gar keiner da ist.
    setting.setDesc([opts.desc, noEndpoint ? texts.noFunctionEndpoint : ""].filter(Boolean).join(" "));
    renderModelPicker({
      setting,
      choice: { ...choice, options: choice.options.map((o) => (o.value === "" ? { ...o, label: opts.emptyLabel } : o)) },
      ariaLabel: opts.name, placeholder: opts.emptyLabel,
      hint: noEndpoint ? "" : st.modelHint(choice.hintKey), savedSuffix: `(${st.savedSuffix})`, refreshTooltip: st.refreshModels,
      onPick: (picked) => {
        const model = picked.trim();
        if (model === functionModelAt(choices.get(), opts.id, key)) return;
        // Gebunden an den Endpunkt, dessen Modelle die Zeile zeigt, nicht an den, der beim Klick gerade gilt.
        void store(model === "" ? {} : { model, ...(key !== undefined ? { endpointId: key } : {}) })
          .catch(() => { new Notice(texts.request.saveFailed ?? st.saveFailed); return load(false); });
      },
      onRefresh: () => { void load(true); },
    });
  };
  const load = async (force: boolean): Promise<void> => {
    const turn = Symbol();
    drawing.set(setting, { turn, release });
    const args = { ...(force ? { force } : {}), ...(opts.allModels ? { unfiltered: true } : {}) };
    const list = await llm.models(args).catch((): ModelListResult => ({ models: [], reachable: false }));
    if (drawing.get(setting)?.turn !== turn) return;
    drawnKey = llm.endpointKey();
    show(resolveModelChoice({ ...list, current: current(drawnKey, list.reachable), allowEmpty: true }), drawnKey, !list.reachable && drawnKey === undefined);
  };

  drawing.get(setting)?.release();
  // `models()` löst selbst auf und meldet nur eine Änderung; der Vergleich hält die Zeile aus dem Kreis.
  const release = llm.subscribe(() => {
    if (setting.settingEl.isConnected === false) release();
    else if (llm.endpointKey() !== drawnKey) { drawnKey = llm.endpointKey(); void load(false); }
  });
  // Bis die Liste da ist (bei einem toten Endpunkt erst nach der Frist), steht der gespeicherte Wert gesperrt da.
  drawnKey = llm.endpointKey();
  const waiting = current(drawnKey, false);
  show({ mode: "locked", options: [{ value: waiting, label: waiting }], value: waiting, hintKey: "" }, drawnKey);
  void load(false);
}

/** Die Zeile einer einzelnen Funktion als deklarative Definition (Render-Hatch), etwa unter dem Verbindungs-Abschnitt; Name und Beschreibung stehen auch an
 *  der Definition (Suche). `llm` wird erst beim Zeichnen gefragt. */
export function functionModelSettingDefinition(
  opts: Omit<FunctionModelPickerOptions, "llm"> & { llm: () => FunctionModelPickerOptions["llm"] },
): SettingDefinitionRender {
  return { name: opts.name, desc: opts.desc ?? "", render: (setting) => { renderFunctionModelPicker(setting, { ...opts, llm: opts.llm() }); } };
}
