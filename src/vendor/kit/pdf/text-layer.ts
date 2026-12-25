// vendored from obsidian-kit@0.171.0, src/pure/pdf/text-layer.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Der Text-Layer einer PDF-Seite (pdf.js-Items) als Lauftext. Herkunft (Welle 48, E19): image-to-markdown `core/pdf-to-md.ts`, unverändert. */

/** Rekonstruiert Lauftext aus pdf.js-Text-Items: Strings fügen, Zeilenumbruch bei hasEOL, Zeilen
 *  rechts-trimmen, ≥3 Newlines → Absatz, Gesamt-trim. Mehrspalten = best-effort (Item-Reihenfolge). Rein. */
export function reconstructPdfText(items: { str: string; hasEOL?: boolean }[]): string {
  let out = "";
  for (const it of items) { out += it.str ?? ""; if (it.hasEOL) out += "\n"; }
  return out.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}
