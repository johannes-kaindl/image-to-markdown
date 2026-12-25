// vendored from obsidian-kit@0.171.0, src/pure/llm-settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import {
  fillMissingRowModels,
  migrateEndpointListChecked,
  type EndpointConfig,
} from "./endpoint_config";
import { isRecord } from "./is-record";
import {
  DEFAULT_REQUEST_SETTINGS, sanitizeRequestSettings, type LegacyRequestMigration, type RequestSettings,
} from "./sampling-profiles";
import { sanitizeChoice, type EndpointChoice } from "./endpoint-source";

/** Einstellungsblock „LLM-Endpunkte“ eines Plugins: die lokale Endpunkt-Liste, die Wahl beim Endpoint Manager und die
 *  Anfrage-Einstellungen (Sampling, Denkstufe). Eine Form für alle Träger; die Namen der Felder in `data.json` bestimmt der
 *  Träger über {@link LlmSettingsKeys}, damit keine gespeicherte Datei bricht.
 *
 *  Herkunft (Welle 40, K10): json-editor `src/core/repair/settings.ts:11-45` (Vorlage: Block, `dropped`), svg-studio
 *  `src/core/settings.ts:36-75` (Pfade in `dropped`), koda-agent `src/core/settings-types.ts:180,253`, lingotuner
 *  `src/core/settings.ts:56-84` (Altmodell, Schlüssel `choice`), settings-assistant `src/core/settings.ts:30-78` (Schlüssel
 *  `endpointChoice`, Altmodell `localModel`), 3d-codeblocks `src/core/settings-types.ts:111-153` (Schlüssel `endpointChoice`),
 *  ghostline `src/core/settings.ts:47-60`. */
export interface LlmSettings {
  endpoints: EndpointConfig[];
  /** Wahl beim Endpoint Manager (Endpunkt-ID + Modell); leer = automatisch. */
  choice: EndpointChoice;
  request: RequestSettings;
  /** Eigene Wahl je Funktion (Kennung wie in LLM Lab). Fehlt das Feld oder der Eintrag, gilt die Wahl des Plugins; leere
   *  Einträge werden nicht gespeichert. */
  functions?: FunctionChoices;
}

export type FunctionChoices = Record<string, EndpointChoice>;

/** Liest die Wahl je Funktion aus `data.json`: je Eintrag {@link sanitizeChoice}, leere fallen weg; nichts übrig ergibt `undefined`. */
export function sanitizeFunctionChoices(raw: unknown): FunctionChoices | undefined {
  if (!isRecord(raw)) return undefined;
  const entries = Object.entries(raw)
    .filter(([id]) => id !== "" && id !== "__proto__")
    .map(([id, value]) => [id, sanitizeChoice(value)] as const)
    .filter(([, choice]) => choice.endpointId !== undefined || choice.model !== undefined);
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

/** Die gespeicherte Wahl einer Funktion; `{}` heißt „wie Plugin“. */
export function functionChoice(choices: FunctionChoices | undefined, id: string): EndpointChoice {
  return choices !== undefined && Object.prototype.hasOwnProperty.call(choices, id) ? { ...choices[id] } : {};
}

/** Neue Zuordnung mit der Wahl für `id`; eine leere Wahl entfernt den Eintrag, und ohne Einträge gibt es `undefined`. */
export function withFunctionChoice(choices: FunctionChoices | undefined, id: string, choice: EndpointChoice): FunctionChoices | undefined {
  return sanitizeFunctionChoices({ ...choices, [id]: choice });
}

/** Das eigene Modell einer Funktion an dem Endpunkt, der gerade antwortet (`endpointKeyOf`, `LlmConnection.endpointKey()`); `""` heißt „wie Plugin“.
 *  Ein Modellname gilt nur dort, wo er gewählt wurde: nach einem Wechsel folgt die Funktion wieder dem Plugin, statt einen Server nach einem Modell zu
 *  fragen, das er nicht hat. Die Wahl bleibt gespeichert und gilt wieder, sobald der Endpunkt zurück ist. Eine Wahl ohne Endpunkt gilt überall. */
export function functionModelAt(choices: FunctionChoices | undefined, id: string, endpointKey: string | undefined): string {
  const stored = functionChoice(choices, id);
  if (stored.endpointId !== undefined && stored.endpointId !== endpointKey) return "";
  return stored.model?.trim() ?? "";
}

/** Die Feldnamen im gespeicherten Objekt. Fehlt ein Name, gilt der Standard (`endpoints`, `choice`, `request`). */
export interface LlmSettingsKeys {
  endpoints?: string;
  choice?: string;
  request?: string;
  functions?: string;
  /** Altschlüssel des früheren globalen Modells (lingotuner `model`, settings-assistant `localModel`): sein Wert geht einmal in
   *  die Zeilen ohne Modell (`fillMissingRowModels`). Der Aufrufer entfernt den Altschlüssel aus seinem Ergebnis, sonst füllte
   *  die Migration bei jedem Start eine absichtlich geleerte Zeile wieder auf. Ohne Angabe: keine Migration. */
  legacyModel?: string;
}

export interface LoadLlmSettingsOptions {
  /** Liste, die gilt, wenn das Feld fehlt oder keine Liste ist. Standard: {@link defaultLlmEndpoints}. Träger, die ohne eigenen
   *  Endpunkt nur über den Endpoint Manager laufen (svg-studio, settings-assistant), übergeben `[]`. */
  defaultEndpoints?: readonly EndpointConfig[];
  /** Altfeld-Migrationen des Anfrage-Blocks (lingotuner `suppressThinking` → `foldLegacyThinking`): jede liest aus dem ganzen
   *  `raw` und schreibt in den gesäuberten Block, in der Reihenfolge der Liste. Der Aufrufer entfernt die Altfelder selbst. */
  requestMigrations?: readonly LegacyRequestMigration[];
}

/** Vorgabe-URL eines lokalen OpenAI-kompatiblen Servers (LM Studio). `127.0.0.1` statt `localhost`: `localhost` löst auf macOS
 *  zuerst zu `::1` auf, und ein Server, der nur IPv4 bedient, antwortet dann nicht. json-editor, koda-agent und lingotuner
 *  trugen schon diese Form; yijing-oracle (`localhost`) wird angeglichen. */
export const DEFAULT_LLM_ENDPOINT_URL = "http://127.0.0.1:1234";

/** Frische Vorgabe-Liste (nie geteilt: Aufrufer mutieren das Ergebnis). */
export function defaultLlmEndpoints(): EndpointConfig[] {
  return [{ url: DEFAULT_LLM_ENDPOINT_URL }];
}

/** Vorgabe-Block mit frischen Objekten. */
export function defaultLlmSettings(options: LoadLlmSettingsOptions = {}): LlmSettings {
  return {
    endpoints: (options.defaultEndpoints ?? defaultLlmEndpoints()).map((e) => ({ ...e })),
    choice: {},
    request: sanitizeRequestSettings(DEFAULT_REQUEST_SETTINGS).settings,
  };
}

/** Liest den LLM-Teil aus dem gespeicherten Objekt `raw` (der ganze `data.json`-Inhalt oder der Teilblock, der die Felder
 *  trägt; kein Objekt ergibt die Vorgabe). Werte werden geprüft, nie durchgereicht; Fremdfelder von `raw` kommen nicht ins
 *  Ergebnis, der Aufrufer behält sie selbst.
 *
 *  - `endpoints`: eine Liste läuft durch die Kit-Migration (`migrateEndpointListChecked`: Texte werden Zeilen, `id` und
 *    `secretId` bleiben, Klartext-`apiKey` bleibt zur Migration stehen). Eine leere oder ganz ungültige Liste bleibt leer;
 *    fehlt das Feld oder ist es keine Liste, gilt `defaultEndpoints`. Verworfene Einträge stehen in `dropped`.
 *  - `choice`: `sanitizeChoice`.
 *  - `request`: `sanitizeRequestSettings`, danach `requestMigrations`; die Befunde stehen mit dem Feldnamen davor in `dropped`
 *    (CORE-DATA-01: nie still verlieren; der Aufrufer meldet sie). */
export function loadLlmSettings(
  raw: unknown,
  keys: LlmSettingsKeys = {},
  options: LoadLlmSettingsOptions = {},
): { llm: LlmSettings; dropped: string[] } {
  const r = isRecord(raw) ? raw : {};
  const kEndpoints = keys.endpoints ?? "endpoints";
  const kChoice = keys.choice ?? "choice";
  const kRequest = keys.request ?? "request";
  const dropped: string[] = [];

  const list = r[kEndpoints];
  let endpoints: EndpointConfig[];
  if (Array.isArray(list)) {
    const checked = migrateEndpointListChecked(undefined, list as (string | EndpointConfig)[]);
    endpoints = checked.list;
    for (let i = 0; i < checked.dropped; i++) dropped.push(kEndpoints);
  } else {
    if (list !== undefined && list !== null) dropped.push(kEndpoints);
    endpoints = defaultLlmSettings(options).endpoints;
  }
  if (keys.legacyModel !== undefined) endpoints = fillMissingRowModels(endpoints, r[keys.legacyModel]);

  const request = sanitizeRequestSettings(r[kRequest]);
  for (const d of request.dropped) dropped.push(`${kRequest}.${d}`);
  for (const migrate of options.requestMigrations ?? []) migrate(r, request.settings);

  const kFunctions = keys.functions ?? "functions";
  if (r[kFunctions] !== undefined && r[kFunctions] !== null && !isRecord(r[kFunctions])) dropped.push(kFunctions);
  const functions = sanitizeFunctionChoices(r[kFunctions]);

  const llm: LlmSettings = { endpoints, choice: sanitizeChoice(r[kChoice]), request: request.settings };
  if (functions !== undefined) llm.functions = functions;
  return { llm, dropped };
}
