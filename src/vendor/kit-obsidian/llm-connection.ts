// vendored from obsidian-kit@0.174.0, src/obsidian/llm-connection.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die LLM-Anbindung eines Fachplugins als EINE Komposition: Endpunkt-Quelle (Manager oder lokale
 *  Liste mit Schlüsselbund), gemerkte Auflösung, Modellliste, Anfrage-Parameter je Modus, Client mit
 *  Transport und Fristen, Prüfung der Antwort und beide Settings-Abschnitte.
 *
 *  Warum es das gibt: die Bausteine lagen im Kit, ihre Zusammensetzung nicht. Die Messung
 *  `_SDD/2026-10-03-llm-anbindung-messung.md` (kit-llm) fand sie in 16 Resolve-Stellen und 12
 *  Client-Wrappern je neu verdrahtet — eine Kopier-Kette für das Merken der Auflösung, sieben
 *  Bauten des `ResponseFacts`, drei Kopien der Fristen. Was dort OHNE Grund verschieden war, ist
 *  hier eine Regel; was einen fachlichen Grund hat, ist eine Option oder ein Hook:
 *
 *  - zweite Liste (Embedding, Bild): zwei Verbindungen je Fähigkeit, nicht eine mit zwei Listen —
 *    `capability` "embedding" und "image" sind deshalb RESERVIERT und werfen (noch nicht gebaut);
 *  - Bildteile und Prompts: `buildMessages` ist ein Parameter von `complete`, nicht Logik hier;
 *  - Tool-Calls (koda) und ein Gesamt-Timer (vault-crews) bleiben beim Plugin: koda nimmt
 *    `createChatClient` direkt, `totalMs` ist Sache des Aufrufers (`signal`);
 *  - Manager-only (ghostline): `managerOnly`; kein Fallback-Transport (koda): `fallback: "none"`;
 *    Kurzbefehl-Transport (transmute, lingotuner): `transports.shortcuts`;
 *  - Ping (`probe`) und Backend-Erkennung (`backendOf`, Default `createObsidianBackendProbe`) sind
 *    überschreibbar.
 *
 *  Vereinheitlicht (ohne Grund verschieden gewesen): `choice` gilt NUR mit Manager — ohne ihn
 *  übersteuerte eine alte Manager-Wahl das lokale Modell (nur transmute, neurovim und
 *  image-to-markdown hatten das gefiltert); der Manager wird nie gemerkt, die lokale Auflösung bis
 *  `invalidate()`; der erste Chunk bekommt die JIT-Frist; `truncated` ist standardmäßig ein
 *  Ergebnis mit `finishReason: "length"`; `errorText = body ?? detail`.
 *
 *  Transport-Verdrahtung: ohne Angabe wählt `transportFor` selbst — `xhrSseTransport` (Stream) mit
 *  `requestUrlTransport` als Rückfall ohne Stream (CORS-freier Weg über den Hauptprozess). Ein Plugin
 *  übergibt `transports` nur, wenn es davon abweichen muss: `fallback: "none"` (koda), `shortcuts`
 *  für Apple Intelligence (transmute, lingotuner) oder eigene Transporte in Tests.
 *
 *  `onResolved` und `models()` (seit 0.70.0): `models()` löst still auf, `onResolved` feuert dabei nur, wenn das Ergebnis sich vom zuletzt
 *  gezeigten unterscheidet (Adresse, Modell, Familie, Backend, Grund). Vorher rief jede Auflösung den Rückruf, und ein Rückruf, der
 *  `models()` rief (Modellzeile neu laden), lief im Kreis; `resolve()`, `invalidate()` und `setModel()` melden weiter immer. Trotzdem gilt
 *  für den Rückruf: nur neu zeichnen, wenn sich etwas geändert hat (vault-rag und image-to-markdown tun es und können es behalten).
 *
 *  **`onResolved` darf `resolve()` nicht rufen, auch nicht mittelbar** (seit 0.70.1 mit Sperre): ein `resolve()`, das synchron aus dem eigenen Rückruf kommt, löst auf und
 *  meldet nur ein geändertes Ergebnis (wie `models()`). Ruft der Rückruf `resolve()` erst nach einem Warten (Speichern, eine Probe, ein Timer), greift die Sperre nicht und
 *  jede Auflösung ruft ihn wieder: ein Kreis (Renderer 101 % CPU; gemessen am settings-assistant über `refreshChatViews` → `reload()` → `resolveEndpoint()` → `resolve()`).
 *  Dort bleibt es beim Hinweis: den Rückruf nur neu zeichnen lassen, die Auflösung davon trennen.
 *
 *  **Endpunktwahl und Abo (seit 0.87.0, Modellzeile mit Gruppen):** `endpoints()`, `activeEndpointId()`, `modelsOf(id)`, `choice()`, `setChoice(c)` und `subscribe(cb)` tragen `buildModelBar` (Interface `ModelBarConnection`). `setChoice` ist der eine Weg, die Wahl zu schreiben (Modellzeile und
 *  Endpunkt-Dropdown des Einstellungs-Tabs), löst mit `force` neu auf und meldet über `subscribe` (mehrere Zuhörer, an denselben Stellen und unter derselben Wiedereintrittssperre wie `onResolved`; **ein Zuhörer darf `resolve()` nicht rufen**). Eine verwaiste Wahl
 *  (`disabled`, `not-found`, `secret-missing`) fällt auf „Automatisch“ zurück (nicht mit `strictChoice`: dann kein Endpunkt, nur der Grund) und nimmt `choice.model` nicht mit (`source().reason` nennt den Grund); `setModel` mit Manager bindet den aktiven Endpunkt, wenn die Wahl keinen trägt. Der aktive Endpunkt ist `source.endpointId` (die `id` des Managers, gelesen; seit Welle 34, vorher aus `list()` geraten): ohne brauchbare `id` ist er unbekannt, `activeEndpointId()` `undefined`, und `setModel` bindet nichts.
 *
 *  **Klartext-Schlüssel (beide Fähigkeiten):** trägt eine Zeile der gespeicherten Liste noch `apiKey`, wandert er in den
 *  Schlüsselbund, und `persist({ endpoints })` speichert die Liste ohne ihn — kurz nach dem Laden (`LOAD_MIGRATION_DELAY_MS`)
 *  und bei jeder Auflösung, auch wenn der Manager die Liste ruhen lässt oder `managerOnly` gilt. Ohne nachweislich gespeicherten
 *  Schlüssel bleibt der Klartext stehen.
 *
 *  **Überschreibungen unter `unknown`:** nennt eine Auflösung die Familie, ziehen `request.overrides.<modus>.unknown` auf sie
 *  um und werden mit `persist({ request })` gespeichert — nur, wenn bei der Familie noch nichts steht (`pure/unknown-overrides`).
 *
 *  Vertrag an `persist`: es übernimmt den Patch in die Settings des Plugins SYNCHRON (bevor es
 *  speichert) — die Endpunkt-Liste liest ihre Zeilen danach über `getSettings()` zurück. */
import { Setting, type App } from "obsidian";
import { normalizeEndpoint } from "../kit/endpoint";
import { errorMessage } from "../kit/error-message";
import type { RedactRules } from "../kit/redact";
import { type EndpointConfig } from "../kit/endpoint_config";
import { createModelListCache, type ModelListResult } from "../kit/model-list-cache";
import {
  checkResponse, mapTruncated, overrideDroppedDeviation, resolveRequestParams, responseFactsOf, thinkingFor, DEFAULT_REQUEST_SETTINGS,
  type BackendId, type Deviation, type FamilyKey, type ModeId, type RequestSettings, type ResponseFacts, type ThinkingContext, type ThinkingLevel, type TruncatedPolicy,
} from "../kit/sampling-profiles";
import {
  endpointKeyOf, resolveEndpointSource, describeModel, sanitizeChoice, managerProfile, type Capability, type EndpointChoice, type EndpointSourceResult, type ModelBarEndpoint, type ShortcutTransportConfig,
} from "../kit/endpoint-source";
import {
  createChatClient, JIT_FIRST_CHUNK_TIMEOUT_MS, DEFAULT_IDLE_TIMEOUT_MS,
  type ChatClient, type ChatResult, type ChatTiming, type ChatWireMessage, type SseTransport, type ResponseSchema } from "./chat-client";
import { requestUrlTransport, transportFor, TransportMissingError, xhrSseTransport } from "./chat-transport";
import { splitCallOverrides } from "../kit/override-guard";
import { adoptUnknownOverrides } from "../kit/unknown-overrides";
import { createAnthropicChatTransport, createAnthropicState, type AnthropicState } from "./anthropic-transport";
import { realClock, type ClockPort } from "./clock";
import { createObsidianBackendProbe, fetchLoadedModelsAt } from "./backend-probe";
import type { LoadedModel } from "../kit/capabilities";
import { buildEndpointList } from "./endpoint-list";
import { prepareLocalEndpoints } from "./endpoint-secrets";
import { createEndpointPlumbing, managerModelList } from "./endpoint-plumbing";
import { createEmbeddingConnection, type EmbeddingConnection, type EmbeddingConnectionOptions } from "./embedding-connection";
import { buildEndpointSourceSection, filterModelIds, findEndpointManager, openEndpointManagerSettings, type ModelFilter } from "./endpoint-source";
import { buildRequestSection, type RequestSectionState } from "./request-section";
import { createRequestSession, type RequestSession } from "./request-session";
import { LLM_CONNECTION_STRINGS_DE, LLM_CONNECTION_STRINGS_EN, resolveLlmConnectionStrings, type LlmConnectionStrings, type LlmConnectionStringsOverride } from "./llm-connection-strings";

export type { LlmConnectionStrings };

export interface LlmConnectionSettings {
  endpoints: EndpointConfig[];
  /** Wahl am Manager; ohne Manager ohne Wirkung. */
  choice?: EndpointChoice;
  request?: RequestSettings;
}

export interface LlmConnectionTimeouts {
  idleMs?: number;
  /** Default `JIT_FIRST_CHUNK_TIMEOUT_MS`. */
  firstChunkMs?: number;
  toolIdleMs?: number;
  nonStreamMs?: number;
}

export interface LlmConnectionTransports {
  /** Default `xhrSseTransport`; Tests und Sonderfälle injizieren. */
  http?: SseTransport;
  /** Default `requestUrlTransport`; nur mit `fallback: "auto"` wirksam. */
  httpFallback?: SseTransport;
  /** Transport für Endpunkte mit `transport: "shortcuts"` — fertig oder aus der Kurzbefehl-Konfiguration gebaut. */
  shortcuts?: SseTransport | ((shortcut: ShortcutTransportConfig) => SseTransport);
  /** Opt-in für Endpunkte mit `transport: "anthropic"` (native Messages-API, Welle 23): `true` verdrahtet den Kit-Transport
   *  (`createAnthropicChatTransport` über `http`/`httpFallback`), ein `SseTransport` ersetzt ihn. Ohne Opt-in fragt die
   *  Verbindung den Manager nicht nach solchen Endpunkten (`list`/`resolve` ohne `"anthropic"` in `transports`).
   *  **Seit 0.73.0 `"explicit"`:** derselbe Transport, aber „Automatisch“ fragt nur `["http"]`; die Eintragsliste und eine ausdrückliche Wahl
   *  (`choice`) kennen Claude. Bei `true` nimmt „Automatisch“ den ersten Eintrag mit der Fähigkeit, und die Claude-Vorlage trägt `vision`:
   *  steht Claude vorn, gingen Bilder ohne Rückfrage an Anthropic. Ein älterer Manager ignoriert das Feld `transports` (dann gilt für beide Wege sein Standard). */
  anthropic?: boolean | "explicit" | SseTransport;
  /** `"auto"` (Default): nach einem Netzfehler im Stream einmal ohne Stream wiederholen; `"none"` (koda):
   *  ein CORS-Block soll sichtbar bleiben. */
  fallback?: "auto" | "none";
}

export interface LlmConnectionOptions {
  app: App;
  pluginId: string;
  caller: string;
  /** "chat" und "vision" sind gebaut; "image" reserviert den Namen und wirft. `"embedding"` liefert seit 0.54.0 eine
   *  `EmbeddingConnection` (`EmbeddingConnectionOptions`), keine `LlmConnection`. */
  capability: Exclude<Capability, "embedding">;
  getSettings(): LlmConnectionSettings;
  persist(patch: Partial<LlmConnectionSettings>): Promise<void>;
  /** Führt das Plugin mehr als eine lokale Endpunkt-Liste (etwa Chat und Embedding), liefert dies die jeweils übrigen. Ohne sie kann eine
   *  kopierte `secretId` den Schlüssel der Nachbarliste überschreiben oder löschen. */
  otherEndpoints?(): readonly EndpointConfig[];
  /** Erreichbarkeit einer lokalen Zeile (Default: `GET /v1/models`, 5 s). Wird nur ohne Manager gerufen. */
  probe?: (cfg: EndpointConfig) => Promise<boolean>;
  /** Modell-Ids einer lokalen Zeile (Default: `GET /v1/models`). */
  listModels?: (cfg: EndpointConfig) => Promise<string[]>;
  /** Blendet Modelle aus: in `models()` und `modelsOf()` (Modellzeile und Modellwahl), in der Modell-Zeile der Einstellungen und in der lokalen Endpunkt-Liste. Vertrag: {@link ModelFilter}. */
  modelFilter?: ModelFilter;
  /** Zeigt in der lokalen Endpunkt-Liste unter jeder erreichbaren Zeile mit Modell die Kontextlänge („geladen N · max M“),
   *  wenn der Server sie nennt (LM Studio, Ollama). Default an; `false` schaltet sie ab. */
  contextLength?: boolean;
  /** Backend des Endpunkts, wenn der Manager es nicht nennt. Default: `createObsidianBackendProbe()`
   *  (je Verbindung ein eigener 30-s-Zwischenspeicher); überschreibbar. */
  backendOf?: (cfg: EndpointConfig) => Promise<BackendId | null>;
  /** Welche Modelle der Endpunkt gerade geladen hat — für die Warnung im Anfrage-Abschnitt, wenn die Anfrage ein anderes per JIT laden und ein
   *  geladenes verdrängen würde (nur LM Studio). Default: `fetchLoadedModelsAt` (`GET /api/v1/models`, nur lesend). `null` = unbekannt. */
  loadedModels?: (cfg: EndpointConfig) => Promise<readonly LoadedModel[] | null>;
  managerOnly?: boolean;
  /** Kein Ersatz für einen ausdrücklich gewählten Endpunkt, den der Manager nicht liefert (`EndpointSourceInput.strictChoice`): `complete()` endet mit `no-endpoint` und dem Grund in `detail`, nichts wird
   *  gesendet, und die Einstellungen zeigen eine gelöschte Wahl als solche statt als „automatisch“. Vorgabe aus (der automatische Endpunkt springt ein). */
  strictChoice?: boolean;
  /** Seit 0.67.0: bedient diese Zeile nur die Suche? Dann trägt sie in der gezeichneten Liste die Rolle `search-only` („für Suche genutzt, schreibt nicht“)
   *  statt `skipped-model`/`standby` (`buildEndpointList` `isSearchOnly`; Vorrang `active` > `unreachable` > `search-only`). Fehlt die Option, bleibt die Liste
   *  wie bisher. Die Verbindung selbst ändert nichts: das Wissen, welche Zeile nur sucht, bleibt beim Plugin. */
  isSearchOnly?: (cfg: EndpointConfig) => boolean;
  transports?: LlmConnectionTransports;
  timeouts?: LlmConnectionTimeouts;
  /** Sampling-Modus; je Aufruf überschreibbar. */
  mode: ModeId;
  /** Budget des Plugins (`max_tokens`); Funktion je Modus oder fester Wert. */
  maxTokens?: number | ((mode: ModeId) => number | undefined);
  /** Default `"result"`. */
  truncated?: TruncatedPolicy;
  /** Text einer Abweichung für die Notice. Default (seit 0.50.0): `deviationNotice` der Kit-Texte in
   *  der Sprache `lang`; `null` schaltet die Notice ab. Bis 0.49.x gab es ohne ihn keine Notice. */
  deviationMessage?: ((d: Deviation) => string) | null;
  /** Sprache des Default-Notice-Texts; eine Funktion wird je Notice gefragt. Default `"en"`. */
  lang?: "en" | "de" | (() => "en" | "de");
  /** Zeigt im Anfrage-Abschnitt den Schalter „Stufenwahl im Chat“ (`levelPickerInChat`). Default `false`:
   *  `true` nur, wenn das Plugin den Wert an ein frei eingebautes `buildThinkingControl` (`levelPicker`) reicht, sonst wirkt der Schalter nicht; mit der Modellzeile (`buildModelBar`) nie
   *  (sie zeigt die Stufe immer als Dropdown). Seit 0.76.0 hält ein gespeichertes `true` den Schalter ohne diese Option nicht mehr am Leben (der Wert bleibt in den Daten). */
  levelPicker?: boolean;
  /** Antwort als Stream (Default `true`). `false` fragt eine volle Completion ab (`stream: false`), mit
   *  `timeouts.nonStreamMs` als Frist; je Aufruf überschreibbar (`CompleteHandlers.stream`). Für Plugins,
   *  die bisher ohne Stream fragten (transmute, lingotuner): ohne die Option liefen sie still auf dem
   *  XHR-Stream, `requestUrl` wäre nur der Rückfall. */
  stream?: boolean;
  /** Wie `content` im Ergebnis restauriert wird (`chat-client` `restoreContent`): `"text"` (Default) oder `"json"` für
   *  Konsumenten, die JSON aus `content` parsen (ein mehrzeiliger PEM bliebe sonst ein ungültiger JSON-String). Je Aufruf überschreibbar. */
  restoreContent?: "text" | "json";
  /** Wird nach jeder abgeschlossenen Auflösung gerufen (auch der internen aus Liste, Wahl und `invalidate`),
   *  nicht bei einem gemerkten Ergebnis und nicht bei einem überholten parallelen Lauf. Für Plugin-eigene Zeilen
   *  im Settings-Tab (Kontextlänge, Modelldetails), die einer Endpunkt-Änderung folgen sollen.
   *  **Kreis:** ein Callback, der selbst `resolve()` auslöst (z. B. über eine Probe), läuft im Kreis — jede Auflösung ruft ihn wieder. Seit 0.70.1 meldet ein `resolve()`, das
   *  SYNCHRON aus dem Rückruf kommt, nicht erneut (nur ein geändertes Ergebnis); ruft er es erst nach einem Warten, bleibt der Kreis.
   *  Seit 0.70.0 gilt das nicht mehr für `models()`: es löst still auf und meldet nur eine Änderung (Adresse, Modell, Familie, Backend,
   *  Grund). Trotzdem nur neu zeichnen, wenn sich das Ergebnis geändert hat (image-to-markdown: „nur bei geändertem Modell“). */
  onResolved?: (result: EndpointSourceResult) => void;
  /** Modi, die der Anfrage-Abschnitt in `renderSettings` zeigt (Default `[mode]`). */
  modes?: ModeId[];
  /** Schwärzung der gesendeten Nachrichten (Default an, nur Geheimnisse; `chat-client` Kopfkommentar):
   *  `{ rules }` ersetzt den Regelsatz, `false` schaltet sie ab. Das Ergebnis meldet `redactions`;
   *  `redactMessages(messages, rules)` liefert dieselbe Schwärzung für eine Vorschau, und
   *  `strings.redactedNote(n)` die Hinweiszeile dazu („N Stellen geschwärzt“). */
  redact?: false | { rules?: RedactRules };
  /** Notice-Ausgabe der Sitzung (Default: Obsidian `Notice`). */
  notice?: (text: string) => void;
  clock?: ClockPort;
}


export interface NoEndpointResult {
  ok: false;
  kind: "no-endpoint";
  /** Grund des Managers (`no-endpoint`, `disabled`, …) oder die Konfigurationsmeldung. */
  detail: string;
  /** Seit 0.63.0: `"transport-missing"`, wenn der Endpunkt einen Transport verlangt, den das Plugin nicht bereitstellt (Vertragsverletzung des
   *  Managers oder fehlendes Opt-in) — dann nennt `transport` ihn. Kein Fehler des Kurzbefehls, auch wenn `transport` `"shortcuts"` ist, nur dort
   *  ist es die fehlende Brücke. Text: `transportMissingText(strings, transport)`. */
  reason?: "transport-missing";
  transport?: "shortcuts" | "anthropic";
  partial: string;
  reasoning: string;
  timing: ChatTiming;
  /** Immer 0: vor dem Senden gab es nichts zu schwärzen. */
  redactions?: number;
}
export type LlmResult = (ChatResult | NoEndpointResult) & {
  /** Tatsachen für `checkResponse`; `null`, wenn keine Server-Antwort vorlag. */
  facts: ResponseFacts | null;
  deviations: Deviation[];
  source: EndpointSourceResult;
  /** Die Sampling- und Anfrage-Parameter, die an den Transport gingen (ohne Nachrichten und Modell; ein Transport darf sie noch umformen, Claude begrenzt z. B. `max_tokens`). Beim Kurzbefehl-Transport fehlt das Feld, er liest nur die Nachrichten, für Meldestellen wie LLM Lab (`LabLogInput.params`).
   *  Fehlt, wenn gar nicht gesendet wurde. Seit Welle 49, additiv. */
  params?: Record<string, unknown>;
};

export interface CompleteRequest {
  messages?: readonly ChatWireMessage[];
  /** Baut die Nachrichten aus der aufgelösten Quelle (Familie, gesendetes Modell) — Bildteile und
   *  Prompts bleiben Sache des Plugins. */
  buildMessages?: (source: EndpointSourceResult) => readonly ChatWireMessage[];
}
export interface CompleteHandlers {
  onToken?: (text: string) => void;
  onReasoning?: (text: string) => void;
  /** Nimmt zurück, was `onToken` bisher geliefert hat: es war das Denken. Nur bei Gemma 4 (Familie aus der Quelle, sonst aus
   *  dem Modellnamen), siehe `ChatRequest.onContentReset`. Der Konsument verwirft seinen gesammelten Antworttext
   *  (`StableMarkdownWriter.resetContent()`). */
  onContentReset?: () => void;
  signal?: AbortSignal;
  /** Überschreibt `createLlmConnection({ stream })` für diesen Aufruf. */
  stream?: boolean;
  /** Überschreibt `createLlmConnection({ restoreContent })` für diesen Aufruf. */
  restoreContent?: "text" | "json";
  /** `false`, wenn die Antwort ein vorhandenes Dokument zurückschreibt (`ChatRequest.normalizeChars`). Default: an, außer bei `restoreContent: "json"`. */
  normalizeChars?: boolean;
  /** Bittet den Server um die Token-Zahlen für `result.usage` (`ChatRequest.includeUsage`). Default aus. */
  includeUsage?: boolean;
  /** `false` für stille Läufe (CLI, Hintergrund): keine Abweichungs-Notice aus diesem Aufruf. `result.deviations` und der
   *  Anfrage-Abschnitt zählen sie trotzdem. Default `true`. */
  notices?: boolean;
  /** Sendet für diesen Aufruf ein anderes Modell als das aufgelöste. Alias (`aliasOf`), Familie, Profil und `facts`
   *  werden für dieses Modell bestimmt (Manager-Tabelle, sonst Namensrater); `result.source` nennt es. */
  model?: string;
  /** Überschreibt die Denkstufe aus den Settings für diesen Aufruf. */
  thinking?: ThinkingLevel;
  mode?: ModeId;
  /** Erwartetes JSON der Antwort, für Aufrufe im Modus `structured` (`ChatRequest.responseSchema`, samt Wiederholung ohne Schema bei HTTP 400). */
  responseSchema?: ResponseSchema;
  /** Felder, die über die Profil-Parameter gemischt werden (z. B. `stop`). */
  overrides?: Record<string, unknown>;
}

export interface LlmConnection {
  resolve(opts?: { force?: boolean }): Promise<EndpointSourceResult>;
  invalidate(): void;
  /** Die Modelle des aufgelösten Endpunkts. `unfiltered` lässt den `modelFilter` weg: für eine Funktion, die anderes braucht als das Plugin
   *  (image-to-markdown blendet reine Textmodelle aus, sein PDF-Weg schickt aber nur Text). */
  models(opts?: { force?: boolean; unfiltered?: boolean }): Promise<ModelListResult>;
  source(): RequestSectionState;
  /** Profil und Modellname, von denen die Denkstufe abhängt: an `thinkingFor(request, mode, …)` und `withThinkingLevel(request, mode, level, …)` durchreichen, sonst zeigt die
   *  Modellzeile nicht die Stufe, die gesendet wird. Gilt für die ausstehende Wahl von `setModel`, sonst für `source()`. `model`: eine Aufgabe mit eigenem Modell
   *  (vault-rag Smart Apply) nennt ihres; leer wie weggelassen. */
  thinkingContext(model?: string): ThinkingContext;
  complete(req: CompleteRequest, handlers?: CompleteHandlers): Promise<LlmResult>;
  /** Ohne `strings` gelten die englischen Default-Texte; `{ lang: "de" }` die deutschen, ein Teil-Bündel
   *  überlagert den Default Feld für Feld (`LLM_CONNECTION_STRINGS_EN/DE`). */
  renderSettings(containerEl: HTMLElement, strings?: LlmConnectionStrings | LlmConnectionStringsOverride): void;
  /** Beim Schließen des Settings-Tabs rufen (`hide()`): verwirft die Modell-Listen des Tabs. */
  hideSettings(): void;
  /** Modellwahl eines Panels (Dropdown im Chat, Modellfeld im Panel). Mit Manager ändert sie nur `choice.model`;
   *  ohne Manager schreibt sie das Modell der AKTIVEN lokalen Zeile (gefunden über `id`, nur ohne `id` über die URL) —
   *  das globale Modell-Feld gibt es dafür nicht mehr. `""` leert die Wahl (Manager) bzw. die Zeile („Server wählt“).
   *  Löst danach mit `force` neu auf (`onResolved` feuert; die Modell-Caches bleiben). Ohne aktiven Endpunkt: nichts.
   *  Bis zum Ende gilt die Wahl schon in `modelInUse()` und als Default von `complete()` ohne `model`.
   *  Origin: vault-rag/src/main.ts `applyChatModel`. */
  setModel(model: string): Promise<void>;
  /** Das Modell, das eine Anfrage jetzt mitschickt: die ausstehende Wahl von `setModel`, sonst `source().model`
   *  (der Auswahlname; vor der ersten Auflösung `""`). Der Name auf dem Draht steht in `source().sentModel`.
   *  Origin: vault-rag/src/main.ts `chatModelInUse`. */
  modelInUse(): string;
  /** Seit 0.87.0 (Modellzeile mit Gruppen, Spec § 5): die wählbaren Endpunkte des Managers in dessen Reihenfolge — dieselbe Auswahl wie das Endpunkt-Dropdown im
   *  Einstellungs-Tab (Fähigkeit, Transport-Opt-in), zusätzlich ohne abgeschaltete Einträge. Ohne Manager `[]`. */
  endpoints(): ModelBarEndpoint[];
  /** Der Endpunkt, den die Verbindung nach der letzten Auflösung wirklich benutzt: die Wahl, wenn sie sich materialisieren ließ, sonst der automatische.
   *  Vor der ersten Auflösung, ohne Manager und ohne Endpunkt `undefined`. */
  activeEndpointId(): string | undefined;
  /** Wie `activeEndpointId()`, kennt aber auch die lokale Liste: dort die Adresse der Zeile, die antwortet (`endpointKeyOf`). Daran bindet eine
   *  Modellwahl je Funktion (`functionModelAt`). */
  endpointKey(): string | undefined;
  /** Die Modellliste eines bestimmten Endpunkts, wirft nie (`managerModelList`). Mit `api.modelList` (additiv in API v1, optional) kommt die Erreichbarkeit vom Manager: ein gestoppter Server ist
   *  `{ models: [], reachable: false }`, ein Server ohne Liste `{ models: [], reachable: true }`. Nur im Rückfall auf `api.models(id)` (Manager ohne `modelList`) gilt: eine leere Liste ist `reachable: true`
   *  (der Manager unterscheidet Offline dort nicht von „keine Liste“, Spec § 4.7). Fehler, `ApiError`, eine Antwort falscher Form und ein Wurf sind `{ models: [], reachable: false }`. Ohne Manager `reachable: false`. */
  modelsOf(endpointId: string, opts?: { force?: boolean }): Promise<ModelListResult>;
  /** Die gespeicherte Wahl des Plugins (`getSettings().choice`, bereinigt). */
  choice(): EndpointChoice;
  /** Schreibt die Wahl (dieselbe Einstellung wie der Einstellungs-Tab, der denselben Weg nimmt), löst mit `force` neu auf und meldet über `subscribe`.
   *  Wirft, wenn sich die Wahl nicht übernehmen lässt. Löscht die Modell-Caches nicht. */
  setChoice(c: EndpointChoice): Promise<void>;
  /** Mehrfach-Abo: wird an denselben Stellen gerufen wie `onResolved` (nach `resolve()`, `setModel()`, `setChoice()`; bei `models()` nur nach einer Änderung).
   *  Ein werfender Zuhörer stört die anderen nicht. Gibt die Abmeldung zurück (idempotent). **Ein Zuhörer darf `resolve()` nicht rufen** (derselbe Kreis wie bei `onResolved`). */
  subscribe(cb: () => void): () => void;
  readonly session: RequestSession;
}

const NEUTRAL_SOURCE = (): RequestSectionState => ({
  family: null, familySource: "none", backend: "unknown", backendSource: "none", model: "", sentModel: "",
});

export function createLlmConnection(o: EmbeddingConnectionOptions): EmbeddingConnection;
export function createLlmConnection(o: LlmConnectionOptions): LlmConnection;
export function createLlmConnection(o: LlmConnectionOptions | EmbeddingConnectionOptions): LlmConnection | EmbeddingConnection {
  if (o.capability === "embedding") return createEmbeddingConnection(o);
  return createChatConnection(o);
}

function createChatConnection(o: LlmConnectionOptions): LlmConnection {
  if (o.capability === "image") {
    throw new Error(
      `createLlmConnection: capability "${o.capability}" ist reserviert und noch nicht gebaut — vorgesehen ist eine zweite Verbindung je Fähigkeit `
      + "(statt einer Verbindung mit zwei Listen). Bis dahin: die Endpunkt-Quelle direkt verdrahten (local-image-generator Bild).",
    );
  }
  const clock = o.clock ?? realClock;

  const plumbing = createEndpointPlumbing<LlmConnectionSettings>({
    ...(o.otherEndpoints ? { otherEndpoints: () => o.otherEndpoints?.() ?? [] } : {}),
    app: o.app, pluginId: o.pluginId, clock, getSettings: () => o.getSettings(), persist: (patch) => o.persist(patch),
    ...(o.probe ? { probe: o.probe } : {}), ...(o.listModels ? { listModels: o.listModels } : {}),
  });
  const { persist, probeOf, listOf, clientFor } = plumbing;   // `plumbing.applyModel` gleich unten (setModel)
  // Klartext-Schlüssel der lokalen Liste wandern beim Laden in den Schlüsselbund, mit und ohne Manager.
  plumbing.migrateOnLoad();
  const policy: TruncatedPolicy = o.truncated ?? "result";
  const fallback = o.transports?.fallback ?? "auto";
  const langNow = (): "en" | "de" => (typeof o.lang === "function" ? o.lang() : o.lang) ?? "en";
  const message = o.deviationMessage === null ? null
    : (o.deviationMessage ?? ((d: Deviation) => resolveLlmConnectionStrings({ lang: langNow() }).deviationNotice(d)));
  const session = createRequestSession({
    message: message ?? (() => ""),
    ...(message ? (o.notice ? { notice: o.notice } : {}) : { notice: () => {} }),
  });
  const backendProbe = createObsidianBackendProbe();
  const backendOf = o.backendOf ?? ((cfg: EndpointConfig) => backendProbe(cfg.url, cfg.model ?? "", cfg.apiKey, cfg.allowInsecureHttp));
  const modelCache = createModelListCache();
  const settingsCache = createModelListCache();

  /** Die Transport-Wahl, die `list()` und `resolve()` des Managers sehen: ohne Opt-in nur `http` (ältere Manager-Fassungen
   *  ignorieren das Feld). */
  /** Für `resolve()` und die Eintragswahl nur `anthropic` zusätzlich: ein Apple-Endpunkt wird nie automatisch gewählt,
   *  nur über `choice` (Welle 13), und das bleibt so. */
  const anthropicTransports = (): ("http" | "anthropic")[] | undefined => (o.transports?.anthropic ? ["http", "anthropic"] : undefined);
  /** Nur bei `"explicit"`: der automatische Weg ohne Claude. Sonst `undefined`, dann gilt `anthropicTransports()` auch für „Automatisch“. */
  const autoTransports = (): ("http" | "anthropic")[] | undefined => (o.transports?.anthropic === "explicit" ? ["http"] : undefined);
  const optInTransports = (): ("http" | "shortcuts" | "anthropic")[] | undefined => {
    const t = o.transports;
    if (!t?.shortcuts && !t?.anthropic) return undefined;
    return ["http", ...(t.shortcuts ? ["shortcuts" as const] : []), ...(t.anthropic ? ["anthropic" as const] : [])];
  };

  // ── Auflösung ──────────────────────────────────────────────────────────────────────────────
  let pending: Promise<EndpointSourceResult> | null = null;
  // Ruft der laufende Lauf `onResolved`? `resolve()` immer; `models()` löst still auf und meldet nur, wenn das Ergebnis neu ist (siehe `sameSource`).
  // Ein `resolve()`, das einem stillen Lauf beitritt, hebt den Wunsch auf `true`, sonst verlöre es seinen Rückruf.
  let pendingNotify = false;
  // Läuft gerade der synchrone Teil von `onResolved`? (Wiedereintrittssperre in `resolveInternal`.)
  let inOnResolved = false;
  let last: EndpointSourceResult | null = null;
  // Was `source()` zeigt: die letzte abgeschlossene Auflösung, auch nach `invalidate()` bis die neue da ist.
  let shown: EndpointSourceResult | null = null;
  // Seit dem letzten `invalidate()` abgeschlossen? Steuert die Auflösung beim Zeichnen der Einstellungen (ein „kein Endpunkt“
  // wird nicht gemerkt, löst aber auch keine Endlosschleife aus).
  let freshSinceInvalidate = false;
  const subscribers = new Set<() => void>();

  async function resolveNow(): Promise<EndpointSourceResult> {
    const s = o.getSettings();
    const manager = findEndpointManager(o.app);
    // Ruht die lokale Liste (Manager, `managerOnly`), wird sie nicht hydriert, ein Klartext-Schlüssel darin aber trotzdem verschoben.
    if (o.managerOnly || manager) plumbing.migrateStored();
    const local = o.managerOnly || manager
      ? []
      : prepareLocalEndpoints({
        app: o.app, pluginId: o.pluginId, list: s.endpoints, other: o.otherEndpoints?.() ?? [],
        persist: (list) => persist({ endpoints: list }),
      });
    const r = await resolveEndpointSource({
      manager, local, capability: o.capability, caller: o.caller,
      ...(anthropicTransports() ? { transports: anthropicTransports() } : {}),
      ...(autoTransports() ? { autoTransports: autoTransports() } : {}),
      // Ohne Manager gilt die Wahl nur mit `strictChoice` (sie sperrt dann die lokale Liste); sonst bliebe ein Modellname des Managers an der lokalen Zeile hängen.
      ...((manager || (o.strictChoice && s.choice?.endpointId)) && s.choice ? { choice: s.choice } : {}),
      ...(o.strictChoice ? { strictChoice: true } : {}),
      backendOf,
    }, async (cfg) => (o.managerOnly ? false : probeOf(cfg)));
    // Der aktive Endpunkt steht im Ergebnis (`r.endpointId`, die `id` des `ResolvedEndpoint`): gelesen, nicht aus `list()` geraten (Welle 34, Paket 9). Eine verwaiste Wahl (`reason`) hat die Auflösung nicht benutzt,
    // das Ergebnis trägt dann die `id` des automatischen Endpunkts. Ohne brauchbare `id` bleibt der Endpunkt unbekannt.
    return r;
  }

  /** Dieselbe Quelle für die Anzeige? Was ein Konsument in `onResolved` neu zeichnet: Modell, gesendetes Modell, Familie samt Anzeigefamilie und Herkunft, Backend samt Herkunft,
   *  Endpunkt (Art, Adresse, Kennung, Manager-Endpunkt `endpointId`), Transport und Grund. Jedes Merkmal hat einen Einzelfall in `tests/llm-connection.test.ts`.
   *  **Bewusst nicht verglichen: `shortcut`** (die Konfiguration des Shortcuts-Transports): sie hängt am Endpunkt, und der Endpunkt samt `transport` ist verglichen; zeichnet ein Konsument
   *  sie einmal selbst, kommt sie mit einem Einzelfall hinein (Entscheidung Welle 33). Ebenso nicht: `defaultModel` und `models` (die Tabelle des Managers; was daraus zu sehen ist, steht in `sentModel` und `family`). */
  function sameSource(a: EndpointSourceResult | null, b: EndpointSourceResult): boolean {
    return a !== null && a.kind === b.kind && a.config?.url === b.config?.url && a.config?.id === b.config?.id && a.endpointId === b.endpointId && a.model === b.model
      && a.sentModel === b.sentModel && a.family === b.family && a.displayFamily === b.displayFamily && a.familySource === b.familySource
      && a.backend === b.backend && a.backendSource === b.backendSource && a.reason === b.reason && a.transport === b.transport;
  }

  /** Ist die Familie jetzt bekannt, ziehen Überschreibungen unter `unknown` auf sie um (`pure/unknown-overrides`). Synchron
   *  übernommen, bevor `complete()` die Einstellungen liest; ein Speicherfehler stört die Auflösung nicht. */
  function adoptOverrides(r: EndpointSourceResult): void {
    const warn = (e: unknown): void => { console.warn(`${o.pluginId}: could not move request overrides to the model family: ${errorMessage(e)}`); };
    try {
      const request = o.getSettings().request;
      if (!r.config || !r.family || !request) return;
      const next = adoptUnknownOverrides(request, r.family);
      if (next) void persist({ request: next }).catch(warn);
    } catch (e) {
      warn(e);
    }
  }

  /** `quiet`: nur `models()`. Ein stiller Lauf ruft `onResolved` bei einem Ergebnis, das sich vom zuletzt gezeigten nicht unterscheidet, nicht. */
  function resolveInternal(opts: { force?: boolean } | undefined, quiet: boolean): Promise<EndpointSourceResult> {
    // Wiedereintrittssperre (0.70.1): ein `resolve()`, das SYNCHRON aus dem eigenen `onResolved`-Rückruf kommt (auch mittelbar über synchrone Aufrufer), löst auf, meldet aber
    // nur ein geändertes Ergebnis, wie `models()`. Ohne sie lief ein Rückruf, der `resolve()` rief, im Kreis (Renderer 101 % CPU, kuroset-w27 am settings-assistant). Nicht
    // gedeckt: ein Rückruf, der `resolve()` erst nach einem Warten ruft (E/A, Timer): dort ist der Aufrufer dran (Kopfkommentar, MIGRATION § 0.70.0).
    if (inOnResolved) quiet = true;
    const manager = findEndpointManager(o.app);
    // Der Manager kann jederzeit deaktiviert werden: seine Quelle wird nie gemerkt.
    if (!opts?.force && !manager && last !== null && last.kind !== "manager") return Promise.resolve(last);
    if (!opts?.force && pending !== null) {
      if (!quiet) pendingNotify = true;
      return pending;
    }
    pendingNotify = !quiet;
    // Gemerkt wird nur ein Treffer: „kein Endpunkt“ (Server beim Start aus) klebt sonst bis zur nächsten Listenänderung.
    const p = resolveNow().then((r) => {
      if (pending === p) {
        pending = null;
        const notify = pendingNotify || !sameSource(shown, r);
        pendingNotify = false;
        last = r.config !== null ? r : null;
        shown = r;
        freshSinceInvalidate = true;
        adoptOverrides(r);
        if (notify) {
          inOnResolved = true;
          try { o.onResolved?.(r); } catch { /* ein Fehler im UI-Callback darf die Auflösung nicht scheitern lassen */ }
          // Die Zuhörer der Modellzeile (`subscribe`) an derselben Stelle und unter derselben Sperre; jeder in eigenem `try`.
          for (const cb of [...subscribers]) { try { cb(); } catch { /* ein Zuhörer stört die anderen nicht */ } }
          inOnResolved = false;
        }
      }
      return r;
    },
      (e: unknown) => { if (pending === p) pending = null; throw e; });
    pending = p;
    return p;
  }
  /** `strictChoice`: eine gemerkte oder noch laufende Auflösung kann von vor der Wahl oder von der lokalen Liste stammen. */
  const misfit = (r: EndpointSourceResult): boolean => {
    const wanted = o.strictChoice ? o.getSettings().choice?.endpointId : undefined;
    return !!wanted && r.config !== null && (r.kind !== "manager" || (r.endpointId !== undefined && r.endpointId !== wanted));
  };
  const resolve = async (opts?: { force?: boolean }): Promise<EndpointSourceResult> => {
    let r = await resolveInternal(opts, false);
    if (misfit(r)) r = await resolveInternal({ force: true }, false);
    return misfit(r) ? { ...r, kind: "manager", config: null, model: "", sentModel: "", reason: "unreachable" } : r;
  };
  // `pending` hält die Auflösung nur, solange sie läuft; danach bewahrt `last` die lokale.
  function invalidate(): void { pending = null; last = null; client = null; freshSinceInvalidate = false; modelCache.clear(); settingsCache.clear(); }

  // ── Modellliste ────────────────────────────────────────────────────────────────────────────
  async function models(opts?: { force?: boolean; unfiltered?: boolean }): Promise<ModelListResult> {
    const shape = opts?.unfiltered ? (list: ModelListResult): ModelListResult => list : filtered;
    const r = await resolveInternal(undefined, true);
    if (r.kind === "manager") {
      const api = findEndpointManager(o.app);
      const id = r.endpointId;
      if (!api || !id) return { models: [], reachable: false };
      return shape(await managerModelList(api, id, opts), id);
    }
    if (!r.config) return { models: [], reachable: false };
    const key = normalizeEndpoint(r.config.url);
    if (opts?.force) modelCache.invalidate(key);
    const cfg = r.config;
    return shape(await modelCache.load(key, { listModels: () => listOf(cfg), probe: async () => ({ reachable: await probeOf(cfg) }) }));
  }

  function filtered(list: ModelListResult, endpointId?: string): ModelListResult {
    const keep = o.modelFilter;
    if (!keep) return list;
    const api = endpointId === undefined ? null : findEndpointManager(o.app);
    const transports = optInTransports();
    const infos = api?.list(transports ? { capability: o.capability, transports } : { capability: o.capability }).find((e) => e.id === endpointId)?.models;
    return { ...list, models: filterModelIds(list.models, infos, keep) };
  }

  // ── Anzeige ────────────────────────────────────────────────────────────────────────────────
  function source(): RequestSectionState {
    const r = shown;
    if (!r) return NEUTRAL_SOURCE();
    return {
      family: r.family, familySource: r.familySource, backend: r.backend, backendSource: r.backendSource,
      model: r.model, sentModel: r.sentModel,
      ...(r.displayFamily ? { displayFamily: r.displayFamily } : {}),
      ...(r.defaultModel ? { defaultModel: r.defaultModel } : {}),
      ...(r.transport ? { transport: r.transport } : {}),
      ...(r.reason ? { reason: r.reason } : {}),
      ...profilePart(r),
    };
  }
  /** Das Profil wird bei jedem Lesen frisch beim Manager gefragt: eine Änderung dort gilt ohne neue Auflösung. */
  function profilePart(r: Pick<EndpointSourceResult, "kind" | "model" | "sentModel">): Pick<RequestSectionState, "profile"> {
    const profile = r.kind === "manager" ? managerProfile(findEndpointManager(o.app), r.model, r.sentModel) : undefined;
    return profile ? { profile } : {};
  }
  function thinkingContext(model?: string): ThinkingContext {
    const chosen = model || pendingModel || "";
    if (chosen !== "" && shown) {
      const d = describeModel(chosen, shown.models);
      return { model: d.sentModel, ...profilePart({ kind: shown.kind, model: chosen, sentModel: d.sentModel }) };
    }
    const s = source();
    const wire = s.sentModel || s.model;
    return { ...(wire ? { model: wire } : {}), ...(s.profile ? { profile: s.profile } : {}) };
  }

  // ── Modellwahl eines Panels ────────────────────────────────────────────────────────────────
  let pendingModel: string | null = null;

  async function setModel(m: string): Promise<void> {
    pendingModel = m;
    try { await plumbing.applyModel(m, resolve, activeEndpointId(), shown?.reason !== undefined && shown.config !== null); }
    finally { if (pendingModel === m) pendingModel = null; }
  }

  const modelInUse = (): string => pendingModel ?? source().model;

  // ── Endpunktwahl der Modellzeile (0.87.0) ──────────────────────────────────────────────────
  function endpoints(): ModelBarEndpoint[] {
    const api = findEndpointManager(o.app);
    if (!api) return [];
    // Dieselbe Auswahl wie das Endpunkt-Dropdown des Einstellungs-Tabs (`buildEndpointSourceSection`): Fähigkeit und Transport-Opt-in.
    const list = api.list(optInTransports() ? { capability: o.capability, transports: optInTransports() } : { capability: o.capability });
    return list.filter((e) => e.enabled).map((e) => ({ id: e.id, label: e.label, ...(e.defaultModel ? { defaultModel: e.defaultModel } : {}) }));
  }
  const endpointKey = (): string | undefined => (shown ? endpointKeyOf(shown) : undefined);
  const activeEndpointId = (): string | undefined => (shown?.kind === "manager" && shown.config ? shown.endpointId : undefined);
  async function modelsOf(endpointId: string, opts?: { force?: boolean }): Promise<ModelListResult> {
    const api = findEndpointManager(o.app);
    if (!api) return { models: [], reachable: false };
    return filtered(await managerModelList(api, endpointId, opts), endpointId);
  }
  const choice = (): EndpointChoice => sanitizeChoice(o.getSettings().choice);
  /** Die eine Stelle, die die Wahl schreibt (CORE-META-16): die Modellzeile und das Endpunkt-Dropdown des Einstellungs-Tabs. */
  async function setChoice(c: EndpointChoice): Promise<void> {
    await persist({ choice: sanitizeChoice(c) });
    invalidate();
    await resolve({ force: true });
  }
  function subscribe(cb: () => void): () => void {
    subscribers.add(cb);
    return () => { subscribers.delete(cb); };
  }

  // ── Anfrage ────────────────────────────────────────────────────────────────────────────────
  let client: { key: string; chat: ChatClient } | null = null;
  let anthropicState: AnthropicState | null = null;
  function chatClientFor(src: EndpointSourceResult): ChatClient {
    const cfg = src.config as EndpointConfig;
    const key = `${normalizeEndpoint(cfg.url)}\n${cfg.apiKey ?? ""}\n${src.transport ?? "http"}\n${src.shortcut?.name ?? ""}`;
    if (client && client.key === key) return client.chat;
    const t = o.transports ?? {};
    const shortcuts = typeof t.shortcuts === "function" ? (src.shortcut ? t.shortcuts(src.shortcut) : undefined) : t.shortcuts;
    const http = t.http ?? xhrSseTransport;
    const httpFallback = fallback === "auto" ? (t.httpFallback ?? requestUrlTransport) : undefined;
    let anthropic: { primary: SseTransport; fallback?: SseTransport } | undefined;
    if (t.anthropic === true || t.anthropic === "explicit") {
      // Zustand (Denkblöcke je Werkzeug-Id, Modell-Liste) teilen sich Stream und Rückfall; er lebt so lange wie die Verbindung.
      const state = anthropicState ??= createAnthropicState();
      anthropic = {
        primary: createAnthropicChatTransport({ http, state, clock }),
        ...(httpFallback ? { fallback: createAnthropicChatTransport({ http: httpFallback, state, clock }) } : {}),
      };
    } else if (t.anthropic) anthropic = { primary: t.anthropic };
    const choice = transportFor(src, {
      http,
      ...(httpFallback ? { httpFallback } : {}),
      ...(shortcuts ? { shortcuts } : {}),
      ...(anthropic ? { anthropic } : {}),
    });
    const to = o.timeouts ?? {};
    // Ein Kurzbefehl braucht seine eigene Frist (+10 s Luft), sonst bricht der Client vor ihm ab.
    const floor = src.shortcut ? src.shortcut.timeoutMs + 10_000 : 0;
    const chat = createChatClient({
      transport: choice.primary,
      ...(choice.fallback ? { fallbackTransport: choice.fallback } : {}),
      clock,
      ...(o.redact !== undefined ? { redact: o.redact } : {}),
      idleTimeoutMs: to.idleMs ?? DEFAULT_IDLE_TIMEOUT_MS,
      firstChunkTimeoutMs: Math.max(to.firstChunkMs ?? JIT_FIRST_CHUNK_TIMEOUT_MS, floor),
      ...(to.toolIdleMs !== undefined ? { toolCallIdleTimeoutMs: to.toolIdleMs } : {}),
      ...(to.nonStreamMs !== undefined || floor > 0 ? { nonStreamTimeoutMs: Math.max(to.nonStreamMs ?? 0, floor) } : {}),
    });
    client = { key, chat };
    return chat;
  }

  function maxTokensFor(mode: ModeId): number | undefined {
    return typeof o.maxTokens === "function" ? o.maxTokens(mode) : o.maxTokens;
  }

  async function complete(req: CompleteRequest, h: CompleteHandlers = {}): Promise<LlmResult> {
    const resolved0 = await resolve();
    // Anderes Modell je Aufruf: Alias und Familie für DIESES Modell (Manager-Tabelle, sonst Name).
    let src = resolved0;
    const wanted = h.model !== undefined && h.model !== "" ? h.model : (pendingModel ?? "");
    if (wanted !== "") {
      const d = describeModel(wanted, resolved0.models);
      const { displayFamily: _drop, ...rest } = resolved0;
      src = { ...rest, model: wanted, family: d.family, familySource: d.familySource, sentModel: d.sentModel, ...(d.displayFamily ? { displayFamily: d.displayFamily } : {}) };
    }
    // Das Profil gehört zum Modell dieses Aufrufs (auch zu einem eigenen Modell je Aufruf) und wird frisch gefragt.
    const { profile: _stale, ...without } = src;
    src = { ...without, ...profilePart(src) };
    const fail = (kind: "no-endpoint", detail: string, extra: Pick<NoEndpointResult, "reason" | "transport"> = {}): LlmResult => {
      const now = clock.now();
      return { ok: false, kind, detail, ...extra, partial: "", reasoning: "", timing: { startedAt: now, endedAt: now }, redactions: 0, facts: null, deviations: [], source: src };
    };
    if (!src.config) return fail("no-endpoint", src.reason ?? "no-endpoint");

    let chat: ChatClient;
    try { chat = chatClientFor(src); }
    catch (e) {
      if (e instanceof TransportMissingError) return fail("no-endpoint", e.message, { reason: "transport-missing", transport: e.transport });
      return fail("no-endpoint", errorMessage(e));
    }

    const mode = h.mode ?? o.mode;
    const settings = o.getSettings().request ?? DEFAULT_REQUEST_SETTINGS;
    const wire = src.sentModel || src.model;
    const thinkingContextNow: ThinkingContext = { ...(wire ? { model: wire } : {}), ...(src.profile ? { profile: src.profile } : {}) };
    const thinking = h.thinking ?? thinkingFor(settings, mode, thinkingContextNow);
    const famKey: FamilyKey = src.family ?? "unknown";
    const budget = maxTokensFor(mode);
    const wantStream = h.stream ?? o.stream;
    const resolved = resolveRequestParams({
      family: src.family, mode, backend: src.backend, thinking,
      // Das Modell, das auf den Draht geht: mit ihm klemmt code-kit die Stufe auf die des Modells (max auf Opus 4.5 geht als high raus), und der Abschnitt „Anfrage“ zeigt dasselbe.
      ...((src.sentModel || src.model) !== "" ? { model: src.sentModel || src.model } : {}),
      ...(budget !== undefined ? { maxTokens: budget } : {}),
      // Ohne Stream (code-kit 0.66.0): die Reserve von xhigh und max rechnet wie high (16000, nicht 64000), sonst läuft die Anfrage ins Zeitlimit.
      ...(wantStream !== undefined ? { stream: wantStream } : {}),
      overrides: settings.overrides[mode]?.[famKey] ?? {},
      ...(src.profile ? { profile: src.profile } : {}),
    });
    // Werte je Aufruf, die das Profil nicht annimmt (Claude: temperature), gehen nicht raus und werden gemeldet.
    const call = splitCallOverrides(h.overrides, { family: src.family, backend: src.backend });
    const params: Record<string, unknown> = { ...resolved.params, ...call.kept };
    const dropped = overrideDroppedDeviation(call.dropped);
    const dropNotice: Deviation[] = dropped ? [dropped] : [];
    // Ein Aufruf mit eigenem Modell oder eigener Denkstufe gehört nicht zur eingestellten Anfrage: die Ansicht „Anfrage“ (Werte und Abweichungen) bleibt, gemeldet wird trotzdem.
    const own = (h.model !== undefined && h.model !== "" && h.model !== (pendingModel ?? resolved0.model))
      || (h.thinking !== undefined && h.thinking !== thinkingFor(settings, mode, thinkingContextNow));
    if (!own) session.recordRequest(params);
    const how = { notice: h.notices !== false, ...(own ? { record: false } : {}) };
    session.report(dropNotice, how);

    const messages = req.messages ?? req.buildMessages?.(src) ?? [];
    const raw = await chat.complete({
      endpoint: src.config, model: src.sentModel || src.model, messages, params,
      ...(h.responseSchema ? { responseSchema: h.responseSchema } : {}),
      ...(wantStream !== undefined ? { stream: wantStream } : {}),
      ...(h.includeUsage !== undefined ? { includeUsage: h.includeUsage } : {}),
      ...((h.restoreContent ?? o.restoreContent) !== undefined ? { restoreContent: h.restoreContent ?? o.restoreContent } : {}),
      ...(h.normalizeChars !== undefined ? { normalizeChars: h.normalizeChars } : {}),
      ...(h.signal ? { signal: h.signal } : {}),
      ...(h.onToken ? { onToken: h.onToken } : {}),
      ...(h.onReasoning ? { onReasoning: h.onReasoning } : {}),
      ...(h.onContentReset ? { onContentReset: h.onContentReset } : {}),
      // Die Familie der Quelle (Manager-Tabelle oder Namensrater) entscheidet; ohne sie rät der Client am Modellnamen.
      ...(src.family !== null ? { thinkChannel: src.family === "gemma4" } : {}),
    });

    const facts = responseFactsOf(raw);
    const checked = facts ? checkResponse({ family: src.family, thinking, backend: src.backend }, facts) : [];
    session.report(checked, how);
    const deviations = [...dropNotice, ...checked];

    const mapped = mapTruncated(raw, policy);
    const result: ChatResult = mapped === raw ? raw : {
      ok: true, content: mapped.ok ? mapped.content : "", reasoning: mapped.reasoning, toolCalls: [],
      finishReason: "length", truncated: true, streamed: true, timing: raw.timing,
      ...(raw.usage ? { usage: raw.usage } : {}),
      ...(raw.redactions !== undefined ? { redactions: raw.redactions } : {}),
      ...(raw.retriedWithoutSchema !== undefined ? { retriedWithoutSchema: raw.retriedWithoutSchema } : {}),
    };
    return { ...result, facts, deviations, source: src, ...(src.transport === "shortcuts" ? {} : { params: { ...params } }) };
  }

  // ── Settings ───────────────────────────────────────────────────────────────────────────────
  function renderSettings(containerEl: HTMLElement, input?: LlmConnectionStrings | LlmConnectionStringsOverride): void {
    const strings = resolveLlmConnectionStrings(input);
    const rerender = (): void => { containerEl.empty(); renderSettings(containerEl, input); };
    // Bei managerOnly gibt es keine lokale Liste: der Kit-Default-Text ohne diesen Satz (ein eigener Text des Konsumenten bleibt).
    const isKitDefault = (t: string): boolean => t === LLM_CONNECTION_STRINGS_EN.endpointSource.managedDesc || t === LLM_CONNECTION_STRINGS_DE.endpointSource.managedDesc;
    const desc = o.managerOnly ? strings.managedDescManagerOnly : o.strictChoice ? strings.managedDescStrict : undefined;
    const sourceStrings = desc !== undefined && isKitDefault(strings.endpointSource.managedDesc)
      ? { ...strings.endpointSource, managedDesc: desc }
      : strings.endpointSource;
    // Noch nie aufgelöst (Tab als Erstes geöffnet): im Hintergrund auflösen und einmal neu zeichnen.
    if (!freshSinceInvalidate && pending === null) void resolve().then(rerender).catch(() => { /* source() bleibt neutral */ });
    let saved: Promise<void> = Promise.resolve();
    buildEndpointSourceSection({
      app: o.app, containerEl, capability: o.capability, caller: o.caller, pluginId: o.pluginId,
      ...(o.modelFilter ? { modelFilter: o.modelFilter } : {}),
      ...(optInTransports() ? { transports: optInTransports() } : {}),
      ...(autoTransports() ? { autoTransports: autoTransports() } : {}),
      ...(o.strictChoice ? { strictChoice: true } : {}),
      choice: () => o.getSettings().choice ?? {},
      setChoice,
      local: () => (o.managerOnly ? [] : o.getSettings().endpoints),
      strings: sourceStrings,
      renderLocalList: () => {
        // Manager-only: es gibt keine lokale Liste, nur den Hinweis; `endpoints` wird nur geschrieben, um einen Klartext-Schlüssel herauszunehmen.
        if (o.managerOnly) { new Setting(containerEl).setDesc(strings.noManager); return; }
        buildEndpointList({
          containerEl, label: strings.listLabel, desc: strings.listDesc, placeholder: strings.listPlaceholder,
          strings: strings.endpointList, cache: settingsCache,
          get: () => o.getSettings().endpoints,
          set: (eps) => { saved = persist({ endpoints: eps }); },
          active: () => shown?.config?.url ?? null,
          clientFor: (cfg) => {
            const c = clientFor(cfg);
            return o.modelFilter ? { probe: () => c.probe(), listModels: async () => filterModelIds(await c.listModels(), undefined, o.modelFilter) } : c;
          },
          save: () => saved,
          reconnect: async () => { invalidate(); await resolve().catch(() => undefined); },
          rerender, app: o.app, pluginId: o.pluginId,
          ...(o.otherEndpoints ? { other: () => o.otherEndpoints?.() ?? [] } : {}),
          ...(o.contextLength === false ? {} : { modelContext: plumbing.modelContext }),
          ...(o.isSearchOnly ? { isSearchOnly: o.isSearchOnly } : {}),
        });
      },
      rerender,
    });
    buildRequestSection({
      containerEl, modes: o.modes ?? [o.mode],
      state: source,
      settings: () => o.getSettings().request ?? DEFAULT_REQUEST_SETTINGS,
      save: (s) => persist({ request: s }),
      maxTokens: maxTokensFor,
      session, strings: strings.request, rerender,
      openManager: () => { openEndpointManagerSettings(o.app); },
      ...(o.stream !== undefined ? { stream: o.stream } : {}),
      loadedModels: () => {
        const cfg = (shown ?? last)?.config;
        if (!cfg) return Promise.resolve(null);
        return (o.loadedModels ?? ((c: EndpointConfig) => fetchLoadedModelsAt(c.url, c.apiKey, { timers: clock, allowInsecureHttp: c.allowInsecureHttp })))(cfg);
      },
      ...(o.levelPicker !== undefined ? { levelPicker: o.levelPicker } : {}),
    });
  }

  return {
    resolve, invalidate, models, source, thinkingContext, complete, renderSettings, setModel, modelInUse,
    endpoints, activeEndpointId, endpointKey, modelsOf, choice, setChoice, subscribe,
    hideSettings: () => { settingsCache.clear(); plumbing.modelContext.clear(); },
    session,
  };
}
