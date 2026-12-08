// Kanonischer Kern — Quelle: obsidian-plugins/tools/release-template/eslint.config.mjs.
// NIE von Hand editieren: tools/template_drift_check.py prueft Byte-Gleichheit gegen das
// Template; Aenderungen passieren IM Template und rollen per Vendoring in alle Repos.
//
// Das ist die lokale Vorschau auf den Community-Store-Scanner — dieselbe Regelquelle
// (eslint-plugin-obsidianmd), aber in der neuesten Version; der Store scannt mit seiner
// eigenen, aelteren (tools/store_lint im Dach misst sie, release.mjs Schritt 1d). `npm run
// lint` allein ist also nicht der Store-Scan, erst beide Gates zusammen sind es. Repo-eigene
// Abweichungen (parserOptions aufs richtige tsconfig, begruendete file-scoped
// Overrides) gehoeren AUSSCHLIESSLICH nach ./eslint.overrides.mjs. Inline-
// `eslint-disable` blockt scripts/check-no-inline-disables.mjs im lint-Script.
import obsidianmd from "eslint-plugin-obsidianmd";
import overrides from "./eslint.overrides.mjs";

export default [
  {
    ignores: [
      "main.js",
      // Typdeklaration des erzeugten Worker-Moduls: liegt die .ts-Datei vor, ist die .d.ts nicht im Projekt; die Store-Prüfung im frischen Klon liest sie trotzdem.
      "src/pdf-worker-src.generated.d.ts",
      "node_modules/**",
      "coverage/**",
      "tests/**",
      "docs/**",
      "scripts/**",
      ".remember/**",
      "*.config.mjs",
      "*.config.ts",
      "*.config.js",
    ],
  },
  ...obsidianmd.configs.recommended,
  ...overrides,
];
