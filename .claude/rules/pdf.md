---
paths:
  - "src/main.ts"
  - "src/vendor/kit-app/image-to-markdown/core/pdf-to-md.ts"
  - "src/vendor/kit-app/image-to-markdown/obsidian/pdf-render.ts"
  - "src/pdf-worker-src.generated.js"
  - "src/pdf-worker-src.generated.d.ts"
  - "scripts/build-pdf-worker.mjs"
---

# PDF-Weg und pdf.js-Worker — Gotchas

Gotchas zu `obsidian/pdf-render.ts` und `core/pdf-to-md.ts` (App im obsidian-kit, vendort nach `src/vendor/kit-app/image-to-markdown/`) und dem gebündelten Worker, der im Plugin bleibt. Aufbau: `docs/internal/architecture.md` § Build.

- **Halte `pdfjs-dist` auf 4.10.38 gepinnt.** v5/v6 externalisieren den WASM-Kern und brechen das Single-File-Bundle (die Blob-URL-Strategie funktioniert dann nicht mehr). Vor einem Upgrade die Worker-Blob-Strategie re-validieren.
- **Der Worker wird von `scripts/build-pdf-worker.mjs` in einem eigenen esbuild-Lauf vor dem Haupt-Build gebündelt** und als eingebetteter String in `pdf-worker-src.generated.js` gespeichert; diese Datei wird im Haupt-Build mitgebundelt, ist gitignored und wird bei `npm run build` neu erzeugt. Nie von Hand editieren.
- **`pdfjs-dist` ist eine runtime-`dependency`, keine `devDependency`.** `src/main.ts` importiert `pdfjs-dist/legacy/build/pdf.mjs` und reicht es samt Worker-Quelle als `PdfEngine` in die App (das Kit trägt keine pdf.js-Abhängigkeit), damit Hauptmodul und Worker in `main.js` landen; das ist der Hauptgrund für das größere Bundle (~2,2 MB).
