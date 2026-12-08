// Image to Markdown — Einstieg. Das Plugin trägt nur Manifest, diese Verdrahtung und `styles.css`; alles andere ist die App `image-to-markdown` im obsidian-kit (`src/apps/image-to-markdown`), hier vendort nach
// `src/vendor/kit-app/image-to-markdown/`. pdf.js und sein Worker bleiben hier: der Build-Schritt `build:worker` erzeugt `pdf-worker-src.generated.js` (nicht vendorbar, Typ in der getrackten `.d.ts`), die App bekommt beides als `PdfEngine`.
import { Plugin } from "obsidian";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDF_WORKER_SRC } from "./pdf-worker-src.generated";
import { mountImageToMarkdown } from "./vendor/kit-app/image-to-markdown";

export default class ImageToMarkdownPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountImageToMarkdown(this, { pdf: { lib: pdfjsLib, workerSrc: PDF_WORKER_SRC } });
  }
}
