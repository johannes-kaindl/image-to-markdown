// vendored from code-kit@0.119.0, src/ts/pure/embed-prefix.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** The role of a text sent to an embedding model, and the prefix a model family wants for each role.
 *
 *  Several embedding families are trained with a short prefix in front of the text, a different one for the question and for the text it is matched against
 *  (`query: ` / `passage: `, `search_query: ` / `search_document: `, an instruction for the query side of Qwen3-Embedding). Without it the vectors still come
 *  out, only worse: vault-rag measured the search of 48 questions over the vault with `qwen3-embedding:8b` at Recall@10 27.1 % without and 43.8 % with the
 *  instruction in front of the query (2026-11-26, `_SDD/messrahmen/2026-11-26-messlauf`); the chat context, whose "query" is a whole passage, gained 2 points, which
 *  is noise. So the prefix is an option of the SEARCH side and not a default of the index side.
 *
 *  Origin (Welle 45, k1; task "Anfrage-Präfix als Option für Suchanfragen", kit part K20, struck in waves 39 and 40 for the budget).
 *
 *  What is here: {@link EmbedRole}, {@link EmbedPrefixes}, a table of the families and {@link embedPrefixesFor} (model name → prefixes, `null` for a family
 *  that wants none or one this table does not know), and {@link withEmbedPrefix} (what the embedder applies). `createEmbeddingClient` takes `prefixes`,
 *  `Embedder.embed` takes `role`, the retrieval facade asks for `"query"` when it embeds a search text and `"document"` when it embeds a note.
 *
 *  **Measured and documented are different things.** Only the `qwen3-embedding` entry was measured (the result above). The others are the prefixes of the
 *  model cards, taken as written (nomic-embed-text, the E5 family, mxbai-embed-large, EmbeddingGemma, the English BGE and Snowflake Arctic v1 models); a model
 *  of that name from another quantizer may have been converted with a different template. The decision to switch it on is the host's, and it is measured per host
 *  (the 48 questions). **A document prefix means re-indexing**: the vectors in an existing index were made without it, a query with the prefix and documents
 *  without would only partly match. The host that wants the document prefix builds a new index; one that only sets the query prefix keeps its index.
 *
 *  Not here: any model that takes its task as a request parameter instead of text (Jina v3 `task`), models that want no prefix (BGE-M3, GTE, MiniLM, OpenAI
 *  `text-embedding-3-*`): they are `null` on purpose. Matching is by name, on the lower-cased text of the model id as the server reports it
 *  (`qwen3-embedding:8b`, `nomic-ai/nomic-embed-text-v1.5-GGUF`, `text-embedding-nomic-embed-text-v1.5`), so a renamed model falls through to `null`, never to a guess. Pure. */

/** Which side of the match a text is on: the question (`query`) or the text it is looked up in (`document`, the index side). */
export type EmbedRole = "query" | "document";

/** The text put in front of a text of each role; an absent side is no prefix. */
export interface EmbedPrefixes {
  query?: string;
  document?: string;
}

/** One family of the table: a name for the report, a pattern for the lower-cased model id, the prefixes. */
export interface EmbedPrefixFamily {
  family: string;
  match: RegExp;
  prefixes: EmbedPrefixes;
  /** `measured`: a number of this repo's own measuring stands behind it; `model-card`: the prefix of the model's documentation. */
  basis: "measured" | "model-card";
}

const REPRESENT = "Represent this sentence for searching relevant passages: ";

/** The families, first match wins. Order matters only where two patterns could hit the same id. */
export const EMBED_PREFIX_FAMILIES: readonly EmbedPrefixFamily[] = [
  {
    family: "qwen3-embedding",
    match: /qwen3-embedding/,
    prefixes: { query: "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:" },
    basis: "measured",
  },
  { family: "nomic-embed-text", match: /nomic-embed-text/, prefixes: { query: "search_query: ", document: "search_document: " }, basis: "model-card" },
  // `-instruct` and `e5-mistral` take an instruction instead (a different format), so only the three plain sizes match.
  { family: "e5", match: /(?:^|[^a-z0-9])e5-(?:small|base|large)(?!-instruct)/, prefixes: { query: "query: ", document: "passage: " }, basis: "model-card" },
  { family: "mxbai-embed-large", match: /mxbai-embed-large/, prefixes: { query: REPRESENT }, basis: "model-card" },
  { family: "embeddinggemma", match: /embeddinggemma/, prefixes: { query: "task: search result | query: ", document: "title: none | text: " }, basis: "model-card" },
  { family: "bge-en", match: /bge-(?:small|base|large)-en/, prefixes: { query: REPRESENT }, basis: "model-card" },
  // Arctic v2 (`snowflake-arctic-embed2`, `-l-v2`, `-m-v2`) has a different prompt; only v1 is listed.
  { family: "snowflake-arctic-embed", match: /snowflake-arctic-embed(?!2|-l-v2|-m-v2)/, prefixes: { query: REPRESENT }, basis: "model-card" },
];

/** The prefixes of the family `model` belongs to, or `null` when it is a model that wants none or one this table does not know. The returned object is a
 *  copy: changing it does not change the table. */
export function embedPrefixesFor(model: string): EmbedPrefixes | null {
  const id = model.toLowerCase();
  const hit = EMBED_PREFIX_FAMILIES.find((f) => f.match.test(id));
  return hit === undefined ? null : { ...hit.prefixes };
}

/** `texts` with the prefix of `role` in front of each; the same array when there is nothing to put in front (no `prefixes`, or an empty prefix for the role),
 *  else a new one. An empty text gets the prefix too: the model embeds the prefix alone, which is what a caller that sent `""` asked for. */
export function withEmbedPrefix(texts: string[], role: EmbedRole | undefined, prefixes: EmbedPrefixes | undefined): string[] {
  const prefix = prefixes?.[role === "query" ? "query" : "document"];
  return prefix === undefined || prefix === "" ? texts : texts.map((t) => prefix + t);
}
