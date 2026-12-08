// Typ des Moduls, das `npm run build:worker` als `pdf-worker-src.generated.js` erzeugt (gitignored; esbuild bündelt die .js,
// TypeScript liest diese Deklaration). Ohne sie war der Import in einem frischen Klon ohne Build untypisiert, und die
// Store-Prüfung meldete „Unsafe assignment of an error typed value“ in main.ts (0.40.0: Satisfactory statt Passed).
// Die erzeugte Datei ist bewusst .js und nicht .ts: neben einer .ts-Datei gleichen Namens nimmt TypeScript die .d.ts aus dem Projekt.
export declare const PDF_WORKER_SRC: string;
