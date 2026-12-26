// vendored from obsidian-kit@0.171.2, src/apps/image-to-markdown/core/img-to-md.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { locateFrontmatter, quoteScalar, serializeFrontmatter, splitFrontmatter } from "../../../kit/frontmatter";
import { baseName, splitFileName } from "../../../kit/rel-path";
import { vaultDirname } from "../../../kit/vault-path";
import { parseLinkTarget } from "../../../kit/link-target";
import { t } from "../../../kit/i18n";
import { isTruncated } from "../../../kit/sampling-profiles";
import type { ImgItem } from "./img-to-md-state";
import { diffLines } from "../../../kit/diff";
import { DEFAULT_FM_MAP, type FrontmatterMap } from "./frontmatter-map";
import { errorMessage } from "../../../kit/error-message";
import { escapeRegExp } from "../../../kit/regexp-escape";
import { foreignMarkdown } from "../../../kit/foreign-markdown";
import { quietMarks, quietValue } from "../../../kit/quiet-marks";

export const IMAGE_EXTS = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "heif", "svg"];
/** Was an das Modell gehen kann; SVG nur gerastert (App `imageDataUrl`, Kit `rasterizeSvg`). */
export const SUPPORTED_EXTS = ["png", "jpg", "jpeg", "webp", "gif", "svg"];
export const PDF_EXT = "pdf";

export interface ImageEmbed { raw: string; link: string; ext: string; kind: "image" | "pdf"; page?: number; embed: boolean }

export function extOf(link: string): string {
  return splitFileName(((link.split("#")[0] ?? "").split("|")[0] ?? "").trim()).ext;
}

/** Klassifiziert eine Datei-Extension als Medientyp (Bild/PDF) oder null, wenn nicht transkribierbar. */
export function classifySource(ext: string): "image" | "pdf" | null {
  const e = ext.toLowerCase();
  if (IMAGE_EXTS.includes(e)) return "image";
  if (e === PDF_EXT) return "pdf";
  return null;
}

/** #page=N aus dem Unterpfad eines Linkziels lesen. */
function pageOf(subpath: string): number | undefined {
  const m = /#page=(\d+)/i.exec(subpath);
  return m ? Number(m[1]) : undefined;
}

/** Entfernt einen führenden YAML-Frontmatter-Block (---\n…\n---). Ohne Frontmatter unverändert.
 *  Schützt den Link-Scan davor, source_pdf/source_note-Wikilinks als Quelle zu erkennen. */
export function stripFrontmatter(content: string): string {
  return splitFrontmatter(content).body;
}

/** Das Markdown-Ziel für `parseLinkTarget`: ein Ziel mit unkodierten Leerzeichen und ohne Titel gilt als Ganzes (`<…>`),
 *  sonst schnitte CommonMark es am ersten Leerzeichen ab. */
function wholeDestination(target: string): string {
  return !target.startsWith("<") && /\s/.test(target) && !/\s["'(]/.test(target) ? `<${target}>` : target;
}

/** Findet Bild-/PDF-Embeds UND reine Links: ![[x]] / [[x]] (Wikilink) und ![alt](p) / [t](p)
 *  (Markdown, externe URLs aus). `embed` = true bei führendem `!`. Frontmatter wird ignoriert.
 *  Das Linkziel zerlegt `parseLinkTarget` (Kit); ein Markdown-Ziel kommt dekodiert (`a%20b.png` → `a b.png`),
 *  `raw` bleibt wie geschrieben (daran hängt das Ersetzen in der Quelle). */
export function findImageEmbeds(content: string): ImageEmbed[] {
  const body = stripFrontmatter(content);
  const out: ImageEmbed[] = [];
  const add = (raw: string, link: string, subpath: string, embed: boolean): void => {
    const ext = extOf(link);
    if (IMAGE_EXTS.includes(ext)) out.push({ raw, link, ext, kind: "image", embed });
    else if (ext === PDF_EXT) out.push({ raw, link, ext, kind: "pdf", page: pageOf(subpath), embed });
  };
  let m: RegExpExecArray | null;
  const wiki = /(!?)\[\[([^\]]+?)\]\]/g;
  while ((m = wiki.exec(body)) !== null) {
    const target = parseLinkTarget(m[0]);
    if (target) add(m[0], target.path, target.subpath, m[1] === "!");
  }
  const md = /(!?)\[[^\]]*\]\(([^)]+?)\)/g;
  while ((m = md.exec(body)) !== null) {
    const target = parseLinkTarget(`[](${wholeDestination((m[2] ?? "").trim())})`);
    if (target?.kind === "vault") add(m[0], target.candidates[0] ?? "", target.subpath, m[1] === "!");
  }
  return out;
}

/** Baut die Transkript-Notiz: Frontmatter-Ref (aus `map`) + Foto-Embed oben + Transkript. Additive
 *  `kind`-Zeile (map.kindKey/map.kindTranscript) nach source_note (bzw. source_image ohne sourceName).
 *  `map` defaultet auf DEFAULT_FM_MAP — bestehende Direktaufrufer (z. B. pdf_to_md.ts via rewriteTranscript)
 *  bleiben ohne Änderung kompatibel. */
export function buildTranscriptNote(
  o: { imageLink: string; sourceName?: string; date: string; model: string; transcript: string; truncated?: boolean },
  map: FrontmatterMap = DEFAULT_FM_MAP,
): string {
  const lines = ["---", `${map.sourceImage}: ${quoteScalar(quietValue(`[[${o.imageLink}]]`))}`];
  if (o.sourceName !== undefined) lines.push(`${map.sourceNote}: ${quoteScalar(quietValue(`[[${o.sourceName}]]`))}`);
  lines.push(`${map.kindKey}: ${quoteScalar(map.kindTranscript)}`);
  // NUR bei true. `truncated: false` waere eine Zusage, die keine Alt-Notiz einloest: der
  // Key existiert erst seit 0.23.0, davor geschriebene Notizen wissen nichts ueber ihre
  // Vollstaendigkeit. Abwesenheit heisst deshalb „vollstaendig ODER unbekannt".
  if (o.truncated === true) lines.push(`${map.truncated}: true`);
  lines.push(`${map.created}: ${o.date}`, `${map.authorTranscribed}: ${quoteScalar(quietValue(o.model))}`, "---", `![[${o.imageLink}]]`, "", o.transcript, "");
  return lines.join("\n");
}

/** Baut die Beschreibungs-Notiz: Frontmatter-Ref (aus `map`) + Prosa. Embed-frei (KEIN führendes
 *  `![[…]]` — anders als buildTranscriptNote, die Beschreibung ersetzt kein Bild, sondern beschreibt
 *  es als Alt-Text-Quelle). `category` nur bei nicht-null, `tags` nur bei nicht-leerer Liste
 *  (YAML-Flow-Liste `[a, b]`). `map` defaultet auf DEFAULT_FM_MAP. */
export function buildDescriptionNote(
  o: { imageLink: string; sourceName?: string; date: string; model: string; category: string | null; tags: string[]; prose: string },
  map: FrontmatterMap = DEFAULT_FM_MAP,
): string {
  // Quell-Key aus der Extension ableiten: der Beschreiben-Modus kann auch PDFs beschreiben →
  // source_pdf statt source_image (konsistent mit dem Transkript-Pfad via buildPdfNote).
  const sourceKey = classifySource(extOf(o.imageLink)) === "pdf" ? map.sourcePdf : map.sourceImage;
  const lines = ["---", `${sourceKey}: ${quoteScalar(quietValue(`[[${o.imageLink}]]`))}`];
  if (o.sourceName !== undefined) lines.push(`${map.sourceNote}: ${quoteScalar(quietValue(`[[${o.sourceName}]]`))}`);
  lines.push(`${map.kindKey}: ${quoteScalar(map.kindDescription)}`);
  // Kategorie und Tags kommen vom Modell: gequotet nach der Regel des Kits, sonst bricht `a]` oder `x: y` das ganze Frontmatter
  // (die Notiz gälte dann nicht mehr als vorhandene Beschreibung → Dubletten).
  if (o.category !== null) lines.push(`${map.category}: ${quoteScalar(quietValue(o.category))}`);
  if (o.tags.length > 0) lines.push(serializeFrontmatter({ [map.tags]: o.tags.map((tag) => quietValue(tag)) }, [map.tags]).split("\n")[1] ?? "");
  // Bild-Embed oben im Body (wie die Transkript-Notiz) → die Beschreibungs-Notiz zeigt das Bild
  // („Karteikarte"). Die Prosa bleibt im Body, weil vault-rag nur den Body indexiert (der Chunker
  // strippt das Frontmatter) — eine Beschreibung nur im Frontmatter wäre nicht auffindbar.
  lines.push(`${map.authorDescribed}: ${quoteScalar(quietValue(o.model))}`, `${map.created}: ${o.date}`, "---", `![[${o.imageLink}]]`, "", o.prose, "");
  return lines.join("\n");
}

/** Override: erhält das komplette Frontmatter der alten Notiz UNVERÄNDERT (ergänzt kein `kind` —
 *  minimaler Eingriff), ersetzt nur den gemappten Autor-Key (+ pages bei PDF) und den Body.
 *  Quelle/Quellnotiz/created bleiben damit unverändert. `map` defaultet auf DEFAULT_FM_MAP. */
export function rewriteTranscript(
  old: string,
  o: { model: string; sourceLink: string; body: string; pages?: string; truncated?: boolean },
  map: FrontmatterMap = DEFAULT_FM_MAP,
): string {
  const kEsc = escapeRegExp;   // Key defensiv escapen (Regex-Metazeichen), code-kit regexp-escape
  const fm = locateFrontmatter(old);
  // Fallback nur theoretisch — Override wirkt ausschließlich auf unsere Transkript-Notizen, die immer Frontmatter haben.
  // Als Funktion eingesetzt: ein `$&` im Modellnamen wäre sonst ein Ersetzungsmuster.
  const author = `${map.authorTranscribed}: ${quoteScalar(quietMarks(quietValue(o.model)))}`;
  let frontmatter = fm !== null ? fm.raw : author;
  frontmatter = frontmatter.replace(new RegExp(`^${kEsc(map.authorTranscribed)}:.*$`, "m"), () => author);
  if (o.pages !== undefined) {
    const pagesRe = new RegExp(`^${kEsc(map.pages)}:.*$`, "m");
    frontmatter = pagesRe.test(frontmatter)
      ? frontmatter.replace(pagesRe, `${map.pages}: "${o.pages}"`)
      : `${frontmatter}\n${map.pages}: "${o.pages}"`;
  }
  // Drei Zustaende, nicht zwei: `true` setzt den Key, `false` ENTFERNT ihn, `undefined`
  // laesst das Frontmatter in Ruhe. Das mittlere ist der eigentliche Grund — eine erneut
  // transkribierte, jetzt vollstaendige Notiz darf nicht weiter behaupten, sie sei
  // abgeschnitten; ein stehengebliebenes `true` ist schlimmer als ein fehlender Key, weil es
  // eine Aussage ist und keine Luecke. Das dritte schuetzt Direktaufrufer, die nichts ueber
  // Truncation wissen (pdf_to_md), davor, eine korrekte Aussage zu loeschen.
  if (o.truncated !== undefined) {
    const truncRe = new RegExp(`^${kEsc(map.truncated)}:.*$\\r?\\n?`, "m");
    frontmatter = frontmatter.replace(truncRe, "");
    if (o.truncated) frontmatter = `${frontmatter}\n${map.truncated}: true`;
    frontmatter = frontmatter.replace(/\n{2,}/g, "\n").replace(/\n$/, "");
  }
  return `---\n${frontmatter}\n---\n![[${o.sourceLink}]]\n\n${o.body}\n`;
}

/** Extrahiert den reinen Transkript-Text: entfernt das ---…----Frontmatter und die führende
 *  ![[…]]-Embed-Zeile (samt Leerzeile). Für den Diff — Frontmatter (transcribed_by/pages) und die
 *  unveränderte Embed-Zeile sind Rauschen. */
export function extractTranscriptBody(note: string): string {
  let s = splitFrontmatter(note).body;
  // `^\s*` toleriert Leerzeilen zwischen Frontmatter und Embed — der Obsidian-Linter fügt dort
  // eine ein, sonst bliebe das Embed im Body hängen und der Diff wäre um die Embed-Zeile verschoben.
  s = s.replace(/^\s*!\[\[[^\]]*\]\]\r?\n?/, "");
  return s.trim();
}

/** Ersetzt alle Vorkommen des Bild-Embeds (literal) durch einen Embed der neuen Notiz. */
export function replaceEmbed(content: string, raw: string, newBasename: string): string {
  return content.split(raw).join(`![[${newBasename}]]`);
}

/** Gewünschter Notiz-Pfad; frei machen (` 2`, ` 3` …) und die Dateinamen-Richtlinie anwenden tut der Port `createNote` (Kit-Baustein „Notiz anlegen“). */
function notePathIn(dir: string, base: string): string {
  return dir ? `${dir}/${base}.md` : `${base}.md`;
}

/** Dateiname ohne Endung (code-kit `splitFileName`). */
export function basenameNoExt(path: string): string { return splitFileName(path).stem; }

/** Letztes Pfadsegment inkl. Extension (für Wikilink/Anzeige der Selbst-Quelle). */
export { baseName as basename } from "../../../kit/rel-path";

/** Baut das eine ImgItem für eine direkt geöffnete Medien-Datei (Selbst-Quelle).
 *  null, wenn sourcePath kein Bild/PDF ist. pageCount/existingTranscriptPath kommen
 *  von der Obsidian-Schicht (I/O); diese Funktion bleibt rein. */
export function buildSelfSourceItem(
  sourcePath: string,
  opts: { pageCount?: number; existingTranscriptPath?: string; pdfMaxPages: number },
): ImgItem | null {
  const ext = extOf(sourcePath);
  const cls = classifySource(ext);
  if (!cls) return null;
  const common = { raw: "", link: baseName(sourcePath), ext, existingTranscriptPath: opts.existingTranscriptPath, embed: false, selfSource: true };
  if (cls === "pdf") {
    const pageCount = opts.pageCount ?? 0;
    const cappedTo = Math.min(pageCount, opts.pdfMaxPages);
    return { ...common, kind: "pdf", supported: pageCount > 0, pageCount, range: { from: 1, to: cappedTo > 0 ? cappedTo : 1 } };
  }
  return { ...common, kind: "image", supported: SUPPORTED_EXTS.includes(ext) };
}

function transcriptSuffix(kind: "image" | "pdf"): string {
  return t(kind === "pdf" ? "note.suffix.pdf" : "note.suffix.image");
}

/** Gewünschter Pfad für die Transkript-Notiz: unter `destDir` (falls gesetzt) bzw. neben der Quellnotiz,
 *  Basename des Bildes + lokalisierter Suffix. Den endgültigen (freien) Pfad liefert `io.createNote`. */
export function transcriptNotePath(sourcePath: string, imagePath: string, kind: "image" | "pdf", destDir?: string): string {
  return notePathIn(destDir ?? vaultDirname(sourcePath), `${basenameNoExt(imagePath)} ${transcriptSuffix(kind)}`);
}

/** Gewünschter Pfad für die Beschreibungs-Notiz: unter `destDir` (falls gesetzt) bzw. neben der Quellnotiz,
 *  Basename des Bildes + lokalisierter Suffix. Den endgültigen (freien) Pfad liefert `io.createNote`. */
export function descriptionNotePath(sourcePath: string, imagePath: string, destDir?: string): string {
  return notePathIn(destDir ?? vaultDirname(sourcePath), `${basenameNoExt(imagePath)} ${t("note.suffix.description")}`);
}

/** Ziel-Ordner für Transkript-/Beschreibungs-Notizen: das Settings-Feld `exportFolder` hat
 *  Vorrang vor dem bisherigen Default (`selfSourceDir`, gesetzt bei selfSource auf Obsidians
 *  aktiven Zielordner, sonst `undefined` = neben der Quellnotiz). Reiner Helfer, damit main.ts
 *  an den drei Aufrufstellen (Transkript/PDF/Beschreibung) nicht je eine eigene Fallback-Kette
 *  pflegt. */
export function resolveDestDir(exportFolder: string | undefined, selfSourceDir: string | undefined): string | undefined {
  const cfg = exportFolder?.trim();
  return cfg ? cfg : selfSourceDir;
}

export interface ImgToMdIO {
  date: () => string;
  readNote(path: string): Promise<string>;
  /** Überschreibt eine bestehende Notiz, nur wenn sie noch `expected` enthält, mit gesichertem Stand davor; sonst wirft es und schreibt nichts. */
  replaceNote(path: string, content: string, expected: string): Promise<void>;
  /** Wendet `edit` auf den heutigen Text einer bestehenden Notiz an, mit gesichertem Stand davor (Einbettung in der Quelle ersetzen). */
  editNote(path: string, edit: (current: string) => string): Promise<void>;
  /** Legt eine neue Notiz an (Kit-Baustein „Notiz anlegen“: Richtlinie des filename-sanitizer, belegter Name wird ` 2`) und liefert den endgültigen Pfad. */
  createNote(path: string, content: string): Promise<string>;
  resolveImage(link: string, sourcePath: string): { path: string; ext: string } | null;
  readImageDataUrl(path: string, ext: string): Promise<string>;
  transcribe(dataUrl: string): Promise<{ content: string; model: string; finishReason?: string; invalid?: string }>;
  notify(msg: string): void;
  /** „Änderungen prüfen“ vor dem Überschreiben: der Text, der geschrieben werden soll (auch teilweise übernommen), `null` bei Abbruch, `revise` mit der Rückmeldung für die nächste Runde. */
  confirmOverwrite?(ctx: { path: string; before: string; after: string; revisable: boolean }): Promise<OverwriteChoice>;
}

export type OverwriteChoice = string | { revise: string } | null;

/** Ergebnis eines Überschreibens. `path: null`: nichts geschrieben. `partial`: geschrieben, aber nicht der ganze Vorschlag. `revise`: statt zu schreiben nachschärfen. */
export interface WriteResult { path: string | null; body: string | null; partial?: true; revise?: string }

/** Überschreibt den Text einer bestehenden Transkript-Notiz durch `proposed`: weicht er von dem ab, was diese Sitzung selbst geschrieben hat (`knownBody`), wird vorher geprüft. `build` setzt aus dem
 *  gelesenen Stand und dem gewählten Text die neue Notiz. Scheitert das Schreiben (Notiz inzwischen geändert, kein Stand), meldet es das und liefert `path: null`. */
export async function overwriteTranscript(
  io: ImgToMdIO, path: string,
  o: { proposed: string; knownBody?: string; revisable?: boolean; build: (old: string, body: string) => string },
): Promise<WriteResult> {
  const nothing: WriteResult = { path: null, body: null };
  try {
    const old = await io.readNote(path);
    const before = extractTranscriptBody(old);
    let body = o.proposed;
    if (!(o.knownBody !== undefined && before === o.knownBody) && io.confirmOverwrite && diffLines(before, o.proposed).some(d => d.kind !== "ctx")) {
      const chosen = await io.confirmOverwrite({ path, before, after: o.proposed, revisable: o.revisable === true });
      if (chosen === null) { io.notify(t("notice.overwriteSkipped")); return nothing; }
      if (typeof chosen !== "string") return { ...nothing, revise: chosen.revise };
      // Aus alten und neuen Zeilen gemischt kann ein Codeblock anders beginnen als im Vorschlag. Was schon in der Notiz stand, bleibt, wie es war.
      body = chosen === o.proposed ? chosen : foreignMarkdown(chosen, { before });
    }
    await io.replaceNote(path, o.build(old, body), old);
    return { path, body, ...(body === o.proposed ? {} : { partial: true as const }) };
  } catch (err) {
    io.notify(t("core.writeFailed", path, errorMessage(err)));
    return nothing;
  }
}

/** Ändert die Quellnotiz; scheitert das, sind die neuen Notizen trotzdem angelegt, und genau das wird gesagt. */
export async function updateSource(io: ImgToMdIO, sourcePath: string, edit: (current: string) => string): Promise<void> {
  try { await io.editNote(sourcePath, edit); } catch (err) { io.notify(t("core.sourceNotUpdated", sourcePath, errorMessage(err))); }
}

/** Legt eine Notiz an; scheitert das, wird es gemeldet und der Stapel läuft weiter (`null`): die schon angelegten Notizen
 *  müssen ihre Einbettung in der Quelle trotzdem bekommen. */
/** `quietMarks` über die ganze Notiz. Die Werte im Kopf sind schon einzeln durch `quietValue` gegangen: Kategorie, Tags und Modellname kommen von außen, der Name des Bilds von irgendwo. */
async function createOrReport(io: ImgToMdIO, path: string, content: string): Promise<string | null> {
  try { return await io.createNote(path, quietMarks(content)); } catch (err) { io.notify(t("core.writeFailed", path, errorMessage(err))); return null; }
}

/** Schreibt mehrere Transkripte gebündelt: im Nicht-selfSource-Pfad pro Eintrag Notiz anlegen, danach die Embeds
 *  in EINEM Schritt auf dem heutigen Stand der Quelle ersetzen. Leere Transkripte werden übersprungen.
 *  Override: ist `overwritePath` gesetzt, wird stattdessen die bestehende Notiz über `overwriteTranscript`
 *  (Prüfen, Stand sichern) neu gefasst (kein replaceEmbed, Quelle bleibt unangetastet).
 *  selfSource: Quelle ist eine Binärdatei — kein Zugriff auf sourcePath, keine source_note, Ablage unter opts.destDir. */
export async function writeTranscripts(
  io: ImgToMdIO, sourcePath: string,
  entries: { raw: string; link: string; content: string; model: string; overwritePath?: string; embed?: boolean; knownBody?: string; truncated?: boolean; revisable?: boolean }[],
  opts?: { selfSource?: boolean; destDir?: string; map?: FrontmatterMap },
): Promise<{ results: WriteResult[] }> {
  const self = opts?.selfSource === true;
  const destDir = opts?.destDir;
  const map = opts?.map ?? DEFAULT_FM_MAP;
  const embeds: { raw: string; name: string }[] = [];
  const sourceName = self ? undefined : basenameNoExt(sourcePath);
  const results: WriteResult[] = [];
  for (const e of entries) {
    // Was im Bild steht, bleibt Text, und nichts darin lädt von selbst (`pure/foreign-markdown`).
    const transcript = foreignMarkdown(e.content.trim());
    if (!transcript) { results.push({ path: null, body: null }); continue; }
    if (e.overwritePath) {
      results.push(await overwriteTranscript(io, e.overwritePath, {
        proposed: transcript, knownBody: e.knownBody, revisable: e.revisable,
        // `=== true` statt Durchreichen: `card.truncated` ist im State `true` ODER `undefined`,
        // nie `false`. Ohne die Normalisierung bliebe beim Override ein alter `truncated`-Key
        // stehen, obwohl die neue Fassung vollstaendig ist.
        build: (old, body) => rewriteTranscript(old, { model: e.model, sourceLink: e.link, body, truncated: e.truncated === true }, map),
      }));
      continue;
    }
    const imagePath = self ? sourcePath : (io.resolveImage(e.link, sourcePath)?.path ?? e.link);
    const newPath = await createOrReport(io, transcriptNotePath(sourcePath, imagePath, "image", destDir), buildTranscriptNote({ imageLink: e.link, sourceName, date: io.date(), model: e.model, transcript, truncated: e.truncated }, map));
    if (newPath === null) { results.push({ path: null, body: null }); continue; }
    if (!self && e.embed !== false) embeds.push({ raw: e.raw, name: basenameNoExt(newPath) });
    results.push({ path: newPath, body: transcript });
  }
  if (embeds.length) await updateSource(io, sourcePath, (current) => embeds.reduce((text, x) => replaceEmbed(text, x.raw, x.name), current));
  return { results };
}

/** Schreibt mehrere Beschreibungen: pro Eintrag eine embed-freie Notiz anlegen (buildDescriptionNote).
 *  Embed-frei per Definition — anders als writeTranscripts kein Zugriff auf die Quelle,
 *  KEIN replaceEmbed, KEIN Override/Diff (Beschreibungen ersetzen keinen Bild-Embed). Leere `prose`
 *  wird übersprungen. selfSource: Quelle ist eine Binärdatei — Ablage unter opts.destDir, keine
 *  source_note. */
export async function writeDescriptions(
  io: ImgToMdIO, sourcePath: string,
  entries: { link: string; category: string | null; tags: string[]; prose: string; model: string }[],
  opts?: { selfSource?: boolean; destDir?: string; map?: FrontmatterMap },
): Promise<{ results: { path: string | null }[] }> {
  const self = opts?.selfSource === true;
  const destDir = opts?.destDir;
  const map = opts?.map ?? DEFAULT_FM_MAP;
  const sourceName = self ? undefined : basenameNoExt(sourcePath);
  const results: { path: string | null }[] = [];
  for (const e of entries) {
    const prose = foreignMarkdown(e.prose.trim());
    if (!prose) { results.push({ path: null }); continue; }
    const imagePath = self ? sourcePath : (io.resolveImage(e.link, sourcePath)?.path ?? e.link);
    const newPath = await createOrReport(io, descriptionNotePath(sourcePath, imagePath, destDir), buildDescriptionNote({ imageLink: e.link, sourceName, date: io.date(), model: e.model, category: e.category, tags: e.tags, prose }, map));
    results.push({ path: newPath });
  }
  return { results };
}

/** Transkribiert die EMBEDS einer Notiz nach Markdown (Command/Kontextmenü-Pfad), legt je Bild eine
 *  Notiz an und ersetzt den Bild-Embed durch einen Embed der neuen Notiz. Nicht-destruktiv, idempotent.
 *  Reine Links (embed:false) werden hier bewusst übersprungen — sie sind ein Sidebar-Feature mit
 *  Backlink-Idempotenz (Etappe 1); ohne diesen Schutz würde der Command Re-Transkriptions-Dubletten erzeugen. */
export async function runImgToMd(io: ImgToMdIO, sourcePath: string, opts?: { onlyRaw?: string; map?: FrontmatterMap }): Promise<{ transcribed: number; skipped: number }> {
  const content = await io.readNote(sourcePath);
  let embeds = findImageEmbeds(content).filter(e => e.embed);
  if (opts?.onlyRaw) embeds = embeds.filter(e => e.raw === opts.onlyRaw);
  // Pro Bild-Datei nur einmal: dasselbe Bild mehrfach eingebettet → eine Notiz;
  // replaceEmbed ersetzt unten ohnehin ALLE Vorkommen des raw-Strings.
  const seen = new Set<string>();
  embeds = embeds.filter(e => { if (seen.has(e.link)) return false; seen.add(e.link); return true; });
  if (!embeds.length) { io.notify(t("core.noMatchingImages")); return { transcribed: 0, skipped: 0 }; }
  let skipped = 0;
  const entries: { raw: string; link: string; content: string; model: string; embed: boolean }[] = [];
  for (const [i, e] of embeds.entries()) {
    const resolved = io.resolveImage(e.link, sourcePath);
    if (!resolved) { io.notify(t("core.imageNotFound", e.link)); skipped++; continue; }
    if (e.kind === "pdf") { io.notify(t("core.pdfUseSidebar", e.link)); skipped++; continue; }
    if (!SUPPORTED_EXTS.includes(resolved.ext.toLowerCase())) { io.notify(t("core.unsupportedFormat", resolved.ext, e.link)); skipped++; continue; }
    io.notify(t("core.transcribing", i + 1, embeds.length));
    let res: { content: string; model: string; finishReason?: string; invalid?: string };
    try {
      const dataUrl = await io.readImageDataUrl(resolved.path, resolved.ext);
      res = await io.transcribe(dataUrl);
    } catch (err) { io.notify(t("core.transcribeFailed", e.link, errorMessage(err))); skipped++; continue; }
    const truncated = isTruncated(res.finishReason);
    if (!res.content.trim()) { io.notify(truncated ? t("core.truncatedEmpty") : t("core.emptyTranscriptLink", e.link)); skipped++; continue; }
    // Ein unlesbares Diagramm wird nie selbsttätig geschrieben (die Meldung hat der Aufruf schon gezeigt).
    if (res.invalid !== undefined) { skipped++; continue; }
    // Teiltext ist gueltig und wird geschrieben — aber ungesagt saehe die Notiz vollstaendig aus.
    if (truncated) io.notify(t("core.truncatedLink", e.link));
    entries.push({ raw: e.raw, link: e.link, content: res.content, model: res.model, embed: e.embed });
  }
  const { results } = await writeTranscripts(io, sourcePath, entries, { map: opts?.map });
  const written = results.filter(r => r.path !== null).length;
  skipped += results.length - written;
  const base = t(written === 1 ? "core.transcribed.one" : "core.transcribed.other", written);
  io.notify(`${base}${skipped ? t("core.skippedSuffix", skipped) : ""}.`);
  return { transcribed: written, skipped };
}
