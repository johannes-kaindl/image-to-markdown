// vendored from obsidian-kit@0.149.0, src/obsidian/raster-canvas.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Gemeinsamer Canvas-Kern zum Rastern (Welle 40, kw40f, DrawPad Etappe 2): eine Zeichenfläche öffnen, ihre Größe begrenzen, sie zu Bytes kodieren, Fehler als Wert.
 * Darauf sitzt `rasterize-svg`; die Eigenbauten der Träger (siehe unten) tun jeder ein Stück davon.
 *
 * ## Woher (Träger-Vergleich, gelesen 2026-12-02)
 *
 * Fünf Eigenbauten rasterten schon über Canvas, ein sechster liegt im Kit:
 *
 * - slide-deck `src/export.ts:149` — `canvas.toDataURL("image/png")`, dann Bytes; das Canvas kommt aus `modern-screenshot`, nicht aus diesem Kern (bleibt bei `encodeCanvas`).
 * - local-image-generator `src/obsidian/png.ts:15` — `createEl("canvas")`, 2D-Kontext oder Wurf, `putImageData`, `toDataURL("image/png")` (bleibt bei `openRasterCanvas` und `encodeCanvas`).
 * - obsidian-kit `src/obsidian/image-crop.ts` — dieselbe Dreierfolge (Canvas, `getContext("2d")` oder Wurf, `toDataURL`); es wirft, der Kern liefert Werte, und `drawCroppedImage` zeichnet auch auf ungerundete Maße des Ausschnitts, die `checkRasterSize` (ganze Zahlen) ablehnt. Bleibt bei seinem Wurf-Vertrag, weil die Umstellung das Verhalten von sieben Aufrufern änderte.
 * - image-to-markdown `src/pdf_render.ts:40` — Canvas für pdf.js, `toDataURL("image/png")`. Das Canvas gehört pdf.js (`canvasContext`), der Kern liefert nur die Kodierung (`encodeCanvas`).
 * - 3d-codeblocks `src/viewer/viewport.ts:385` — `toDataURL` am WebGL-Canvas von three.js. Dort gibt es keine eigene Zeichenfläche (der Kontext ist WebGL, nicht 2D): bleibt, weil die Fläche dem Renderer gehört; `encodeCanvas` nähme auch sie, braucht aber `preserveDrawingBuffer`, das der Viewport selbst steuert.
 * - obsidian-kit `src/pure/pdf/image.ts` (`imageToJpeg`) — `Image` plus Canvas auf Weiß zu JPEG-Bytes, Fehler als `null` (ohne Grund). Bleibt wegen seiner Gestalt (`null`, Ports im pure-Ordner).
 *
 * Was die sechs gemeinsam haben: eine Fläche öffnen, einen Kontext verlangen, kodieren. Das steht hier einmal, mit zwei Unterschieden zu den Eigenbauten, beide mit Grund:
 *
 * 1. **Fehler als Wert, nie als Wurf** (`RasterError`): der Aufrufer einer fremden SVG-Eingabe muss „zu groß“ von „kaputt“ unterscheiden; `imageToJpeg` liefert nur `null`.
 * 2. **`toBlob` zuerst, `toDataURL` nur als Rückfall.** `toBlob` meldet ein gescheitertes Kodieren als `null` (kein leerer String `data:,`, den ein Aufrufer ungeprüft weiterreicht) und vermeidet den Base64-Umweg über einen großen Text. Der tatsächliche Typ steht im Ergebnis (`mime`): fordert jemand WebP und die Plattform liefert PNG, steht dort `image/png`.
 *
 * ## Grenzen
 *
 * `maxPx` zählt Bildpunkte (Breite × Höhe), nicht eine Seite; Standard 16 777 216 (4096²), die in der Literatur genannte Canvas-Grenze von iOS Safari (nicht am Gerät gemessen, CORE-TEST-19). Über der Grenze wird nichts angelegt: `too-large`, bevor Speicher gebunden ist.
 *
 * ## Ports statt Globals
 *
 * Die Zeichenfläche kommt über `RasterPorts.createCanvas` (Voreinstellung `createEl("canvas")`, die Store-Regel `obsidianmd/prefer-create-el`), damit ein Test ein Canvas-Double übergibt (wie `image-crop`).
 */

import { dataUrlToBytes } from "../kit/data-url";
import { errorMessage } from "../kit/error-message";

export type RasterErrorKind =
  /** Mehr Bildpunkte als `maxPx`, oder eine Seite, die keine positive ganze Zahl ist. */
  | "too-large"
  /** Die Quelle ließ sich nicht zu einem Bild entschlüsseln. */
  | "decode-failed"
  /** Das Kodieren der Zeichenfläche scheiterte (`toBlob` lieferte `null`, `toDataURL` einen leeren Text). */
  | "encode-failed"
  /** Die Plattform kann es nicht (kein 2D-Kontext) oder die Quelle trägt keine verwertbare Größe. */
  | "unsupported"
  /** Nur `rasterize-svg`: `checkSvg` hat das SVG abgelehnt; es wurde nie geladen. */
  | "rejected"
  /** Nur `rasterize-svg`: die geschätzte Zeichenkosten bei der Zielgröße liegen über der Grenze. */
  | "too-costly";

export interface RasterError {
  ok: false;
  kind: RasterErrorKind;
  /** Ein Satz, der Aufrufstelle und Grund nennt (englisch, für Protokoll und Meldung). */
  detail: string;
}

export type RasterFormat = "png" | "jpeg" | "webp";

export interface RasterBytes {
  ok: true;
  bytes: Uint8Array;
  /** Der Typ, den die Plattform tatsächlich geliefert hat (kann vom geforderten abweichen). */
  mime: string;
  width: number;
  height: number;
}

export interface RasterPorts {
  /** Eine neue, nicht eingehängte Zeichenfläche. Voreinstellung `createEl("canvas")`. */
  createCanvas?: () => HTMLCanvasElement;
}

/** Obergrenze der Bildpunkte, wenn der Aufrufer keine nennt: 4096 × 4096 (die genannte Grenze von iOS Safari, nicht am Gerät gemessen). */
export const DEFAULT_MAX_PX = 16_777_216;

/** Längste Seite, die Chromium als Canvas anlegt (gemessen im Opus-Review op40: eine Seite über 32 767 px ergibt sonst `encode-failed` bei kleiner Bildpunktzahl). */
export const MAX_CANVAS_SIDE = 32_767;

export const RASTER_MIME: Record<RasterFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

const rasterError = (kind: RasterErrorKind, detail: string): RasterError => ({ ok: false, kind, detail });

/** `null`, wenn `width × height` zeichenbar ist; sonst der Fehler. Eine Seite, die keine positive ganze Zahl ist (0, negativ, gebrochen, `NaN`, `Infinity`), ist `too-large` mit eigenem Satz,
 *  weil auch `Infinity` und `NaN` aus einem Maß der Quelle stammen können. */
export function checkRasterSize(width: number, height: number, maxPx: number = DEFAULT_MAX_PX): RasterError | null {
  if (!(Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0)) {
    return rasterError("too-large", `size ${String(width)}×${String(height)} is not a positive whole number of pixels`);
  }
  if (width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE) return rasterError("too-large", `${width}×${height}: a side is over the canvas limit of ${MAX_CANVAS_SIDE} pixels`);
  if (width * height > maxPx) return rasterError("too-large", `${width}×${height} = ${width * height} pixels is over the limit of ${maxPx}`);
  return null;
}

const defaultCanvas = (): HTMLCanvasElement => createEl("canvas");

/** Öffnet eine Zeichenfläche der Größe `width × height` samt 2D-Kontext. Prüft die Größe vor dem Anlegen (`checkRasterSize`); ohne 2D-Kontext (die Plattform lehnt die Fläche ab) `unsupported`. */
export function openRasterCanvas(
  width: number, height: number, maxPx: number = DEFAULT_MAX_PX, ports: RasterPorts = {},
): { ok: true; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | RasterError {
  const bad = checkRasterSize(width, height, maxPx);
  if (bad) return bad;
  const canvas = (ports.createCanvas ?? defaultCanvas)();
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return rasterError("unsupported", "canvas 2d context unavailable");
  return { ok: true, canvas, ctx };
}

/** Ist `value` eines der drei Ausgabeformate? */
export function isRasterFormat(value: unknown): value is RasterFormat {
  return value === "png" || value === "jpeg" || value === "webp";
}

/** Kodiert eine Zeichenfläche zu Bytes. `quality` (0 bis 1) gilt nur für JPEG und WebP. Wirft nie: ein Kodierfehler ist `encode-failed`. */
export async function encodeCanvas(canvas: HTMLCanvasElement, opts: { format?: RasterFormat; quality?: number } = {}): Promise<RasterBytes | RasterError> {
  const format = opts.format ?? "png";
  if (!isRasterFormat(format)) return rasterError("unsupported", `format ${String(format)} is not one of png, jpeg, webp`);
  const want = RASTER_MIME[format];
  const quality = format === "png" ? undefined : opts.quality;
  const { width, height } = canvas;
  try {
    if (typeof canvas.toBlob === "function") {
      const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, want, quality); });
      if (!blob || blob.size === 0) return rasterError("encode-failed", `toBlob returned no data for ${want} at ${width}×${height}`);
      return { ok: true, bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type || want, width, height };
    }
    const url = canvas.toDataURL(want, quality);
    const m = /^data:([^;,]+)[;,]/.exec(url);
    if (!m) return rasterError("encode-failed", `toDataURL returned no image for ${want} at ${width}×${height}`);
    return { ok: true, bytes: dataUrlToBytes(url), mime: m[1] ?? want, width, height };
  } catch (e) {
    return rasterError("encode-failed", `encoding ${want} failed: ${errorMessage(e)}`);
  }
}
