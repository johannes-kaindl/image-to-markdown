// vendored from obsidian-kit@0.162.1, src/apps/image-to-markdown/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`image-to-markdown:<name>`), under the contract of the kit (`cli-actions`).
// Each action translates parameters into the call the surface or the plugin API makes and the result into an answer; the work
// itself is in `main.ts`, `ocr_provider.ts`, `describe_provider.ts` and `fm_migration.ts`. All actions only read. The answers are
// English and do not go through the plugin's i18n.
import { endpointErrorSentence } from "../../../kit/endpoint-source";
import { cliTargetFile } from "../../../kit-obsidian/cli-actions";
import type { CliAction, CliCall } from "../../../kit-obsidian/cli-actions";
import { CliActionError, CLI_DEADLINE_MS, cliCount, cliStateText, cliWithDeadline, type CliOutcome } from "../../../kit/cli-contract";
import type { DescribeLength, DescribeProviderApi, DescribeProviderError } from "../../../kit/describe-provider";
import type { OcrProviderApi, OcrProviderError } from "../../../kit/ocr-provider";
import { redactText } from "../../../kit/redact";
import { splitList } from "../../../kit/split-list";
import type { TimeoutTimers } from "../../../kit/timeout";
import { diffMappings, type MigrationPlan } from "../core/fm-migration";
import { DEFAULT_FM_MAP, type FrontmatterMap } from "../core/frontmatter-map";
import { SUPPORTED_EXTS } from "../core/img-to-md";
import type { ImageToMarkdownSettings } from "./settings";

export { CLI_DEADLINE_MS };

/** What the actions need from the plugin. */
export interface ImageCliDeps {
  /** The plugin API other plugins call (`extractText`, `describeImage`). */
  api: OcrProviderApi & DescribeProviderApi;
  ocrMethod(): ImageToMarkdownSettings["ocrMethod"];
  /** The check behind the status line of the sidebar: resolves the endpoint anew. */
  checkConnection(): Promise<{ config: unknown; model: string; backend: string; reason?: string }>;
  /** Why the last resolution gave no endpoint (an `ApiErrorCode` of the manager). */
  resolveReason(): string | undefined;
  endpointSource(): "manager" | "local";
  fmMap(): FrontmatterMap;
  /** The plan the migration dialog shows. */
  planFmMigration(oldMap: FrontmatterMap, newMap: FrontmatterMap): Promise<MigrationPlan>;
  timers: TimeoutTimers;
}

/** What the plugin knows at run time and the status command shows next to the settings. */
export interface ImageCliRuntime {
  endpointSource: "manager" | "local";
  model: string;
  resolveReason: string | undefined;
  sidebarOpen: boolean;
}

/** What `image-to-markdown:status` shows: named settings and switches. No endpoint address, no key, no prompt. */
export function cliState(s: ImageToMarkdownSettings, runtime: ImageCliRuntime): Record<string, unknown> {
  return {
    mode: s.mode,
    ocr_method: s.ocrMethod,
    prompt_preset: cliStateText(s.promptPreset),
    endpoint_source: runtime.endpointSource,
    local_endpoints: s.visionEndpoints.length,
    model: cliStateText(runtime.model) || "not resolved",
    resolve_reason: runtime.resolveReason ?? "none",
    export_folder: cliStateText(s.exportFolder) || "beside the source",
    describe_categories: cliStateText(s.describeTaxonomy.join(", ")),
    pdf_max_pages: s.pdfMaxPages,
    pdf_render_scale: s.pdfRenderScale,
    pdf_page_separator: s.pdfPageSeparator,
    pdf_use_text_layer: s.pdfUseTextLayer,
    sidebar_open: runtime.sidebarOpen,
  };
}


/** Waits for `work` at most the CLI deadline of the contract; then the signal is aborted and the answer is `failed`. */
const bounded = <T>(deps: ImageCliDeps, work: (signal: AbortSignal) => Promise<T>): Promise<T> =>
  cliWithDeadline(work, { what: "the request", timers: deps.timers, hint: "Run it in the sidebar of the plugin, which streams and can be stopped." });

function imagePath(call: CliCall): string {
  return cliTargetFile(call, { noun: "an image" }).path;
}

const CHOSEN_HINT = "Nothing is sent until the chosen endpoint works again or another one (or Automatic) is chosen in the settings of the plugin.";
/** The English sentence when the endpoint chosen in the plugin cannot be used; nothing steps in for it. A word the manager made up is not repeated. */
function chosenFailed(reason: string | undefined): string | undefined {
  const sentence = reason === "no-endpoint" ? undefined : endpointErrorSentence(reason, "vision");
  return sentence === undefined ? undefined : `no vision endpoint: ${sentence} (${reason})`;
}

/** An error value of the plugin API as an error of the contract. Text from a server is redacted and cut to one line. */
function providerError(deps: ImageCliDeps, path: string, error: OcrProviderError | DescribeProviderError): CliActionError {
  if (error.error === "not-found") return new CliActionError("not-found", `no image at "${path}"`);
  if (error.error === "unsupported") {
    return new CliActionError("usage", `${path} is not an image this action reads (${SUPPORTED_EXTS.join(", ")})`, "A PDF is transcribed in the sidebar of the plugin.");
  }
  if (error.error === "backend-unavailable") {
    const chosen = chosenFailed(deps.resolveReason());
    if (chosen !== undefined) return new CliActionError("refused", chosen, CHOSEN_HINT);
    return new CliActionError("refused", "no vision endpoint is reachable", "Check the endpoint in the settings, or run image-to-markdown:check-connection.");
  }
  return new CliActionError("failed", `reading ${path} failed: ${cliStateText(redactText(error.message).text) || error.error}`);
}

async function extractText(deps: ImageCliDeps, call: CliCall): Promise<CliOutcome> {
  const path = imagePath(call);
  if (deps.ocrMethod() === "shortcut") {
    throw new CliActionError(
      "refused",
      'the OCR method is "Apple Shortcut", which hands the image to the Shortcuts app and is not offered at the CLI',
      "Switch the OCR method to the vision model in the settings of the plugin.",
    );
  }
  const text = await bounded(deps, (signal) => deps.api.extractText(path, { signal }));
  if (typeof text !== "string") throw providerError(deps, path, text);
  if (text.trim() === "") throw new CliActionError("failed", `the model answered with no text for ${path}`);
  return {
    summary: `Read ${cliCount(Array.from(text).length, "character")} from ${path}; nothing was written.`,
    details: text.split("\n"),
    effect: "none",
    data: { image: path, text },
  };
}

const LENGTHS: readonly DescribeLength[] = ["short", "normal", "long"];
const LANGUAGES: readonly string[] = ["en", "de"];

function describeOptions(values: CliCall["values"]): { language?: string; length?: DescribeLength; categories?: string[] } {
  const { language, length, categories } = values;
  if (language !== undefined && !LANGUAGES.includes(language)) {
    throw new CliActionError("usage", `parameter "language" has to be one of ${LANGUAGES.join(", ")}`);
  }
  if (length !== undefined && !(LENGTHS as readonly string[]).includes(length)) {
    throw new CliActionError("usage", `parameter "length" has to be one of ${LENGTHS.join(", ")}`);
  }
  const list = categories === undefined ? undefined : splitList(categories);
  if (list !== undefined && list.length === 0) {
    throw new CliActionError("usage", 'parameter "categories" names no category', "Give a comma-separated list, or leave it away to use the categories of the settings.");
  }
  return {
    ...(language === undefined ? {} : { language }),
    ...(length === undefined ? {} : { length: length as DescribeLength }),
    ...(list === undefined ? {} : { categories: list }),
  };
}

async function describeImage(deps: ImageCliDeps, call: CliCall): Promise<CliOutcome> {
  const options = describeOptions(call.values);
  const path = imagePath(call);
  const result = await bounded(deps, (signal) => deps.api.describeImage(path, { ...options, signal }));
  if ("error" in result) throw providerError(deps, path, result);
  const tags = result.tags ?? [];
  return {
    summary: `Described ${path}; nothing was written.`,
    details: [
      ...result.text.split("\n"),
      ...(result.category === undefined ? [] : [`category: ${result.category}`]),
      ...(tags.length === 0 ? [] : [`tags: ${tags.join(", ")}`]),
    ],
    effect: "none",
    data: { image: path, text: result.text, category: result.category ?? null, tags, model: result.model ?? null },
  };
}

async function checkConnection(deps: ImageCliDeps): Promise<CliOutcome> {
  const source = await bounded(deps, () => deps.checkConnection());
  const reachable = source.config !== null;
  const via = deps.endpointSource();
  const chosen = via === "manager" && !reachable ? chosenFailed(source.reason) : undefined;
  const from = via === "manager" ? "the LLM Endpoint Manager" : "the endpoint list of the plugin";
  return {
    summary: reachable
      ? `A vision endpoint from ${from} answered${source.model === "" ? "" : ` (model ${cliStateText(source.model)})`}.`
      : chosen !== undefined ? `Nothing would be sent: ${chosen}.` : `No vision endpoint from ${from} is reachable.`,
    effect: "none",
    data: {
      reachable, endpoint_source: via, model: cliStateText(source.model), backend: source.backend,
      reason: source.reason ?? null,
    },
  };
}

const FIELDS = Object.keys(DEFAULT_FM_MAP) as (keyof FrontmatterMap)[];

function mappingChange(values: CliCall["values"]): { field: keyof FrontmatterMap; name: string } {
  const field = FIELDS.find((f) => f === values.field);
  if (field === undefined) throw new CliActionError("usage", 'parameter "field" has to name an entry of the frontmatter mapping', `One of ${FIELDS.join(", ")}.`);
  const name = (values.key ?? "").trim();
  if (name === "" || /[\r\n]/.test(name)) throw new CliActionError("usage", 'parameter "key" has to be one line of text');
  return { field, name };
}

async function previewFmMigration(deps: ImageCliDeps, call: CliCall): Promise<CliOutcome> {
  const { field, name } = mappingChange(call.values);
  const oldMap = deps.fmMap();
  const newMap: FrontmatterMap = { ...oldMap, [field]: name };
  const from = oldMap[field];
  const changed = diffMappings(oldMap, newMap).length > 0;
  const plan = changed ? await deps.planFmMigration(oldMap, newMap) : { migrations: [], conflicts: [] };
  const notes = plan.migrations.map((m) => m.path);
  return {
    summary: changed
      ? `Changing ${field} from "${from}" to "${name}" would rewrite ${cliCount(notes.length, "note")} of the vault and skip ${plan.conflicts.length} with a key conflict. Nothing was written.`
      : `${field} is already "${name}"; no note would change.`,
    details: [...notes.map((p) => `rewrite: ${p}`), ...plan.conflicts.map((p) => `conflict: ${p}`)],
    effect: "none",
    data: { field, from, to: name, notes, conflicts: plan.conflicts },
  };
}

/** The actions of this plugin. */
export function imageCliActions(deps: ImageCliDeps): CliAction[] {
  const wait = `Waits at most ${CLI_DEADLINE_MS / 1000} s.`;
  return [
    {
      name: "check-connection",
      description: `Resolve the vision endpoint anew, like the status line of the sidebar, and say whether one answers. ${wait}`,
      writes: false,
      run: () => checkConnection(deps),
    },
    {
      name: "extract-text",
      description: `Read the text of one image with the vision model (the plugin API extractText); sends the image to the endpoint of the settings and writes nothing. `
        + `A reply the server cut off is not marked. Refused while the OCR method is Apple Shortcut. ${wait}`,
      writes: false,
      scope: ["path", "file"],
      run: (call) => extractText(deps, call),
    },
    {
      name: "describe-image",
      description: `Describe one image with the vision model (the plugin API describeImage); sends the image to the endpoint of the settings and writes nothing. `
        + `A reply the server cut off is not marked. ${wait}`,
      writes: false,
      scope: ["path", "file"],
      params: [
        { name: "language", value: "<en|de>", description: "Language of the description; without it the language of the app." },
        { name: "length", value: "<short|normal|long>", description: "How detailed." },
        { name: "categories", value: "<a,b,…>", description: "Categories to choose from; without it those of the settings." },
      ],
      run: (call) => describeImage(deps, call),
    },
    {
      name: "fm-migration-preview",
      description: "Preview which notes a change of one entry of the frontmatter mapping would rewrite. Reads every Markdown note; the change itself is made and reviewed in the settings of the plugin.",
      writes: false,
      params: [
        { name: "field", value: "<entry>", description: `Entry of the mapping: ${FIELDS.join(", ")}.`, required: true },
        { name: "key", value: "<name>", description: "New name (for kindTranscript and kindDescription the new value).", required: true },
      ],
      run: (call) => previewFmMigration(deps, call),
    },
  ];
}
