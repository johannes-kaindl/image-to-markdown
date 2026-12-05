import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";

// Kit-Vertrag: die `*_CSS`-Konstanten gevendorter Bausteine stehen wortgleich in der styles.css.
// Ausnahme mit Grund: SETTING_BODY_HOST_CSS (seit obsidian-kit 0.117.0) gibt dem Block-Wirt der Einstellungen Innenabstand und Trennlinie. Das wäre ein sichtbarer Umbau des Einstellungs-Tabs; der Umzug (Welle 42)
// ändert die Oberfläche nicht. Angleichung ist eine Änderung an `src/apps/image-to-markdown/css.ts` im obsidian-kit (Design-Runden).
const AUSNAHMEN = ["SETTING_BODY_HOST_CSS"];
describe("Kit-CSS (Wächter)", () => {
  it("die gevendorten Bausteine tragen CSS-Konstanten, und styles.css führt sie wortgleich", () => {
    expect(findVendoredCss("src/vendor/kit-obsidian").length).toBeGreaterThan(0);
    // Genau die benannte Ausnahme fehlt; fällt sie weg (Angleichung im Kit) oder kommt eine neue Konstante dazu, wird der Test rot.
    expect(missingKitCss("src/vendor/kit-obsidian", readFileSync("styles.css", "utf8"))).toEqual(AUSNAHMEN);
  });

  // Seit obsidian-kit 0.89.0 setzen die Kit-CSS-Konstanten einander ein (`${COPY_BUTTON_CSS}`): ein Einsetzungs-Rest in styles.css wäre ungültiges CSS.
  it("styles.css enthält keine ${…}-Einsetzung", () => {
    expect(readFileSync("styles.css", "utf8")).not.toContain("${");
  });
});
