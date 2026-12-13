// vendored from obsidian-kit@0.151.0, src/pure/link-sources.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: fünf Fassungen derselben Schleife über `metadataCache.resolvedLinks` (Welle 47, Posten „Verweisende Notizen“): paperless-storage `obsidian/cli.ts` `linkingNotes`,
// filename-sanitizer `obsidian/engine.ts` `linkSources`, epub-exporter `obsidian/cli.ts` `linkingNotes`, `obsidian/non-utf8-linkers.ts`, image-to-markdown `core/backlinks.ts`.
// Unterschiede, je mit Grund: welche Ziele zählen (eine Datei, eine Menge, ein Ordner) gibt der Aufrufer als Prädikat; welche Quellen nicht zählen (die bewegte Datei, die
// bewegten Notizen) als `skip`; die Zahl je Quelle braucht nur filename-sanitizer. mailstone `obsidian/import-runs.ts` `stillLinked` bleibt draußen: dort ist eine Notiz
// OHNE Index-Eintrag ein Grund, nichts zu löschen, das ist ein anderer Vertrag.
//
// Der Index ist nur so aktuell wie Obsidians Cache: eine Notiz, die gerade erst einen Verweis bekommen hat, kann fehlen.

/** `metadataCache.resolvedLinks`: Quelle → Ziel → Anzahl. */
export type ResolvedLinks = Readonly<Record<string, Readonly<Record<string, number>> | undefined>>;

/** Die Quellen, die auf ein Ziel zeigen, das `matches` trifft, je mit der Summe ihrer Links auf getroffene Ziele. Ohne Index (`undefined`) leer;
 *  wer „keine Auskunft“ von „keine Verweise“ unterscheiden muss, prüft das vorher selbst. */
export function linkSourcesTo(
  resolved: ResolvedLinks | undefined,
  matches: (target: string) => boolean,
  options: { skip?: (source: string) => boolean } = {},
): Map<string, number> {
  const sources = new Map<string, number>();
  for (const [source, targets] of Object.entries(resolved ?? {})) {
    if (!targets || options.skip?.(source)) continue;
    for (const [target, count] of Object.entries(targets)) {
      if (matches(target)) sources.set(source, (sources.get(source) ?? 0) + count);
    }
  }
  return sources;
}
