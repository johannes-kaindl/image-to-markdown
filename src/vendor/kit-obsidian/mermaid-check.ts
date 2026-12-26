// vendored from obsidian-kit@0.171.2, src/obsidian/mermaid-check.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Adapter von `pure/mermaid-verdict` über Obsidians `loadMermaid()`.
 *
 *  `null` heißt: hier lässt sich nicht prüfen (Mermaid lädt nicht oder kennt `parse` nicht). Das ist kein Fehler des Modells, der Aufrufer zeigt das Ergebnis dann ungeprüft und wiederholt nichts.
 *
 *  Gemessen an Obsidian 1.16.2 (macOS, Zweitinstanz, Pilot `mermaid-parse`, 2026-12-23): `parse` hängt am Rückgabewert, gibt bei Erfolg `{ diagramType }`, wirft bei Syntaxfehler „Parse error on line 3: …“
 *  (Zeile der übergebenen Quelle), bei unbekanntem Typ „No diagram type detected …“, und lässt nichts im DOM. Ungemessen: iOS, Windows, Linux. */
import { loadMermaid } from "obsidian";
import type { Verdict } from "../kit/answer-retry";
import { mermaidVerdict, type MermaidParse } from "../kit/mermaid-verdict";

/** `load` ersetzt `loadMermaid()` (Tests). */
export async function createMermaidCheck(load: () => Promise<unknown> = loadMermaid): Promise<((answer: string) => Promise<Verdict<string>>) | null> {
  let mermaid: { parse?: unknown } | null | undefined;
  try { mermaid = (await load()) as { parse?: unknown } | null | undefined; } catch { return null; }
  if (typeof mermaid?.parse !== "function") return null;
  const parser = mermaid as { parse: MermaidParse };
  return (answer) => mermaidVerdict(answer, (source) => parser.parse(source));
}
