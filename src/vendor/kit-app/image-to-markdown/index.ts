// vendored from obsidian-kit@0.171.2, src/apps/image-to-markdown/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Image to Markdown als App im Kit (Welle 42): Bilder und PDFs einer Notiz per lokalem Vision-LLM nach Markdown transkribieren oder beschreiben, Seitenleiste, Einstellungs-Tab, Befehle, Obsidian-CLI und die
 *  Anbieter-API v1 (`extractText`, `describeImage`, Kit-Verträge `ocr-provider` und `describe-provider`). Das Plugin trägt nur noch Manifest, `main.ts` (`extends Plugin`, ruft `mountImageToMarkdown` und reicht pdf.js samt Worker ein),
 *  `styles.css` (Kopie von `IMAGE_TO_MARKDOWN_CSS` aus `./css`, nicht aus diesem Index) und Doku; vendort wird `src/apps/image-to-markdown/` über `tools/kit-sync` nach `src/vendor/kit-app/image-to-markdown/`. Kein Export über das Haupt-Barrel.
 *
 *  Die Naht für Nachbar-Plugins und Treiber bleibt, wie sie am Plugin war: `plugin.api`, `plugin.settings`, `plugin.llm`, `plugin.model`, `plugin.saveSettings()`, `plugin.testVision()`, die Bedien-Methoden und die Prüfnähte des GUI-Smoke. */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import { IMAGE_TO_MARKDOWN_STRINGS, START_OVER } from "./strings";
import { ImageToMarkdownApp } from "./obsidian/app";
import type { PdfEngine } from "../../kit-obsidian/pdf-render";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { IMAGE_TO_MARKDOWN_STRINGS, IMAGE_TO_MARKDOWN_STRINGS_EN, IMAGE_TO_MARKDOWN_STRINGS_DE } from "./strings";
export { ImageToMarkdownApp } from "./obsidian/app";
export type { PdfEngine, PdfLib, PdfDocument, PdfPage } from "../../kit-obsidian/pdf-render";

export interface ImageToMarkdownOptions {
  /** pdf.js (Legacy-Build) und der Quelltext seines Workers: beides baut und liefert das Plugin. Als Funktion erst beim ersten PDF geholt (`import()`), damit der Start ohne pdf.js auskommt. */
  pdf: PdfEngine | (() => Promise<PdfEngine>);
}

/** Aufrufort: `onload`. Rückgabe ist der Ablauf (Zustand) für Verdrahtungstest und GUI-Smoke. */
export async function mountImageToMarkdown(plugin: Plugin, options: ImageToMarkdownOptions): Promise<ImageToMarkdownApp> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: IMAGE_TO_MARKDOWN_STRINGS });
  const app = new ImageToMarkdownApp(plugin, options.pdf);
  Object.defineProperties(plugin, {
    settings: { get: () => app.settings, set: (v: ImageToMarkdownApp["settings"]) => { app.settings = v; }, configurable: true },
    llm: { get: () => app.llm, set: (v: ImageToMarkdownApp["llm"]) => { app.llm = v; }, configurable: true },
    model: { get: () => app.model, configurable: true },
    api: { get: () => app.api, configurable: true },
    onSourceResolved: { get: () => app.onSourceResolved, set: (v: ImageToMarkdownApp["onSourceResolved"]) => { app.onSourceResolved = v; }, configurable: true },
    saveSettings: { value: () => app.saveSettings(), configurable: true },
    testVision: { value: (model: string, dataUrl: string) => app.testVision(model, dataUrl), configurable: true },
    saveRequestSettings: { value: (next: Parameters<ImageToMarkdownApp["saveRequestSettings"]>[0]) => app.saveRequestSettings(next), configurable: true },
    setThinkingLevel: { value: (level: Parameters<ImageToMarkdownApp["setThinkingLevel"]>[0]) => app.setThinkingLevel(level), configurable: true },
    thinkingState: { value: () => app.thinkingState(), configurable: true },
    checkConnection: { value: () => app.checkConnection(), configurable: true },
    reconnect: { value: () => app.reconnect(), configurable: true },
    offerFmMigration: { value: (oldMap: Parameters<ImageToMarkdownApp["offerFmMigration"]>[0], newMap: Parameters<ImageToMarkdownApp["offerFmMigration"]>[1]) => app.offerFmMigration(oldMap, newMap), configurable: true },
    activateImgMdView: { value: () => app.activateImgMdView(), configurable: true },
    // Prüfnaht des GUI-Smoke: am Plugin standen diese Methoden als `private`, zur Laufzeit sichtbar; der Treiber ruft sie.
    imageMessages: { value: (...a: Parameters<ImageToMarkdownApp["imageMessages"]>) => app.imageMessages(...a), configurable: true },
    callLlm: { value: (...a: Parameters<ImageToMarkdownApp["callLlm"]>) => app.callLlm(...a), configurable: true },
    makeImgIO: { value: () => app.makeImgIO(), configurable: true },
    makeImgViewDeps: { value: () => app.makeImgViewDeps(), configurable: true },
  });
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => app.settings, (data) => app.reloadSettings(data), { startOver: START_OVER });
  await external.start(() => app.load());
  return app;
}
