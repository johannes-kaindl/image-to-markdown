// vendored from obsidian-kit@0.149.0, src/apps/image-to-markdown/core/ocr-api.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { OCR_PROVIDER_API_VERSION, type OcrOptions, type OcrProviderApi, type OcrProviderError, type OcrProviderErrorCode } from "../../../kit/ocr-provider";
import type { ShortcutResult } from "../../../kit-obsidian/shortcuts-bridge";
import { isAbortError, raceAbort } from "../../../kit/race-abort";

/** Anbieter-API v1 (Spec Baustein 4/D) — dünner Adapter über `deps.extractText`, Muster
 *  `lingotuner/src/core/api.ts` (Anbieter-Muster der REGISTRY): der Vertrag selbst kommt aus
 *  dem Kit (`vendor/kit/ocr-provider.ts`), diese Datei füllt ihn nur. `deps.extractText`
 *  wählt das Backend (Kurzbefehl mobil, Vision-LLM desktop) — die API merkt den Unterschied nie. */
export interface OcrProviderDeps {
  extractText(vaultPath: string, opts?: OcrOptions): Promise<string | OcrProviderError>;
}

const ABORTED: OcrProviderError = { error: "aborted", message: "abgebrochen" };

/** Abbruch nach Kit-Vertrag 0.93.0 (Muster `createDescribeProviderApi`): ein schon abgebrochenes Signal liefert `aborted` OHNE Backend-Aufruf; ein Abbruch währenddessen
 *  ebenso, und das Warten endet sofort, auch wenn das Backend sich nicht anhalten lässt (der Kurzbefehl läuft zu Ende, sein spätes Ergebnis wird verworfen). */
export function createOcrProviderApi(deps: OcrProviderDeps): OcrProviderApi {
  return {
    version: OCR_PROVIDER_API_VERSION,
    async extractText(vaultPath, opts) {
      const signal = opts?.signal;
      if (signal?.aborted) return ABORTED;
      if (!signal) return deps.extractText(vaultPath, undefined);
      // code-kit `raceAbort`: Abbruch gewinnt auch den Gleichstand, ein später Fehler des Backends bleibt behandelt; hier als Fehlerwert `aborted`.
      try {
        return await raceAbort(() => deps.extractText(vaultPath, { signal }), signal);
      } catch (e) {
        if (signal.aborted || isAbortError(e)) return ABORTED;
        throw e;
      }
    },
  };
}

/** Bildet ein `ShortcutResult` der Brücke auf den Anbieter-Vertrag ab. Reine Funktion, damit die
 *  Fehlersemantik ohne Obsidian-Mock testbar ist. `file-missing` kommt für OCR nicht vor (kein
 *  `expectFile` im Request) — falls doch, ist es ein Bridge-Defekt, kein Nutzerfehler, deshalb
 *  "failed" statt eines eigenen Codes. */
export function shortcutResultToOcr(r: ShortcutResult): string | OcrProviderError {
  if (r.ok) return r.result;
  const codes: Record<Exclude<ShortcutResult, { ok: true }>["reason"], OcrProviderErrorCode> = {
    timeout: "timeout",
    busy: "busy",
    error: "failed",
    cancel: "failed",
    "file-missing": "failed",
  };
  return { error: codes[r.reason], message: r.message };
}
