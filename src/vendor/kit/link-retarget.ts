// vendored from obsidian-kit@0.131.0, src/pure/link-retarget.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: obsidian-kit selbst (Welle 42, vault-crews). Träger: `obsidian/run-snapshot` (Zurückholen eines Zugs) und `apps/vault-crews/core/orchestrator` (Stand eines Laufs nach `note.move`).
//
// ## Wofür
//
// Verschiebt Obsidian eine Datei, zieht es die Verweise in anderen Notizen nach. Wer vorher und nachher vergleicht, muss diesen eigenen Nachzug von einer Änderung durch jemand anderen
// trennen: `isLinkRetarget` (ein Zug) und `isLinkRetargetByMoves` (alle Züge eines Laufs) sind nur wahr, wenn sich die beiden Texte ausschließlich in Verweiszielen unterscheiden, die die verschobene Datei (alter oder neuer Name) nennen.
//
// Erkannt werden Wikilinks und Einbettungen (`[[Ziel`) und Markdown-Links (`](Ziel`, `](<Ziel>`). Alles andere (Referenz-Links, Canvas-Knoten) gilt als Änderung: das ist die sichere Richtung.
//
// Pure: kein I/O.

/** Verweisziele; jede Zeichenklasse endet am nächsten Anfang eines Verweises, die Suche bleibt linear. */
const TARGET = /(\[\[)([^[\]\n|#^]*)|(\]\(<)([^<>\n#]*)|(\]\()((?:[^\s()<>#[\]]|\([^\s()<>#[\]]*\))*)/g;

function fileName(path: string): string {
  let plain = path;
  try { plain = decodeURIComponent(path); } catch { plain = path.split("%20").join(" "); }
  return plain.slice(plain.lastIndexOf("/") + 1).normalize("NFC").trim().toLowerCase().replace(/\.md$/, "");
}

/** Der Text mit einem Platzhalter an jeder Stelle, an der ein Verweis eine der `names` nennt. */
function mask(text: string, names: ReadonlySet<string>): string {
  return text.replace(TARGET, (whole: string, ...g: (string | undefined)[]) => {
    const open = g[0] ?? g[2] ?? g[4] ?? "";
    const target = g[1] ?? g[3] ?? g[5] ?? "";
    return target !== "" && names.has(fileName(target)) ? `${open}\u0000` : whole;
  });
}

/** Verweist `text` auf die Datei unter `path` (Vergleich über den Dateinamen; `%20`, Groß/klein und Unicode-Form egal)? */
export function linksToFile(text: string, path: string): boolean {
  return mask(text, new Set([fileName(path)])) !== text;
}

/** Unterscheidet sich `after` von `before` ausschließlich in Verweiszielen auf die von `from` nach `to` verschobene Datei? `false` auch, wenn `before` gar nicht auf `from` verweist. */
export function isLinkRetarget(before: string, after: string, from: string, to: string): boolean {
  return linksToFile(before, from) && mask(before, new Set([fileName(from), fileName(to)])) === mask(after, new Set([fileName(from), fileName(to)]));
}

/** Wie `isLinkRetarget`, aber über mehrere Züge zugleich (ein Lauf verschiebt oft mehrere Dateien, auf die ein Text verweist). `false` auch, wenn `before` auf keine davon verweist. */
export function isLinkRetargetByMoves(before: string, after: string, moves: readonly (readonly [from: string, to: string])[]): boolean {
  const names = new Set(moves.flatMap(([from, to]) => [fileName(from), fileName(to)]));
  const masked = mask(before, names);
  return masked !== before && masked === mask(after, names);
}
