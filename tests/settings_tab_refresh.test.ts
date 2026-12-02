import { describe, it, expect, vi, afterEach } from "vitest";
import type { Setting } from "obsidian";
import { ImageToMarkdownSettingTab, defaultSettings } from "../src/settings";

// Floor 1.15.1: der Host zeichnet aus `getSettingDefinitions()` und ruft beim erneuten Zeigen die `render`-Hatches neu; ein Neuzeichnen
// nach einer Aenderung ist `update()`. Der Tab hat deshalb weder `display()` noch einen Oeffnen-Haken.
function makeTab() {
  const plugin = {
    settings: defaultSettings(), model: "", activeEndpoint: null,
    llm: { hideSettings: vi.fn() }, onSourceResolved: (() => {}) as (() => void) | undefined,
    offerFmMigration: vi.fn(() => Promise.resolve()),
  };
  return { plugin, tab: new ImageToMarkdownSettingTab({} as never, plugin as never) };
}

/** Der Hatch einer Frontmatter-Key-Zeile, gezeichnet gegen ein Feld, das `eingabe` enthaelt; liefert den blur-Ausloeser. */
function fmFeld(tab: ImageToMarkdownSettingTab, eingabe: string): () => void {
  const gruppen = tab.getSettingDefinitions() as unknown as Array<{ items?: Array<{ render?: (s: Setting) => void }> }>;
  const zeile = gruppen[gruppen.length - 1]!.items![1]!;
  let blur: () => void = () => { throw new Error("kein blur registriert"); };
  const text = {
    setPlaceholder() { return text; }, setValue() { return text; }, getValue: () => eingabe,
    inputEl: { addEventListener: (_e: string, fn: () => void) => { blur = fn; } },
  };
  zeile.render!({ addText: (cb: (t: typeof text) => void) => { cb(text); } } as unknown as Setting);
  return () => blur();
}

afterEach(() => { vi.restoreAllMocks(); });

describe("Einstellungen-Tab ohne display()", () => {
  it("traegt keine eigene display()-Methode", () => {
    expect(Object.prototype.hasOwnProperty.call(ImageToMarkdownSettingTab.prototype, "display")).toBe(false);
  });

  it("zeichnet nach einem geaenderten Frontmatter-Key ueber update() neu", async () => {
    const { tab, plugin } = makeTab();
    const update = vi.spyOn(tab, "update").mockImplementation(() => {});
    fmFeld(tab, "neuer_key")();
    await vi.waitFor(() => { expect(update).toHaveBeenCalledTimes(1); });
    expect(plugin.offerFmMigration).toHaveBeenCalledTimes(1);
  });

  it("zeichnet bei unveraendertem Key nicht neu", () => {
    const { tab, plugin } = makeTab();
    const update = vi.spyOn(tab, "update").mockImplementation(() => {});
    fmFeld(tab, "")();   // leer = Default = unveraendert
    expect(plugin.offerFmMigration).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("hide() verwirft die Modell-Listen und haengt die Faehigkeits-Anzeige ab", () => {
    const { tab, plugin } = makeTab();
    tab.hide();
    expect(plugin.llm.hideSettings).toHaveBeenCalledTimes(1);
    expect(plugin.onSourceResolved).toBeUndefined();
  });
});
