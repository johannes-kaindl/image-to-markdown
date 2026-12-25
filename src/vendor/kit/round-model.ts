// vendored from obsidian-kit@0.171.0, src/pure/round-model.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Welches Modell eine Runde eines Auftrags-Fensters beantwortet hat (Welle 50, SK-21). Der Name steht als Feld `model` an der Runde selbst: die Träger kopieren Runden mit `{ ...round, … }`
 *  (Entscheidungen der Prüfliste), eine Liste neben den Runden oder eine `WeakMap` verlöre ihn dabei. Eine Runde, die ihr Feld `model` schon mitbringt (image-to-markdown, yijing-oracle), bleibt, wie sie ist. */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Der Modellname der Runde; `null`, wenn keiner bekannt ist (lokale Regelrunde, Runde aus der Zeit davor). */
export function roundModel(round: unknown): string | null {
  return isObject(round) && typeof round.model === "string" && round.model !== "" ? round.model : null;
}

/** Trägt den Namen ein, am Objekt selbst (der Träger kann es schon festhalten). Ohne Namen, bei einem vorhandenen Feld und an einem eingefrorenen Objekt geschieht nichts. */
export function stampRoundModel(round: unknown, model: string | null): void {
  if (model === null || model === "" || !isObject(round) || "model" in round || !Object.isExtensible(round)) return;
  round.model = model;
}

/** Fügt den Modellnamen an eine Beschriftung an („3 Änderungen · gemma“), außer sie nennt ihn schon. */
export function withModelName(text: string, model: string | null): string {
  if (model === null || text.includes(model)) return text;
  return text === "" ? model : `${text} · ${model}`;
}
