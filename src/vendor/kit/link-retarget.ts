// vendored from obsidian-kit@0.159.2, src/pure/link-retarget.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: obsidian-kit selbst (Welle 42, vault-crews). Träger: `obsidian/run-snapshot` (Zurückholen eines Zugs) und `apps/vault-crews/core/orchestrator` (Stand eines Laufs nach `note.move`).
//
// ## Wofür
//
// Verschiebt Obsidian eine Datei, zieht es die Verweise in anderen Notizen nach. Wer vorher und nachher vergleicht, muss diesen eigenen Nachzug von einer Änderung durch jemand anderen
// trennen: `isLinkRetarget` (ein Zug) und `isLinkRetargetByMoves` (alle Züge eines Laufs) sind nur wahr, wenn sich die beiden Texte ausschließlich in Verweiszielen unterscheiden, die die verschobene Datei (alter oder neuer Name) nennen.
//
// Ein Ziel „nennt“ die Datei, wenn es ihr Name ist oder, mit Ordnern geschrieben, das Ende ihres Pfads (`../` und `./` davor zählen nicht): `[[Archiv/Alt]]` meint nicht `Inbox/Alt.md`. Zwei Ziele, die
// gegenläufig wechseln (der eine von A nach B, der andere von B nach A), sind kein Nachzug (Welle 45).
//
// Grenzen: ein Ziel ohne Ordner (`[[Alt]]`) sagt nicht, welche von zwei gleichnamigen Dateien es meint; ein Verweis in einem Code-Zaun wird wie einer im Text gelesen (ändert jemand dort den alten
// Namen in den neuen, zählt das als Nachzug); tauscht ein Lauf zwei Dateien gegeneinander, gilt der echte Nachzug als fremde Änderung (die sichere Richtung).
//
// Erkannt werden Wikilinks und Einbettungen (`[[Ziel`) und Markdown-Links (`](Ziel`, `](<Ziel>`). Alles andere (Referenz-Links, Canvas-Knoten) gilt als Änderung: das ist die sichere Richtung.
//
// Pure: kein I/O.

/** Verweisziele; jede Zeichenklasse endet am nächsten Anfang eines Verweises, die Suche bleibt linear. */
const TARGET = /(\[\[)([^[\]\n|#^]*)|(\]\(<)([^<>\n#]*)|(\]\()((?:[^\s()<>#[\]]|\([^\s()<>#[\]]*\))*)/g;

/** Ein Pfad oder Verweisziel in Vergleichsform: dekodiert, NFC, klein, ohne `.md`, ohne führende `/`, `./`, `../`. */
function plain(path: string): string {
  let decoded = path;
  try { decoded = decodeURIComponent(path); } catch { decoded = path.split("%20").join(" "); }
  return decoded.normalize("NFC").trim().toLowerCase().replace(/\.md$/, "").replace(/^(?:\.{0,2}\/)+/, "");
}

/** Alle Schreibweisen, unter denen ein Verweis eine der Dateien nennen kann: der Pfad und jedes seiner Enden ab einem `/`. */
function spellings(paths: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const path of paths) {
    const parts = plain(path).split("/");
    for (let i = 0; i < parts.length; i++) out.add(parts.slice(i).join("/"));
  }
  return out;
}

/** Der Text mit einem Platzhalter an jeder Stelle, an der ein Verweis eine der `names` nennt, und die ersetzten Ziele in ihrer Reihenfolge. */
function mask(text: string, names: ReadonlySet<string>): { text: string; targets: string[] } {
  const targets: string[] = [];
  const masked = text.replace(TARGET, (whole: string, ...g: (string | undefined)[]) => {
    const open = g[0] ?? g[2] ?? g[4] ?? "";
    const target = g[1] ?? g[3] ?? g[5] ?? "";
    if (target === "") return whole;
    const t = plain(target);
    if (!names.has(t)) return whole;
    targets.push(t);
    return `${open}\u0000`;
  });
  return { text: masked, targets };
}

/** `text`, wie ihn der Link-Nachzug der Züge hinterlässt, soweit es um den Dateinamen geht: in jedem Verweis auf eine verschobene Datei steht ihr neuer Name; Ordner, Anker und Anzeigetext bleiben.
 *  Für eine Prüfung vor dem Umbenennen und für Links zwischen Texten, die gerade erst entstehen (Import des pseudonymizer); am Bestand im Vault zieht Obsidian die Links selbst nach. */
export function withMovedNames(text: string, moves: readonly (readonly [from: string, to: string])[]): string {
  const names = new Map<string, string>();
  for (const [from, to] of moves) {
    const name = to.slice(to.lastIndexOf("/") + 1).replace(/\.md$/i, "");
    for (const s of spellings([from])) names.set(s, name);
  }
  return text.replace(TARGET, (whole: string, ...g: (string | undefined)[]) => {
    const open = g[0] ?? g[2] ?? g[4] ?? "";
    const target = g[1] ?? g[3] ?? g[5] ?? "";
    const name = target === "" ? undefined : names.get(plain(target));
    if (name === undefined) return whole;
    const dir = target.slice(0, target.lastIndexOf("/") + 1);
    if (g[0] !== undefined) return `${open}${dir}${name}`;
    // Ein Markdown-Link behält seine Endung; ohne spitze Klammern steht ein Leerzeichen als `%20`.
    const full = /\.md$/i.test(target) ? `${name}.md` : name;
    return `${open}${dir}${g[2] !== undefined ? full : full.replace(/ /g, "%20")}`;
  });
}

/** Unterscheiden sich die beiden nur in maskierten Zielen, und wechselt keines gegenläufig zu einem anderen? */
function onlyRetargeted(before: { text: string; targets: string[] }, after: { text: string; targets: string[] }): boolean {
  if (before.text !== after.text || before.targets.length !== after.targets.length) return false;
  const changes = new Set<string>();
  for (const [i, from] of before.targets.entries()) {
    const to = after.targets[i] ?? "";
    if (from === to) continue;
    if (changes.has(JSON.stringify([to, from]))) return false;
    changes.add(JSON.stringify([from, to]));
  }
  return true;
}

/** Verweist `text` auf die Datei unter `path` (Name oder Ende des Pfads; `%20`, Groß/klein und Unicode-Form egal)? */
export function linksToFile(text: string, path: string): boolean {
  return mask(text, spellings([path])).targets.length > 0;
}

/** Unterscheidet sich `after` von `before` ausschließlich in Verweiszielen auf die von `from` nach `to` verschobene Datei? `false` auch, wenn `before` gar nicht auf `from` verweist. */
export function isLinkRetarget(before: string, after: string, from: string, to: string): boolean {
  const names = spellings([from, to]);
  return linksToFile(before, from) && onlyRetargeted(mask(before, names), mask(after, names));
}

/** Wie `isLinkRetarget`, aber über mehrere Züge zugleich (ein Lauf verschiebt oft mehrere Dateien, auf die ein Text verweist). `false` auch, wenn `before` auf keine davon verweist. */
export function isLinkRetargetByMoves(before: string, after: string, moves: readonly (readonly [from: string, to: string])[]): boolean {
  const names = spellings(moves.flatMap(([from, to]) => [from, to]));
  const masked = mask(before, names);
  return masked.targets.length > 0 && onlyRetargeted(masked, mask(after, names));
}
