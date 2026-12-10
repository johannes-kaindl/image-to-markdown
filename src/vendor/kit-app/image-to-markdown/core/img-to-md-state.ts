// vendored from obsidian-kit@0.143.0, src/apps/image-to-markdown/core/img-to-md-state.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Eine Quelle der aktiven Notiz (Bild oder PDF). */
export interface ImgItem {
  raw: string;
  link: string;
  ext: string;
  supported: boolean;
  kind: "image" | "pdf";
  pageCount?: number;
  range?: { from: number; to: number };
  existingTranscriptPath?: string;
  existingDescriptionPath?: string;
  embed?: boolean;   // false = reiner Link (Quelltext bleibt); fehlt/true = Embed (heutiges Verhalten)
  selfSource?: boolean;   // true = die aktive Datei selbst ist die Quelle (embed dann immer false)
}

export type CardStatus = "streaming" | "done" | "error" | "written";

/** Eine Karte (Bild oder PDF-Seite) in der Sicht der Schreib-Aufteilung `partitionDoneCards`; die Sitzung selbst steht in `./session`. */
export interface ImgCard {
  item: ImgItem;
  index: number;
  total: number;
  text: string;
  reasoning: string;
  model: string;
  status: CardStatus;
  page?: number;
  error?: string;
  /** Antwort endete mit finish_reason "length" — am Token-Limit abgeschnitten, also unvollständig.
   *  Kein Fehler: der Teiltext bleibt verwendbar, die Karte weist nur darauf hin. */
  truncated?: boolean;
  writtenPath?: string;
  mode?: "transcript" | "description";
  category?: string | null;
  tags?: string[];
}

/** Die Bild-Auswahl der Seitenleiste. Karten und Ergebnisse hält die Sitzung (`./session`). */
export class ImgToMdState {
  items: ImgItem[] = [];
  private selected = new Set<string>();   // nach link

  setItems(items: ImgItem[]): void {
    this.items = items;
    this.selected = new Set(items.filter(i => i.supported && !i.existingTranscriptPath).map(i => i.link));
  }

  isSelected(link: string): boolean { return this.selected.has(link); }

  toggle(link: string): void {
    const it = this.items.find(i => i.link === link);
    if (!it || !it.supported) return;
    if (this.selected.has(link)) this.selected.delete(link); else this.selected.add(link);
  }

  private supported(): ImgItem[] { return this.items.filter(i => i.supported); }

  allSelected(): boolean {
    const s = this.supported();
    return s.length > 0 && s.every(i => this.selected.has(i.link));
  }

  toggleAll(): void {
    if (this.allSelected()) this.selected.clear();
    else this.selected = new Set(this.supported().map(i => i.link));
  }

  selectedItems(): ImgItem[] { return this.supported().filter(i => this.selected.has(i.link)); }
}

export interface PdfGroup {
  raw: string; link: string; item: ImgItem; cardIndices: number[];
  pages: { page: number; content: string; model: string }[];
  failedPages: number[];   // Seiten mit error-Status (für sichtbare Platzhalter in der Notiz)
  pending: boolean;        // mind. eine Seite streamt noch → Schreiben aufschieben
  range: { from: number; to: number };   // tatsächlich GELAUFENER Bereich (aus den Karten), NICHT item.range
}

/** Gruppiert Karten: Bilder einzeln (done), PDF-Seiten nach embed-link (raw). `pages` enthält nur
 *  done-Seiten; `failedPages`/`pending` erfassen fehlgeschlagene bzw. noch laufende Seiten, damit die
 *  zusammengeführte Notiz ehrlich bleibt (kein stiller Gap). `range` = min/max der Karten-Seiten,
 *  also der beim Lauf tatsächlich gewählte Bereich — bewusst NICHT `item.range`, das vom Range-Eingabe-
 *  feld jederzeit live mutiert wird (sonst Datenverlust bei Range-Edit nach dem Lauf). Behält Indizes.
 *  Beschreiben-Karten (`mode === "description"`) fließen NICHT ein — sie gehören zum separaten
 *  writeDescriptions-Pfad (eigene Notiz-Form, kein Transkript-Merge). */
export function partitionDoneCards(cards: ImgCard[]): {
  images: { card: ImgCard; cardIndex: number }[];
  pdfs: PdfGroup[];
} {
  const images: { card: ImgCard; cardIndex: number }[] = [];
  const pdfMap = new Map<string, PdfGroup>();
  const ensurePdf = (card: ImgCard): PdfGroup => {
    let g = pdfMap.get(card.item.raw);
    if (!g) { const pg = card.page ?? 1; g = { raw: card.item.raw, link: card.item.link, item: card.item, cardIndices: [], pages: [], failedPages: [], pending: false, range: { from: pg, to: pg } }; pdfMap.set(card.item.raw, g); }
    return g;
  };
  // Refine-Seam (#7): written Schwesterseiten einer Gruppe separat sammeln (lokales Side-Map, NICHT
  // Teil von PdfGroup) — erst nach der Schleife und nur bei mind. einer done-Seite in g.pages einspielen.
  const writtenByRaw = new Map<string, { cardIndex: number; page: number; content: string; model: string }[]>();
  cards.forEach((card, cardIndex) => {
    // Beschreiben-Karten (Bild ODER PDF-Seite) fließen gar nicht erst in pdfMap/images ein — sonst
    // entstünde für eine done-PDF-Seite im Beschreiben-Modus eine leere PdfGroup (ensurePdf legt sie
    // sonst unconditional an), die zwar nie Seiten enthält, aber unnötig in `pdfs` auftaucht.
    if (card.mode === "description") return;
    if (card.item.kind === "pdf") {
      const g = ensurePdf(card);
      const pg = card.page ?? 1;
      if (pg < g.range.from) g.range.from = pg;
      if (pg > g.range.to) g.range.to = pg;
      if (card.status === "done") { g.cardIndices.push(cardIndex); g.pages.push({ page: pg, content: card.text, model: card.model }); }
      else if (card.status === "error") g.failedPages.push(pg);
      else if (card.status === "streaming") g.pending = true;
      else if (card.status === "written") {
        const arr = writtenByRaw.get(card.item.raw) ?? [];
        arr.push({ cardIndex, page: pg, content: card.text, model: card.model });
        writtenByRaw.set(card.item.raw, arr);
      }
    } else if (card.status === "done") {
      images.push({ card, cardIndex });
    }
  });
  // Refine-Seam (#7): eine PDF-Gruppe mit >=1 nachgebesserten (done) Seite + bereits geschriebenen
  // Schwesterseiten muss beim Re-Write vollständig bleiben — sonst füllt buildPdfBody die fehlenden
  // (written) Seiten mit "Seite fehlgeschlagen"-Platzhaltern (Datenverlust). Rein written Gruppen
  // (keine done-Seite) bleiben neutral (kein spuriöser Re-Write via "Alle anlegen").
  for (const [raw, written] of writtenByRaw) {
    const g = pdfMap.get(raw);
    if (g && g.pages.length) {
      for (const w of written) { g.cardIndices.push(w.cardIndex); g.pages.push({ page: w.page, content: w.content, model: w.model }); }
    }
  }
  return { images, pdfs: [...pdfMap.values()] };
}
