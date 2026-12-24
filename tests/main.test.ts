// @vitest-environment happy-dom
// Verdrahtung: `main.ts` montiert die vendorte App mit pdf.js, und `styles.css` ist die Kopie der App-Konstante. Die Fachtests liegen im obsidian-kit (`tests/apps/image-to-markdown`).
import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";

vi.mock("obsidian", async () => await import("./vendor/kit/obsidian-mock"));

import { makeFakeApp } from "./vendor/kit/obsidian-mock";
import ImageToMarkdownPlugin from "../src/main";
import { IMAGE_TO_MARKDOWN_CSS } from "../src/vendor/kit-app/image-to-markdown/css";
import type { ImageToMarkdownApp } from "../src/vendor/kit-app/image-to-markdown";

const MANIFEST = { id: "image-to-markdown", name: "Image to Markdown", version: "0.0.0" };

describe("Verdrahtung", () => {
  it("montiert die Kit-App beim Laden: Befehle, CLI, Einstellungs-Tab und Anbieter-API v1 am Plugin-Objekt", async () => {
    const plugin = new ImageToMarkdownPlugin(makeFakeApp() as never, MANIFEST as never);
    const mock = plugin as unknown as { saveData(d: unknown): Promise<void>; cliHandlers: Record<string, unknown>; addSettingTab: (t: unknown) => void; addCommand: (c: { id: string }) => void };
    await mock.saveData({ visionEndpoints: [] });
    const tabs = vi.spyOn(mock, "addSettingTab");
    const commands = vi.spyOn(mock, "addCommand");
    await plugin.onload();
    expect(tabs).toHaveBeenCalledTimes(1);
    expect(commands.mock.calls.map((c) => c[0].id)).toEqual(["toggle-thinking", "open-request-history", "file-versions", "open-sidebar", "transcribe-active-note", "transcribe-image-under-cursor"]);
    expect(Object.keys(mock.cliHandlers)).toEqual(["status", "check-connection", "extract-text", "describe-image", "fm-migration-preview"].map((n) => `${MANIFEST.id}:${n}`));
    const seam = plugin as unknown as Pick<ImageToMarkdownApp, "api" | "settings" | "llm">;
    expect(seam.api.version).toBe(1);
    expect(typeof seam.api.extractText).toBe("function");
    expect(typeof seam.api.describeImage).toBe("function");
    expect(seam.settings.visionEndpoints).toBeDefined();
    expect(seam.llm).toBeDefined();
  });

  it("styles.css ist die Kopie der App-Konstante", () => {
    const css = readFileSync("styles.css", "utf8");
    expect(css.slice(css.indexOf("\n") + 1)).toBe(IMAGE_TO_MARKDOWN_CSS);
  });
});
