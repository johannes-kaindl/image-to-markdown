/**
 * Der reine Teil von `listing.ts`: welches Modell geladen werden darf, ob eine echte Antwort das zeigt, was das Bild behauptet,
 * wie groß Schrift im Clip ankommt und wohin die Lage der Stellen geschrieben wird. Ohne Obsidian und ohne `lms` testbar (`tests/listing-kern.test.ts`).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface GeladenesModell { identifier: string; type?: string }
export interface VorhandenesModell { modelKey: string; type?: string; vision?: boolean }

/** `true`: der Treiber muss laden (und danach entladen). Wirft bei einem fremden Sprachmodell oder einem Modell ohne Bildeingang. */
export function mussLaden(id: string, geladen: readonly GeladenesModell[], vorhanden: readonly VorhandenesModell[]): boolean {
  const modell = vorhanden.find((m) => m.modelKey === id);
  if (!modell) throw new Error(`Modell ${id} liegt nicht im Modellverzeichnis (lms ls)`);
  if (modell.vision !== true) throw new Error(`Modell ${id} liest laut Modellverzeichnis keine Bilder`);
  const sprache = geladen.filter((m) => m.type !== "embedding");
  const fremd = sprache.filter((m) => m.identifier !== id);
  if (fremd.length > 0) throw new Error(`LM Studio hat ein anderes Modell geladen (${fremd.map((m) => m.identifier).join(", ")}): nichts entladen, nichts aufgenommen`);
  return sprache.length === 0;
}

export type Textart = "porridge" | "tabelle" | "beschreibung";

/** `null`: die Antwort trägt, was Bild und Alternativtext behaupten; sonst, was fehlt. Der Text wird nie verändert. */
export function textFehler(art: Textart, text: string): string | null {
  const klein = text.toLowerCase();
  const fehlt = (woerter: string[]): string[] => woerter.filter((w) => !klein.includes(w));
  if (art === "porridge") {
    const f = fehlt(["trail porridge", "warm the water", "stir 4 minutes", "add the fruit"]);
    if (f.length > 0) return `es fehlt: ${f.join(", ")}`;
    const punkte = text.split("\n").filter((z) => /^\s*[-*+] /.test(z)).length;
    return punkte >= 3 ? null : `keine Markdown-Liste (${punkte} Punkte)`;
  }
  if (art === "tabelle") {
    const f = fehlt(["oats", "160 g", "water", "500 ml", "salt", "1 pinch"]);
    if (f.length > 0) return `es fehlt: ${f.join(", ")}`;
    return /^\s*\|?[\s:]*-{2,}[\s:]*\|/m.test(text) ? null : "keine Markdown-Tabelle";
  }
  return klein.includes("water") ? null : "die Beschreibung nennt kein Wasser";
}

/** Fläche, die die Clip-Vorlage einem breiten Fenster lässt, und die kleinste lesbare Schrift (clipwerk `docs/reference/plugin-stuecke.md`). */
export const CLIP = { breit: { b: 1728, h: 688 }, schmal: { b: 950, h: 888 }, schrift: 26 } as const;

/** Schrift im Clip in Pixeln: `bildPx` ist die Schrift in Bildpixeln, `breite` × `hoehe` die Sequenz in Bildpixeln. */
export function schriftImClip(bildPx: number, breite: number, hoehe: number): number {
  const f = breite / hoehe > 864 / 688 ? CLIP.breit : CLIP.schmal;
  return bildPx * Math.min(f.b / breite, f.h / hoehe);
}

/** Dateiname-tauglich, damit Messläufe mehrerer Modelle nebeneinander liegen. */
export const kurzName = (id: string): string => id.replace(/[^a-z0-9]+/gi, "-");

/** `<name>.lage.json` neben dem Bild. Legt den Ordner an: die Lage entsteht vor dem Bild, in einem frischen Lauf gibt es ihn noch nicht. */
export function lageAblegen(outDir: string, name: string, stellen: Record<string, number[]>): string {
  mkdirSync(outDir, { recursive: true });
  const pfad = join(outDir, `${name}.lage.json`);
  writeFileSync(pfad, `${JSON.stringify(stellen, null, 2)}\n`);
  return pfad;
}
