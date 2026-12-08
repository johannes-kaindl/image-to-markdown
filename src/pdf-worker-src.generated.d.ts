// Typ des Moduls, das `npm run build:worker` als `pdf-worker-src.generated.ts` erzeugt (gitignored).
// Ohne diese Datei ist der Import in einem frischen Klon ohne Build untypisiert, und die Store-Prüfung meldet
// „Unsafe assignment of an error typed value“ in main.ts (0.40.0: Satisfactory statt Passed). Liegt die erzeugte
// .ts-Datei vor, nimmt TypeScript sie und nicht diese Deklaration.
export declare const PDF_WORKER_SRC: string;
