import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { kurzName, lageAblegen, mussLaden, schriftImClip, textFehler } from "../scripts/listing-kern";

const ls = [{ modelKey: "a/vision", vision: true }, { modelKey: "a/code", vision: false }];

describe("mussLaden", () => {
  it("lädt nur, wenn kein Sprachmodell geladen ist", () => {
    expect(mussLaden("a/vision", [{ identifier: "nomic", type: "embedding" }], ls)).toBe(true);
    expect(mussLaden("a/vision", [{ identifier: "a/vision", type: "llm" }], ls)).toBe(false);
  });
  it("bricht bei fremdem Modell ab", () => {
    expect(() => mussLaden("a/vision", [{ identifier: "a/code", type: "llm" }], ls)).toThrow(/anderes Modell/);
  });
  it("bricht bei unbekanntem Modell und ohne Bildeingang ab", () => {
    expect(() => mussLaden("a/fehlt", [], ls)).toThrow(/Modellverzeichnis/);
    expect(() => mussLaden("a/code", [], ls)).toThrow(/keine Bilder/);
  });
});

describe("textFehler", () => {
  const porridge = "# Trail porridge\n\n- Warm the water\n- Stir 4 minutes\n- Add the fruit";
  it("nimmt die vollständige Antwort", () => {
    expect(textFehler("porridge", porridge)).toBeNull();
    expect(textFehler("tabelle", "| Item | Qty |\n| --- | --- |\n| Oats | 160 g |\n| Water | 500 ml |\n| Salt | 1 pinch |")).toBeNull();
    expect(textFehler("beschreibung", "A schematic of the water cycle.")).toBeNull();
  });
  it("nennt, was fehlt", () => {
    expect(textFehler("porridge", porridge.replace("Add the fruit", "Add fruit"))).toMatch(/add the fruit/);
    expect(textFehler("porridge", porridge.replace(/- /g, ""))).toMatch(/Liste/);
    expect(textFehler("tabelle", "Oats 160 g, Water 500 ml, Salt 1 pinch")).toMatch(/Tabelle/);
  });
});

describe("schriftImClip", () => {
  it("rechnet breit und schmal verschieden", () => {
    expect(schriftImClip(26, 1520, 632)).toBeCloseTo(26 * (688 / 632));
    expect(schriftImClip(26, 680, 816)).toBeCloseTo(26 * (888 / 816));
  });
});

describe("kurzName", () => {
  it("ersetzt Trenner", () => expect(kurzName("google/gemma-4-31b")).toBe("google-gemma-4-31b"));
});

describe("lageAblegen", () => {
  it("legt den fehlenden Ordner an, schreibt und überschreibt", () => {
    const basis = mkdtempSync(join(tmpdir(), "lage-"));
    try {
      const outDir = join(basis, "out", "listing");
      expect(existsSync(outDir)).toBe(false);
      const pfad = lageAblegen(outDir, "vorher", { bild: [1, 2, 3, 4] });
      expect(pfad).toBe(join(outDir, "vorher.lage.json"));
      expect(JSON.parse(readFileSync(pfad, "utf-8"))).toEqual({ bild: [1, 2, 3, 4] });
      lageAblegen(outDir, "vorher", {});
      expect(JSON.parse(readFileSync(pfad, "utf-8"))).toEqual({});
    } finally {
      rmSync(basis, { recursive: true, force: true });
    }
  });
});
