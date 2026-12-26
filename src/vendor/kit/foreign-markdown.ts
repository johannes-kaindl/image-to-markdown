// vendored from obsidian-kit@0.171.2, src/pure/foreign-markdown.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { neutralizeRemoteResources } from "./safe-markdown";
import { quietMarkdown } from "./quiet-code";

export interface ForeignMarkdownOptions {
  /** Der Text, den der neue ersetzt, wenn der neue aus Zeilen von beiden gemischt ist. Was darin stand, gehört dem Nutzer: Seine Abfragen bleiben (`quietMarkdown`, `keep`), und hatte er
   *  selbst schon ein Bild aus dem Netz darin, bleibt der gemischte Text in diesem Punkt, wie er ist. */
  before?: string;
}

/** Ganzer Text von außen (aus einem Bild oder PDF gelesen), der als Markdown in eine Notiz geht: Er bleibt Text (`quietMarkdown`), und nichts darin lädt von selbst (`neutralizeRemoteResources`).
 *  Links, eigene Einbettungen, Bilder aus dem Vault und Diagramme ohne Netz bleiben. Für eine Zone zwischen Marken gibt es `serverZoneBlock`, mit derselben Reihenfolge. Ein zweites Mal angewendet
 *  ändert sich nichts. */
export function foreignMarkdown(text: string, opts: ForeignMarkdownOptions = {}): string {
  const { before } = opts;
  if (before === undefined) return quietMarkdown(neutralizeRemoteResources(text));
  const own = neutralizeRemoteResources(before) !== before;
  return quietMarkdown(own ? text : neutralizeRemoteResources(text), { keep: before });
}
