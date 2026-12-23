// Image to Markdown — Einstieg. Das Plugin trägt nur Manifest, diese Verdrahtung und `styles.css`; alles andere ist die App `image-to-markdown` im obsidian-kit (`src/apps/image-to-markdown`), hier vendort nach
// `src/vendor/kit-app/image-to-markdown/`. pdf.js und sein Worker bleiben hier: der Build-Schritt `build:worker` erzeugt `pdf-worker-src.generated.js` (nicht vendorbar, Typ in der getrackten `.d.ts`), die App holt beides
// als `PdfEngine` erst beim ersten PDF (`import()`: die Module werden gebündelt, aber nicht beim Start ausgeführt).
import { Plugin } from "obsidian";
import { mountImageToMarkdown } from "./vendor/kit-app/image-to-markdown";

export default class ImageToMarkdownPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountImageToMarkdown(this, {
      pdf: async () => {
        const [lib, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("./pdf-worker-src.generated")]);
        return { lib, workerSrc: worker.PDF_WORKER_SRC };
      },
    });
  }
}
