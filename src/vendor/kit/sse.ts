// vendored from code-kit@0.119.0, src/ts/pure/sse.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { isRecord } from "./is-record";

/** Ein `tool_calls`-Delta aus einem SSE-Chunk; `id`/`name` stehen nur im ersten Chunk eines Aufrufs. */
export interface ToolCallDelta { index: number; id?: string; name?: string; argsDelta?: string }

/** Token counts a server reports for one answer. Every field is optional: a field the server did not send stays absent, never `0`. `cachedTokens` is the
 *  part of the prompt the server served from its cache (OpenAI `usage.prompt_tokens_details.cached_tokens`, llama.cpp `timings.cache_n`). `reasoningTokens` is the
 *  part of `completionTokens` the model spent thinking (OpenAI `usage.completion_tokens_details.reasoning_tokens`; Welle 45); the completion count includes it. */
export interface SseUsage { promptTokens?: number; completionTokens?: number; totalTokens?: number; cachedTokens?: number; reasoningTokens?: number }

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/** The counts one parsed chunk carries (OpenAI form `usage`, llama.cpp `timings.cache_n`), or `undefined` when it carries none. `usage: null`
 *  (what OpenAI puts in every chunk but the last when `stream_options.include_usage` is on) is no usage. */
function readUsage(j: { usage?: unknown; timings?: unknown }): SseUsage | undefined {
  const out: SseUsage = {};
  if (isRecord(j.usage)) {
    const u = j.usage;
    const set = (k: keyof SseUsage, v: number | undefined): void => { if (v !== undefined) out[k] = v; };
    set("promptTokens", num(u.prompt_tokens));
    set("completionTokens", num(u.completion_tokens));
    set("totalTokens", num(u.total_tokens));
    if (isRecord(u.prompt_tokens_details)) set("cachedTokens", num(u.prompt_tokens_details.cached_tokens));
    if (isRecord(u.completion_tokens_details)) set("reasoningTokens", num(u.completion_tokens_details.reasoning_tokens));
  }
  if (out.cachedTokens === undefined && isRecord(j.timings)) {
    const n = num(j.timings.cache_n);
    if (n !== undefined) out.cachedTokens = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Akkumuliert OpenAI-SSE-Deltas (content + Reasoning) aus einem (Teil-)Buffer;
 *  unvollständige letzte Zeile → rest. `model` = erstes im Buffer gesehenes Chunk-`model`-Feld.
 *  `finishReason` = erstes non-empty `choices[0].finish_reason` (OpenAI sendet in Zwischen-Chunks
 *  `null`, im letzten Chunk den String) — erlaubt dem Aufrufer, eine Token-Limit-Truncation zu
 *  erkennen (`finishReason === "length"`). Reine Funktion — kein Zustand.
 *
 *  Reasoning speist sich aus drei Delta-Feld-Varianten — pro Delta zählt genau eine, in dieser
 *  Rangfolge: `reasoning_content` (DeepSeek-Stil) → `reasoning` (MLX mlx_lm.server) → `thinking`
 *  (manche Forks). Fehlt `delta`, wird `choices[0].message` gelesen (Server, die trotz
 *  `stream: true` volle Message-Objekte schicken).
 *
 *  `toolCalls` = die `delta.tool_calls`-Einträge aller kompletten Zeilen, je Eintrag ein Delta in
 *  Stream-Reihenfolge (`index`, `id`/`name` nur im Kopf-Chunk, `argsDelta` = das
 *  `function.arguments`-Fragment). Zusammensetzen über mehrere Aufrufe (Argumente nach `index`
 *  konkatenieren) bleibt Sache des Aufrufers — diese Funktion hat keinen Zustand. Fehlt `index`,
 *  gilt die Position im Array. Anders als content/Reasoning wird hier NUR `delta` gelesen, nie der
 *  `message`-Fallback: ein volles Message-Objekt ist keine Delta-Folge. Leeres Array, wenn keins da ist.
 *
 *  `usage` = die Token-Zählung des Servers (OpenAI-Form: `usage.prompt_tokens`/`completion_tokens`/`total_tokens`, gecachte Prompt-Token aus
 *  `usage.prompt_tokens_details.cached_tokens` oder llama.cpps `timings.cache_n`, Denk-Token aus `usage.completion_tokens_details.reasoning_tokens`). Der Schluss-Chunk trägt sie bei leerem `choices`; `usage: null` der
 *  Zwischen-Chunks zählt nicht. Je Feld gilt der letzte Wert im Buffer; ohne Zählung im Buffer bleibt `usage` `undefined` (nie `{}`, nie `0`).
 *  Der Server schickt sie nur, wenn der Aufrufer `stream_options: { include_usage: true }` sendet (llama.cpp und LM Studio je nach Version auch ohne).
 *
 *  Der Transport (`streamSSE`) bleibt bewusst plugin-lokal: er divergiert je nach Runtime
 *  (fetch ReadableStream vs. XMLHttpRequest, PROF-OBS-12) und ist nicht teilbar.
 *
 *  @example
 *  parseSSE('data: {"choices":[{"delta":{"content":"Hi"}}]}\n')
 *  // → { content: ["Hi"], reasoning: [], toolCalls: [], model: undefined, finishReason: undefined, rest: "", done: false } */
export function parseSSE(buffer: string): { content: string[]; reasoning: string[]; toolCalls: ToolCallDelta[]; model?: string; finishReason?: string; usage?: SseUsage; rest: string; done: boolean } {
  const content: string[] = [];
  const toolCalls: ToolCallDelta[] = [];
  const reasoning: string[] = [];
  let model: string | undefined;
  let finishReason: string | undefined;
  let usage: SseUsage | undefined;
  let done = false;
  const lines = buffer.split(/\r\n|\n|\r/);
  const rest = lines.pop() ?? "";
  for (const line of lines) {
    const t = line.trim();
    if (!t.startsWith("data:")) continue;
    const data = t.slice(5).trim();
    if (data === "[DONE]") { done = true; continue; }
    try {
      type Delta = { content?: string; tool_calls?: unknown; reasoning_content?: string; reasoning?: string; thinking?: string };
      const j = JSON.parse(data) as { model?: string; usage?: unknown; timings?: unknown; choices?: { delta?: Delta; message?: Delta; finish_reason?: string | null }[] };
      if (model === undefined && typeof j.model === "string") model = j.model;
      const u = readUsage(j);
      if (u) usage = { ...usage, ...u };
      const c0 = j.choices?.[0];
      if (finishReason === undefined && typeof c0?.finish_reason === "string" && c0.finish_reason) finishReason = c0.finish_reason;
      const d = c0?.delta ?? c0?.message;
      if (typeof d?.content === "string") content.push(d.content);
      const tcs: unknown = c0?.delta?.tool_calls;
      if (Array.isArray(tcs)) {
        tcs.forEach((tc: unknown, i: number) => {
          if (!isRecord(tc)) return;
          const fn = isRecord(tc.function) ? tc.function : {};
          toolCalls.push({
            index: typeof tc.index === "number" ? tc.index : i,
            ...(typeof tc.id === "string" ? { id: tc.id } : {}),
            ...(typeof fn.name === "string" ? { name: fn.name } : {}),
            ...(typeof fn.arguments === "string" ? { argsDelta: fn.arguments } : {}),
          });
        });
      }
      const reason = [d?.reasoning_content, d?.reasoning, d?.thinking].find((v) => typeof v === "string" && v);
      if (reason !== undefined) reasoning.push(reason);
    } catch { /* unvollständig — sollte bei kompletten Zeilen nicht passieren */ }
  }
  return { content, reasoning, toolCalls, model, finishReason, usage, rest, done };
}

/** The text variant of {@link parseSSE} for the legacy `/v1/completions` endpoint: the text of a chunk is `choices[0].text`, not `delta.content`. Same line
 *  rules (a trailing incomplete line is `rest`, `data: [DONE]` sets `done`, a line that is no JSON is skipped), same `finishReason` (the first non-empty one) and
 *  the same `usage` (per field the last value in the buffer, absent when the buffer carries none). No reasoning, no tool calls and no `message` fallback:
 *  the completions endpoint has none of them. Pure, no state.
 *  Origin (Welle 45, k1): ghostline `core/completion-sse.ts` in obsidian-kit (marked there as a code-kit candidate from the second consumer on); `usage` is new.
 *  @example
 *  parseCompletionSSE('data: {"choices":[{"text":"Hi"}]}\n')
 *  // → { text: ["Hi"], finishReason: undefined, usage: undefined, rest: "", done: false } */
export function parseCompletionSSE(buffer: string): { text: string[]; finishReason?: string; usage?: SseUsage; rest: string; done: boolean } {
  const text: string[] = [];
  let finishReason: string | undefined;
  let usage: SseUsage | undefined;
  let done = false;
  const lines = buffer.split(/\r\n|\n|\r/);
  const rest = lines.pop() ?? "";
  for (const line of lines) {
    const t = line.trim();
    if (!t.startsWith("data:")) continue;
    const data = t.slice(5).trim();
    if (data === "[DONE]") { done = true; continue; }
    try {
      const j = JSON.parse(data) as { usage?: unknown; timings?: unknown; choices?: { text?: unknown; finish_reason?: unknown }[] };
      const u = isRecord(j) ? readUsage(j) : undefined;
      if (u) usage = { ...usage, ...u };
      const c0 = j.choices?.[0];
      if (typeof c0?.text === "string") text.push(c0.text);
      if (finishReason === undefined && typeof c0?.finish_reason === "string" && c0.finish_reason) finishReason = c0.finish_reason;
    } catch { /* incomplete line: not expected for complete lines */ }
  }
  return { text, finishReason, usage, rest, done };
}
