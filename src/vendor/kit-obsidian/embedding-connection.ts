// vendored from obsidian-kit@0.174.0, src/obsidian/embedding-connection.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die Embedding-Anbindung eines Fachplugins (`createLlmConnection({ capability: "embedding" })`): Endpunkt-Quelle (Manager oder
 *  lokale Liste mit Schlüsselbund), gemerkte Auflösung mit Index-Passung, Modellliste, ein `Embedder` (code-kit) und der
 *  Settings-Abschnitt für Quelle und Liste. Schmaler als die Chat-Verbindung: kein Modus, kein Anfrage-Abschnitt, kein Streaming,
 *  kein Sampling.
 *
 *  **Auswahl der lokalen Liste in Durchgängen** (Zustand der Auflösung in Klammern):
 *  1. erste Zeile, die erreichbar ist, ein Modell trägt und `accept` besteht → `active`;
 *  2. sonst die erste erreichbare mit Modell — der bewusste Modellwechsel gewinnt (`skipped-model`, `skipped` nennt jede
 *     erreichbare Zeile, die `accept` abgelehnt hat);
 *  3. sonst die erste erreichbare ohne Modell (`no-model`; sie ist nie `active`, ein leeres Modell würde `embedding_model: ""`
 *     stempeln und den Modell-Guard abschalten);
 *  4. sonst keine (`no-endpoint`).
 *  Mit Manager entscheidet der Manager auch über „kein Endpunkt“ (kein Rückfall auf die lokale Liste). Der Manager liefert ein
 *  Standardmodell je Endpunkt; lehnt `accept` es ab (`skipped-model`) und trägt die Wahl des Nutzers **kein Modell**, sucht die
 *  Verbindung (seit 0.61.0) in Listenreihenfolge den ersten erreichbaren Manager-Endpunkt, der ein Modell anbietet, das `accept`
 *  annimmt — Modelle aus der Tabelle des Eintrags (mit Alias, `accept` sieht die gesendete Schreibweise), ohne Tabelle aus
 *  `api.models`. Eine ausdrückliche Modellwahl wird nie überstimmt, eine ausdrückliche Endpunktwahl begrenzt die Suche auf diesen
 *  Endpunkt. Findet sich nichts, bleibt es bei `skipped-model` auf dem Standard. `skipped` nennt weiter, was der Standard ablehnte.
 *
 *  `accept(cfg, model)` ist eine Closure des Plugins über den Index-Stand (`manifest.embedding_model`): das Kit kennt den
 *  Index nicht. `model` ist das Modell der Zeile bzw. beim Manager die aufgelöste Schreibweise (`sentModel`, nie `config.model`
 *  des Managers). Ein leeres Modell fragt `accept` nicht.
 *
 *  `embedder()` liefert EINE stabile Fassade (der `LiveIndexer` hält sie per Referenz): jeder `embed`-Aufruf nimmt die gemerkte
 *  Auflösung, baut den Client neu, sobald sich Endpunkt, Schlüssel oder Modell geändert haben, und WIRFT `EmbeddingError`
 *  Kind `no-endpoint` ohne nutzbaren Endpunkt (kein leeres Ergebnis: der Aufrufer läse `[]` als leere Antwort). Der Client
 *  entsteht nie ohne aufgelösten Endpunkt (code-kit schickte sonst eine relative URL an den Transport).
 *
 *  Grenze von `requestUrl`: weder Frist noch Abbruch. Der Client hört auf zu WARTEN, die Anfrage läuft im Hintergrund zu Ende
 *  und ihre Antwort verfällt. Schlüssel: nur im Schlüsselbund (`hydrateLocalEndpoints`); hydrierte Kopien gehen nie in `persist`.
 *
 *  Vertrag an `persist`: es übernimmt den Patch SYNCHRON in die Settings (wie bei der Chat-Verbindung). */
import { requestUrl, Setting, type App } from "obsidian";
import { normalizeEndpoint } from "../kit/endpoint";
import type { EndpointConfig } from "../kit/endpoint_config";
import { createModelListCache, type ModelListResult } from "../kit/model-list-cache";
import { createEmbeddingClient, EmbeddingError, type EmbedTransport, type Embedder } from "../kit/embeddings-client";
import type { TimeoutTimers } from "../kit/timeout";
import { describeModel, resolveEndpointSource, type EndpointChoice, type EndpointSourceResult, type LlmEndpointManagerApi } from "../kit/endpoint-source";
import { realClock, type ClockPort } from "./clock";
import { postWithoutForeignRedirect, fetchWithoutRedirect, hasCredentials } from "./safe-redirect-request";
import { buildEndpointList } from "./endpoint-list";
import { prepareLocalEndpoints } from "./endpoint-secrets";
import { createEndpointPlumbing, managerModelList } from "./endpoint-plumbing";
import { buildEndpointSourceSection, findEndpointManager } from "./endpoint-source";
import { LLM_CONNECTION_STRINGS_DE, LLM_CONNECTION_STRINGS_EN, resolveLlmConnectionStrings, type LlmConnectionStringsOverride } from "./llm-connection-strings";
import type { LlmConnectionStrings } from "./llm-connection";

export interface EmbeddingConnectionSettings { endpoints: EndpointConfig[]; choice?: EndpointChoice }

/** `true` = die Zeile passt zum Index; sonst der Text für die Anzeige („Index: <modell>“). */
export type EmbeddingAccept = true | { skip: string };

export interface EmbeddingConnectionOptions {
  app: App;
  pluginId: string;
  caller: string;
  capability: "embedding";
  /** Kein Ersatz für einen ausdrücklich gewählten Manager-Endpunkt, den der Manager nicht liefert (`EndpointSourceInput.strictChoice`, wie `createLlmConnection`):
   *  die Auflösung endet in `no-endpoint` mit dem Grund in `source.reason`, nichts wird an einen anderen Endpunkt geschickt. Ohne Manager gilt die lokale Liste wie bisher. */
  strictChoice?: boolean;
  getSettings(): EmbeddingConnectionSettings;
  persist(patch: Partial<EmbeddingConnectionSettings>): Promise<void>;
  /** Führt das Plugin mehr als eine lokale Endpunkt-Liste (etwa Chat und Embedding), liefert dies die jeweils übrigen. Ohne sie kann eine
   *  kopierte `secretId` den Schlüssel der Nachbarliste überschreiben oder löschen. */
  otherEndpoints?(): readonly EndpointConfig[];
  /** Erreichbarkeit einer lokalen Zeile (Default: `GET /v1/models`, 5 s). Wird nur ohne Manager gerufen. */
  probe?: (cfg: EndpointConfig) => Promise<boolean>;
  /** Modell-Ids einer lokalen Zeile (Default: `GET /v1/models`). */
  listModels?: (cfg: EndpointConfig) => Promise<string[]>;
  /** Zeigt in der lokalen Endpunkt-Liste unter jeder erreichbaren Zeile mit Modell die Kontextlänge („geladen N · max M“),
   *  wenn der Server sie nennt (LM Studio, Ollama). Default an; `false` schaltet sie ab. */
  contextLength?: boolean;
  managerOnly?: boolean;
  /** Seit 0.67.0: bedient diese Zeile nur die Suche? Dann trägt sie in der gezeichneten Liste die Rolle `search-only` („für Suche genutzt, schreibt nicht“)
   *  statt `skipped-model`/`standby` (`buildEndpointList` `isSearchOnly`; Vorrang `active` > `unreachable` > `search-only`). Fehlt die Option, bleibt die Liste
   *  wie bisher. Die Verbindung selbst ändert nichts: das Wissen, welche Zeile nur sucht, bleibt beim Plugin. */
  isSearchOnly?: (cfg: EndpointConfig) => boolean;
  /** Index-Passung (Closure über den Index-Stand des Plugins). Fehlt sie, passt jede Zeile mit Modell. */
  accept?: (cfg: EndpointConfig, model: string) => EmbeddingAccept;
  /** Liefert sie `true`, sendet `embed` nichts, wenn `accept` das aufgelöste Modell ablehnt (`skipped-model`), sondern wirft `EmbeddingError` Kind `no-endpoint`.
   *  Gefragt wird je Aufruf, nach der Auflösung: auch ein Endpunktwechsel zwischen der Prüfung des Plugins und dem Aufruf bringt so keine fremden Vektoren.
   *  Als Funktion, damit ein Neuaufbau des Index mit neuem Modell sie abschalten kann. Fehlt sie, bettet `embed` wie bisher ein. */
  rejectSkippedModel?: () => boolean;
  embed?: {
    /** Texte je Anfrage (Default 32). */
    batchSize?: number;
    /** Frist je Anfrage in ms (nur mit Timern wirksam; `clock` ist der Default-Timer). */
    requestTimeoutMs?: number;
    /** Default: wie `requestUrl`, aber ohne Weiterleitung auf einen fremden Ursprung (Desktop mit Abbruch). */
    transport?: EmbedTransport;
    timers?: TimeoutTimers;
  };
  lang?: "en" | "de" | (() => "en" | "de");
  /** Nach jeder abgeschlossenen Auflösung (wie bei der Chat-Verbindung). */
  onResolved?: (result: EmbeddingResolution) => void;
  clock?: ClockPort;
}

export type EmbeddingRowState = "active" | "standby" | "unreachable" | "skipped-model" | "no-model";

export interface EmbeddingSkipped { cfg: EndpointConfig; model: string; reason: string }

export interface EmbeddingResolution {
  /** `source.sentModel` ist, was gesendet wird. */
  source: EndpointSourceResult;
  state: "active" | "skipped-model" | "no-model" | "no-endpoint";
  /** Erreichbare Zeilen, die `accept` abgelehnt hat (in Listenreihenfolge), mit seinem Text. */
  skipped: EmbeddingSkipped[];
}

export interface EmbeddingConnection {
  resolve(opts?: { force?: boolean }): Promise<EmbeddingResolution>;
  invalidate(): void;
  models(opts?: { force?: boolean }): Promise<ModelListResult>;
  /** Zustand je Zeile der lokalen Liste (Reihenfolge der Liste). Sondiert jede Zeile; ohne Manager. */
  rowStates(): Promise<EmbeddingRowState[]>;
  /** Stabile Fassade; wirft `EmbeddingError` Kind `no-endpoint` ohne nutzbaren Endpunkt. */
  embedder(): Embedder;
  setModel(model: string): Promise<void>;
  modelInUse(): string;
  renderSettings(containerEl: HTMLElement, strings?: LlmConnectionStrings | LlmConnectionStringsOverride): void;
  hideSettings(): void;
}

/** Textabschnitte und Schlüssel gehen nie an einen anderen Ursprung als den eingetragenen (Welle 50): am Desktop über Node mit geprüften Weiterleitungen, ohne
 *  den Proxy des Wirts, mit Abbruch über `signal`. Mobil mit Schlüssel nur `fetch` ohne Folgen (braucht CORS), ohne Schlüssel `requestUrl`: dort folgen die Textabschnitte einer Weiterleitung. */
const guardedEmbedTransport: EmbedTransport = async (req) => {
  let text = "";
  const signal = req.signal ?? new AbortController().signal;
  const status = await postWithoutForeignRedirect(req.url, req.body, req.headers, (t) => { text += t; }, signal);
  let json: unknown = null;
  if (status !== null) {
    try { json = JSON.parse(text) as unknown; } catch { json = null; }
    return { status, json };
  }
  const params = { url: req.url, method: req.method, headers: req.headers, body: req.body, throw: false };
  const res = hasCredentials(params) ? await fetchWithoutRedirect(params, req.signal) : await requestUrl(params);
  try { json = res.json; } catch { json = null; }
  return { status: res.status, json };
};

const NEUTRAL_SOURCE = (): EndpointSourceResult => ({
  kind: "local", config: null, model: "", family: null, familySource: "none", backend: "unknown", backendSource: "none", sentModel: "",
});

export function createEmbeddingConnection(o: EmbeddingConnectionOptions): EmbeddingConnection {
  const clock = o.clock ?? realClock;
  const plumbing = createEndpointPlumbing<EmbeddingConnectionSettings>({
    ...(o.otherEndpoints ? { otherEndpoints: () => o.otherEndpoints?.() ?? [] } : {}),
    app: o.app, pluginId: o.pluginId, clock, getSettings: () => o.getSettings(), persist: (patch) => o.persist(patch),
    ...(o.probe ? { probe: o.probe } : {}), ...(o.listModels ? { listModels: o.listModels } : {}),
  });
  const { persist, probeOf, listOf, clientFor } = plumbing;
  plumbing.migrateOnLoad();   // Klartext-Schlüssel beim Laden in den Schlüsselbund, wie bei der Chat-Verbindung
  const modelCache = createModelListCache();
  const settingsCache = createModelListCache();
  const modelOfRow = (cfg: EndpointConfig): string => cfg.model?.trim() ?? "";
  const accepts = (cfg: EndpointConfig, model: string): EmbeddingAccept => (o.accept ? o.accept(cfg, model) : true);

  // ── Auflösung ──────────────────────────────────────────────────────────────────────────────
  let pending: Promise<EmbeddingResolution> | null = null;
  let last: EmbeddingResolution | null = null;
  let shown: EmbeddingResolution | null = null;
  let freshSinceInvalidate = false;
  let pendingModel: string | null = null;

  async function resolveManager(manager: LlmEndpointManagerApi, s: EmbeddingConnectionSettings): Promise<EmbeddingResolution> {
    const src = await resolveEndpointSource({
      manager, local: [], capability: "embedding", caller: o.caller, ...(s.choice ? { choice: s.choice } : {}), ...(o.strictChoice ? { strictChoice: true } : {}),
    }, () => Promise.resolve(false));
    if (!src.config) return { source: src, state: "no-endpoint", skipped: [] };
    const model = (src.sentModel || src.model).trim();
    if (model === "") return { source: src, state: "no-model", skipped: [] };
    if (!(await probeOf(src.config).catch(() => false))) {
      return { source: { ...src, config: null, reason: "unreachable", downUrl: src.config.url }, state: "no-endpoint", skipped: [] };
    }
    const verdict = accepts(src.config, model);
    if (verdict === true) return { source: src, state: "active", skipped: [] };
    const skipped: EmbeddingSkipped[] = [{ cfg: src.config, model, reason: verdict.skip }];
    // Der Manager liefert nur EIN Standardmodell je Endpunkt. Trägt der Nutzer keine Modellwahl, sucht die Verbindung das Index-Modell
    // bei den Manager-Endpunkten, statt in `skipped-model` zu enden (Entscheidung Johannes 2026-09-25).
    const found = s.choice?.model ? null : await findIndexModel(manager, s, skipped);
    return found ?? { source: src, state: "skipped-model", skipped };
  }

  /** Der erste Manager-Endpunkt (Listenreihenfolge), der ein Modell anbietet, das `accept` annimmt, und erreichbar ist.
   *  Gesucht wird nur ohne ausdrückliche Modellwahl; eine ausdrückliche Endpunktwahl begrenzt die Suche auf diesen Endpunkt.
   *  Modelle des Endpunkts: die Tabelle des Eintrags (`models`, mit Alias), sonst die Liste des Endpunkts (`api.models`).
   *  `accept` sieht die gesendete Schreibweise (`sentModel`, wie beim Standardmodell). Wirft nie: ein Fehler des Managers beendet nur die Suche. */
  async function findIndexModel(manager: LlmEndpointManagerApi, s: EmbeddingConnectionSettings, skipped: EmbeddingSkipped[]): Promise<EmbeddingResolution | null> {
    try {
      const wanted = s.choice?.endpointId;
      // „Springt nie ein“ (`neverFallback`): die Suche ist ein automatischer Ersatz. Ein solcher Eintrag zählt nur als erster der Fähigkeit
      // (ausgeschaltete darüber sperren mit, wie bei `resolve()` im Manager) oder wenn ihn der Nutzer ausdrücklich gewählt hat.
      // Der Platz zählt wie im Manager über ALLE Transporte (auch die, die hier nicht benutzt werden); Kandidaten bleiben die http-Einträge.
      const usable = new Set(manager.list({ capability: "embedding" }).map((e) => e.id));
      const candidates = manager.list({ capability: "embedding", transports: ["http", "shortcuts", "anthropic"] })
        .filter((e, i) => usable.has(e.id) && e.enabled && (wanted ? e.id === wanted : i === 0 || e.neverFallback !== true));
      // Ohne `transports` (Absicht): Embedding läuft nur über http; es gilt der Default `["http"]` des Managers, ein Shortcuts- oder Anthropic-Endpunkt wird für den Index nie materialisiert.
      const opts = { caller: o.caller };
      for (const entry of candidates) {
        const mat = await manager.materialize(entry.id, opts).catch(() => null);
        if (!mat || "error" in mat) continue;
        let ids = (mat.models ?? entry.models ?? []).map((m) => m.id);
        const fits = (id: string): boolean => accepts(mat.config, describeModel(id, mat.models ?? entry.models).sentModel) === true;
        let hit = ids.find(fits);
        if (hit === undefined && ids.length === 0) {
          // Bewusst `models()`, nicht `modelList`: die Suche braucht nur die Namen, die Erreichbarkeit prüft der nächste Schritt selbst (`probeOf`), `reachable` brächte kein neues Wissen.
          const live = await manager.models(entry.id).catch(() => null);
          ids = Array.isArray(live) ? live : [];
          hit = ids.find(fits);
        }
        if (hit === undefined) continue;
        if (!(await probeOf(mat.config).catch(() => false))) continue;
        const src = await resolveEndpointSource({
          manager, local: [], capability: "embedding", caller: o.caller, choice: { endpointId: entry.id, model: hit }, ...(o.strictChoice ? { strictChoice: true } : {}),
        }, () => Promise.resolve(false));
        if (!src.config) continue;
        return { source: src, state: "active", skipped };
      }
    } catch { /* bleibt beim Standard */ }
    return null;
  }

  async function resolveLocal(s: EmbeddingConnectionSettings): Promise<EmbeddingResolution> {
    // `strictChoice`: eine gespeicherte Manager-Wahl sperrt die lokale Liste, solange der Manager fehlt.
    if (o.strictChoice && s.choice?.endpointId) {
      const source = await resolveEndpointSource({ manager: null, local: [], capability: "embedding", caller: o.caller, choice: s.choice, strictChoice: true }, () => Promise.resolve(false));
      return { source, state: "no-endpoint", skipped: [] };
    }
    const local = o.managerOnly ? [] : prepareLocalEndpoints({
      app: o.app, pluginId: o.pluginId, list: s.endpoints, other: o.otherEndpoints?.() ?? [],
      persist: (list) => persist({ endpoints: list }),
    });
    // Je Auflösung einmal sondieren, auch über die Durchgänge hinweg.
    const probed = new Map<string, Promise<boolean>>();
    const reachable = (cfg: EndpointConfig): Promise<boolean> => {
      const key = `${cfg.id ?? ""}\n${normalizeEndpoint(cfg.url)}`;
      let p = probed.get(key);
      if (!p) { p = probeOf(cfg).catch(() => false); probed.set(key, p); }
      return p;
    };
    const skipped: EmbeddingSkipped[] = [];
    const pass = (accept: (cfg: EndpointConfig) => Promise<boolean>): Promise<EndpointSourceResult> => resolveEndpointSource(
      { local, capability: "embedding", caller: o.caller }, accept);

    const first = await pass(async (cfg) => {
      const model = modelOfRow(cfg);
      if (!(await reachable(cfg))) return false;
      if (model === "") return false;
      const verdict = accepts(cfg, model);
      if (verdict === true) return true;
      skipped.push({ cfg, model, reason: verdict.skip });
      return false;
    });
    if (first.config) return { source: first, state: "active", skipped };

    const second = await pass(async (cfg) => modelOfRow(cfg) !== "" && (await reachable(cfg)));
    if (second.config) {
      // `skipped` hat aus dem ersten Durchgang nur die Zeilen VOR einem Treffer; hier gab es keinen — alle erreichbaren mit Modell.
      return { source: second, state: "skipped-model", skipped };
    }
    const third = await pass(reachable);
    if (third.config) return { source: third, state: "no-model", skipped };
    return { source: third, state: "no-endpoint", skipped };
  }

  async function resolveNow(): Promise<EmbeddingResolution> {
    const s = o.getSettings();
    const manager = findEndpointManager(o.app);
    // Ruht die lokale Liste (Manager, `managerOnly`): nicht hydrieren, einen Klartext-Schlüssel aber trotzdem verschieben.
    if (manager || o.managerOnly) plumbing.migrateStored();
    return manager ? resolveManager(manager, s) : resolveLocal(s);
  }

  /** `strictChoice`: eine gemerkte oder noch laufende Auflösung kann von vor der Wahl oder von der lokalen Liste stammen. */
  const misfit = ({ source: r }: EmbeddingResolution): boolean => {
    const wanted = o.strictChoice ? o.getSettings().choice?.endpointId : undefined;
    return !!wanted && r.config !== null && (r.kind !== "manager" || (r.endpointId !== undefined && r.endpointId !== wanted));
  };
  async function resolve(opts?: { force?: boolean }): Promise<EmbeddingResolution> {
    let r = await resolveInternal(opts);
    if (misfit(r)) r = await resolveInternal({ force: true });
    return misfit(r) ? { source: { ...r.source, kind: "manager", config: null, model: "", sentModel: "", reason: "unreachable" }, state: "no-endpoint", skipped: [] } : r;
  }

  function resolveInternal(opts?: { force?: boolean }): Promise<EmbeddingResolution> {
    const manager = findEndpointManager(o.app);
    // Der Manager wird nie gemerkt (er kann jederzeit deaktiviert werden); „kein Endpunkt“ ebenso nicht.
    if (!opts?.force && !manager && last !== null && last.source.kind !== "manager") return Promise.resolve(last);
    if (!opts?.force && pending !== null) return pending;
    const p = resolveNow().then((r) => {
      if (pending === p) {
        pending = null;
        last = r.source.config !== null ? r : null;
        shown = r;
        freshSinceInvalidate = true;
        try { o.onResolved?.(r); } catch { /* ein Fehler im UI-Callback darf die Auflösung nicht scheitern lassen */ }
      }
      return r;
    }, (e: unknown) => { if (pending === p) pending = null; throw e; });
    pending = p;
    return p;
  }
  function invalidate(): void {
    pending = null; last = null; freshSinceInvalidate = false; modelCache.clear(); settingsCache.clear();
  }

  // ── Modellliste und Zustände ───────────────────────────────────────────────────────────────
  async function models(opts?: { force?: boolean }): Promise<ModelListResult> {
    const r = (await resolve()).source;
    if (r.kind === "manager") {
      const api = findEndpointManager(o.app);
      const id = r.endpointId;
      if (!api || !id) return { models: [], reachable: false };
      return managerModelList(api, id, opts);
    }
    if (!r.config) return { models: [], reachable: false };
    const key = normalizeEndpoint(r.config.url);
    if (opts?.force) modelCache.invalidate(key);
    const cfg = r.config;
    return modelCache.load(key, { listModels: () => listOf(cfg), probe: async () => ({ reachable: await probeOf(cfg) }) });
  }

  async function rowStates(): Promise<EmbeddingRowState[]> {
    const rows = o.managerOnly || findEndpointManager(o.app) ? [] : o.getSettings().endpoints;
    const r = await resolve();
    const active = r.state === "active" ? r.source.config : null;
    return Promise.all(rows.map(async (row): Promise<EmbeddingRowState> => {
      const model = modelOfRow(row);
      if (!(await probeOf(row).catch(() => false))) return "unreachable";
      if (model === "") return "no-model";
      if (accepts(row, model) !== true) return "skipped-model";
      const isActive = active !== null && (active.id !== undefined ? active.id === row.id : normalizeEndpoint(active.url) === normalizeEndpoint(row.url));
      return isActive ? "active" : "standby";
    }));
  }

  // ── Embedder ───────────────────────────────────────────────────────────────────────────────
  let client: { key: string; embedder: Embedder } | null = null;
  const embedder: Embedder = {
    async embed(texts, opts) {
      const r = await resolve();
      const cfg = r.source.config;
      const model = (pendingModel ?? (r.source.sentModel || r.source.model)).trim();
      if (!cfg || r.state === "no-endpoint") throw new EmbeddingError("no-endpoint", `Embedding: no endpoint (${r.source.reason ?? "no-endpoint"})`);
      if (model === "") throw new EmbeddingError("no-endpoint", "Embedding: no model chosen");
      if (r.state === "skipped-model" && o.rejectSkippedModel?.() === true) throw new EmbeddingError("no-endpoint", `Embedding: the model ${model} does not fit the index (skipped-model)`);
      const key = `${normalizeEndpoint(cfg.url)}\n${cfg.apiKey ?? ""}\n${model}\n${cfg.allowInsecureHttp === true}`;
      if (!client || client.key !== key) {
        const e = o.embed ?? {};
        client = {
          key,
          embedder: createEmbeddingClient({
            endpoint: cfg.url, model, ...(cfg.apiKey ? { apiKey: cfg.apiKey } : {}),
            ...(cfg.allowInsecureHttp === true ? { allowInsecureHttp: true } : {}),
            transport: e.transport ?? guardedEmbedTransport,
            ...(e.batchSize !== undefined ? { batchSize: e.batchSize } : {}),
            ...(e.requestTimeoutMs !== undefined ? { requestTimeoutMs: e.requestTimeoutMs, timers: e.timers ?? clock } : {}),
          }),
        };
      }
      return client.embedder.embed(texts, opts);
    },
  };

  async function setModel(m: string): Promise<void> {
    pendingModel = m;
    try { await plumbing.applyModel(m, async (opts) => (await resolve(opts)).source, activeEndpointId(), shown?.source.reason !== undefined && shown.source.config !== null); }
    finally { if (pendingModel === m) pendingModel = null; }
  }
  const modelInUse = (): string => pendingModel ?? (shown ?? { source: NEUTRAL_SOURCE() }).source.model;
  /** Der Manager-Endpunkt, den die Verbindung gerade benutzt (privat; `EmbeddingConnection` hat kein `endpoints()`), gelesen aus `source.endpointId` (Welle 34, Paket 9): `undefined` ohne Manager, vor der ersten Auflösung und ohne brauchbare `id` des Managers. */
  const activeEndpointId = (): string | undefined => (shown?.source.kind === "manager" && shown.source.config ? shown.source.endpointId : undefined);

  // ── Settings ───────────────────────────────────────────────────────────────────────────────
  function renderSettings(containerEl: HTMLElement, input?: LlmConnectionStrings | LlmConnectionStringsOverride): void {
    const strings = resolveLlmConnectionStrings(input);
    const rerender = (): void => { containerEl.empty(); renderSettings(containerEl, input); };
    const isKitDefault = (t: string): boolean => t === LLM_CONNECTION_STRINGS_EN.endpointSource.managedDesc || t === LLM_CONNECTION_STRINGS_DE.endpointSource.managedDesc;
    const desc = o.managerOnly ? strings.managedDescManagerOnly : o.strictChoice ? strings.managedDescStrict : undefined;
    const sourceStrings = desc !== undefined && isKitDefault(strings.endpointSource.managedDesc)
      ? { ...strings.endpointSource, managedDesc: desc }
      : strings.endpointSource;
    if (!freshSinceInvalidate && pending === null) void resolve().then(rerender).catch(() => { /* bleibt neutral */ });
    let saved: Promise<void> = Promise.resolve();
    buildEndpointSourceSection({
      app: o.app, containerEl, capability: "embedding", caller: o.caller, pluginId: o.pluginId,
      choice: () => o.getSettings().choice ?? {},
      ...(o.strictChoice ? { strictChoice: true } : {}),
      setChoice: async (c) => { await persist({ choice: c }); invalidate(); },
      local: () => (o.managerOnly ? [] : o.getSettings().endpoints),
      strings: sourceStrings,
      renderLocalList: () => {
        if (o.managerOnly) { new Setting(containerEl).setDesc(strings.noManager); return; }
        buildEndpointList({
          containerEl, label: strings.listLabel, desc: strings.listDesc, placeholder: strings.listPlaceholder,
          strings: strings.endpointList, cache: settingsCache,
          get: () => o.getSettings().endpoints,
          set: (eps) => { saved = persist({ endpoints: eps }); },
          active: () => (shown?.state === "active" ? shown.source.config?.url ?? null : null),
          clientFor,
          modelFits: (cfg) => { const m = modelOfRow(cfg); return m !== "" && accepts(cfg, m) === true; },
          save: () => saved,
          reconnect: async () => { invalidate(); await resolve().catch(() => undefined); },
          rerender, app: o.app, pluginId: o.pluginId,
          ...(o.otherEndpoints ? { other: () => o.otherEndpoints?.() ?? [] } : {}),
          allowEmptyModel: false,   // ein Index braucht ein benanntes Modell: ohne Modell ist die Anbindung `no-model`
          ...(o.contextLength === false ? {} : { modelContext: plumbing.modelContext }),
          ...(o.isSearchOnly ? { isSearchOnly: o.isSearchOnly } : {}),
        });
      },
      rerender,
    });
  }

  return {
    resolve, invalidate, models, rowStates, embedder: () => embedder, setModel, modelInUse, renderSettings,
    hideSettings: () => { settingsCache.clear(); plumbing.modelContext.clear(); },
  };
}
