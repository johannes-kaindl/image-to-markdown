// vendored from obsidian-kit@0.171.0, src/obsidian/non-utf8-linkers.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: obsidian-kit selbst (Welle 44, Posten a2; Task „Verschieben schreibt verlinkende Nicht-UTF-8-Notizen neu und zerstört Umlaute“). Träger: `apps/vault-crews/obsidian/vault-port`
// (Vorprüfung von `note.move`) und `obsidian/run-snapshot` (Vorprüfung beim Zurückschieben eines Zugs).
//
// Zieht `fileManager.renameFile` Verweise nach, liest Obsidian jede verlinkende Notiz als UTF-8 und schreibt sie neu (gemessen an 1.15.1, Pilot `zug-bytes`): Eine Latin-1-Notiz mit einem
// Verweis auf die verschobene Datei verliert dabei ihre Umlaute (U+FFFD), und kein Schnappschuss hält ihre Bytes. Wer verschiebt, ruft vorher `nonUtf8Linkers` und verschiebt nicht, wenn die
// Liste nicht leer ist: Es ist die einzige Stelle, an der sich der Schaden vermeiden lässt, nachher sind die Bytes weg.
//
// Gesucht wird in `metadataCache.resolvedLinks` (Quelle → Ziel → Anzahl): Es zeigt nur aufgelöste Verweise und nur so aktuell wie der Cache. Eine Notiz, die gerade erst einen Verweis bekommen hat,
// kann fehlen; die Grenze ist die des Caches, den Obsidian auch zum Nachziehen nimmt. Die verschobene Datei selbst zählt nicht (ihr Vorabstand ist Sache des Schnappschusses).

import type { App } from "obsidian";
import { linkSourcesTo, type ResolvedLinks } from "../kit/link-sources";
import { strictText } from "../kit/strict-text";

/**
 * Die Pfade der Notizen, die auf `path` verweisen und deren Bytes kein gültiges UTF-8 sind (sortiert). Eine Quelle, die nicht lesbar ist, gilt als nicht prüfbar und steht ebenfalls in der Liste:
 * im Zweifel wird nicht verschoben. Eine Quelle, die es nicht mehr gibt (veralteter Cache), zählt nicht.
 */
export async function nonUtf8Linkers(app: App, path: string): Promise<string[]> {
  const resolved = (app.metadataCache as { resolvedLinks?: ResolvedLinks } | undefined)?.resolvedLinks;
  const adapter = app.vault.adapter;
  const bad: string[] = [];
  for (const source of linkSourcesTo(resolved, (target) => target === path, { skip: (s) => s === path }).keys()) {
    try {
      if (!(await adapter.exists(source))) continue;
      if (strictText(await adapter.readBinary(source)) === null) bad.push(source);
    } catch {
      bad.push(source);
    }
  }
  return bad.sort();
}
