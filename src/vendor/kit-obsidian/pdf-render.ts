// vendored from obsidian-kit@0.161.1, src/obsidian/pdf-render.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** pdf.js-Anbindung: Seitenzahl, Seite als PNG, Text-Layer einer Seite. Das Kit bringt pdf.js nicht mit: `pdfjs-dist` und der gebündelte Worker (ein Build-Schritt des
 *  Plugins, eine erzeugte Datei, die nicht vendorbar ist) gehören dem Plugin, das beides als `PdfEngine` einreicht. Die Rekonstruktion des Texts ist rein
 *  (`pure/pdf/text-layer`). Ohne Aufruf von `createPdfRenderer` passiert nichts: der Worker entsteht erst beim ersten Öffnen.
 *
 *  Herkunft (Welle 48, E19): image-to-markdown `obsidian/pdf-render.ts`, unverändert bis auf die Importe. */
import { reconstructPdfText } from "../kit/pdf/text-layer";
import { base64ToBytes, binaryToDataUrl } from "../kit/data-url";
import { encodeCanvas } from "./raster-canvas";

/** Was die App von pdf.js benutzt (strukturell, damit die Bibliothek keine pdf.js-Abhängigkeit trägt). */
export interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: unknown; viewport: unknown }): { promise: Promise<unknown> };
  getTextContent(): Promise<{ items: unknown[] }>;
}
export interface PdfDocument {
  numPages: number;
  getPage(page: number): Promise<PdfPage>;
  destroy(): Promise<unknown>;
}
export interface PdfLib {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(source: { data: Uint8Array }): { promise: Promise<PdfDocument> };
}
/** Das Paar, das das Plugin liefert: pdf.js (Legacy-Build) und der Quelltext seines Workers. */
export interface PdfEngine { lib: PdfLib; workerSrc: string }

export interface PdfRenderer {
  /** Seitenzahl eines PDF. */
  pageCount(bytes: ArrayBuffer): Promise<number>;
  /** Rendert Seite (1-basiert) zu PNG als `data:image/png;base64,…`. */
  renderPage(bytes: ArrayBuffer, page: number, scale: number): Promise<string>;
  /** Eingebetteter Text-Layer einer Seite (1-basiert) als rekonstruierter Lauftext; `""` ohne Text-Layer. */
  extractPageText(bytes: ArrayBuffer, page: number): Promise<string>;
  /** Smoke: minimales PDF rendern; `true` bei Erfolg. */
  smokeTest(): Promise<boolean>;
}

const MINIMAL_PDF_BASE64 =
  "JVBERi0xLjEKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBv" +
  "Ymo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlw" +
  "ZS9QYWdlL1BhcmVudCAyIDAgUi9NZWRpYUJveFswIDAgOTkgOTldPj5lbmRvYmoKdHJhaWxlcjw8" +
  "L1Jvb3QgMSAwIFI+Pg==";

export function createPdfRenderer(engine: PdfEngine): PdfRenderer {
  let workerReady = false;
  const ensureWorker = (): void => {
    if (workerReady) return;
    const blob = new Blob([engine.workerSrc], { type: "text/javascript" });
    engine.lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
    workerReady = true;
  };
  // Kopie: getDocument transferiert den Buffer in den Worker und detached das Original.
  const open = (bytes: ArrayBuffer): Promise<PdfDocument> => {
    ensureWorker();
    return engine.lib.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  };

  const renderer: PdfRenderer = {
    async pageCount(bytes) {
      const doc = await open(bytes);
      try { return doc.numPages; } finally { await doc.destroy(); }
    },
    async renderPage(bytes, page, scale) {
      const doc = await open(bytes);
      try {
        const pdfPage = await doc.getPage(page);
        const viewport = pdfPage.getViewport({ scale });
        // Globales createEl (nicht node.createEl): die Node-Methode HÄNGT das Element an ("append it to this node") — activeDocument.createEl("canvas") wirft dadurch
        // HierarchyRequestError. Die freie Funktion liefert ein detached Element, und genau das braucht ein Offscreen-Canvas, das nie ins DOM soll.
        const canvas = createEl("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("2D-Canvas-Context nicht verfügbar");
        await pdfPage.render({ canvasContext: ctx, viewport }).promise;
        // `toDataURL` liefert bei einer zu großen Fläche still "data:," — das Kit meldet den Fehler.
        const png = await encodeCanvas(canvas);
        if (!png.ok) throw new Error(png.detail);
        return binaryToDataUrl(png.bytes, "png");
      } finally { await doc.destroy(); }
    },
    async extractPageText(bytes, page) {
      const doc = await open(bytes);
      try {
        const pdfPage = await doc.getPage(page);
        const tc = await pdfPage.getTextContent();
        const items: { str: string; hasEOL?: boolean }[] = [];
        for (const it of tc.items) {
          const o = it as { str?: unknown; hasEOL?: unknown };
          if (typeof o.str === "string") items.push({ str: o.str, hasEOL: o.hasEOL === true });
        }
        return reconstructPdfText(items);
      } finally { await doc.destroy(); }
    },
    async smokeTest() {
      // base64ToBytes liefert einen Puffer, der genau diese Bytes besitzt (kein Teilstueck eines groesseren).
      const buf = base64ToBytes(MINIMAL_PDF_BASE64).buffer as ArrayBuffer;
      const pages = await renderer.pageCount(buf);
      const png = await renderer.renderPage(buf, 1, 1.0);
      return pages === 1 && png.startsWith("data:image/png;base64,");
    },
  };
  return renderer;
}
