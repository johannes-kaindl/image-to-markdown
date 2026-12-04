// The plugin's commands at the Obsidian CLI, wired through the real `onload` against the kit mock (`runCli` stands in for the
// CLI). The vault is invented; the model is a stub in place of the connection's `complete`. What only the real CLI can show is
// not claimed here.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";

vi.mock("obsidian", async () => await import("./vendor/kit/obsidian-mock"));

import { Plugin, TFile, makeFakeApp, runCli } from "./vendor/kit/obsidian-mock";
import ImageToMarkdownPlugin from "../src/main";
import { CLI_DEADLINE_MS, imageCliActions, type ImageCliDeps } from "../src/cli";
import { registerCliActions } from "../src/vendor/kit-obsidian/cli-actions";
import { validateCliEnvelope, validateCliStatus } from "../src/vendor/kit/cli-contract";
import { DEFAULT_FM_MAP } from "../src/frontmatter_map";

const ID = "image-to-markdown";
const MANIFEST = { id: ID, name: "Image to Markdown", version: "9.9.9" };
const COMMANDS = ["status", "check-connection", "extract-text", "describe-image", "fm-migration-preview"].map((n) => `${ID}:${n}`);

const OURS = "---\nsource_image: \"[[scan.png]]\"\nkind: transcript\n---\nbody\n";
const CLASH = "---\nsource_image: \"[[scan.png]]\"\nkind: transcript\norigin: elsewhere\n---\nbody\n";
const FILES: Record<string, string> = {
  "pics/scan.png": "", "pics/paper.pdf": "", "Plain.md": "no frontmatter", "out/Ours.md": OURS, "out/Clash.md": CLASH,
};

async function load(saved: Record<string, unknown> = {}) {
  const app = makeFakeApp();
  const files = new Map(Object.keys(FILES).map((p) => [p, new TFile(p)]));
  app.vault.getAbstractFileByPath.mockImplementation((p: string) => files.get(p) ?? null);
  app.vault.getMarkdownFiles.mockImplementation(() => [...files.values()].filter((f) => f.extension === "md"));
  app.vault.read.mockImplementation(async (f: TFile) => FILES[f.path] ?? "");
  app.vault.adapter.readBinary.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
  app.metadataCache.getFirstLinkpathDest.mockImplementation((name: string) => [...files.values()].find((f) => f.name === name) ?? null);
  const plugin = new ImageToMarkdownPlugin(app as never, MANIFEST as never);
  const mock = plugin as unknown as Plugin;
  await mock.saveData({ visionEndpoints: [{ url: "http://user:hunter2@127.0.0.1:9", model: "probe-model" }], ...saved });
  await plugin.onload();
  const saveData = vi.spyOn(mock, "saveData");
  const source = { config: { url: "http://127.0.0.1:9" } as unknown, model: "probe-model", backend: "lmstudio", reason: undefined as string | undefined };
  const resolve = vi.spyOn(plugin.llm, "resolve").mockImplementation(async () => source as never);
  const complete = vi.spyOn(plugin.llm, "complete").mockImplementation(async () => answer("TOTAL 42\nthank you") as never);
  return { app, plugin, mock, saveData, source, resolve, complete };
}

const answer = (content: string, finishReason = "stop") => ({ ok: true, content, reasoning: "", model: "probe-model", finishReason, source: { model: "probe-model" } });

async function call(plugin: unknown, name: string, params: Record<string, string> = {}) {
  const raw = await runCli(plugin, `${ID}:${name}`, { format: "json", ...params });
  const envelope = JSON.parse(raw) as Record<string, any>;
  expect(validateCliEnvelope(envelope)).toEqual([]);
  return envelope;
}

function noWrites(v: Awaited<ReturnType<typeof load>>): void {
  for (const spy of [v.app.vault.modify, v.app.vault.create, v.app.vault.adapter.write, v.app.vault.adapter.writeBinary]) expect(spy).not.toHaveBeenCalled();
  expect(v.saveData).not.toHaveBeenCalled();
}

function deps(over: Partial<ImageCliDeps> = {}): ImageCliDeps {
  return {
    api: { version: 1, extractText: async () => "x", describeImage: async () => ({ text: "x" }) },
    ocrMethod: () => "vision",
    checkConnection: async () => ({ config: null, model: "", backend: "unknown" }),
    endpointSource: () => "local",
    fmMap: () => ({ ...DEFAULT_FM_MAP }),
    planFmMigration: async () => ({ migrations: [], conflicts: [] }),
    timers: window,
    ...over,
  };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("CLI wiring", () => {
  it("registers the status command and the actions, without a defect", async () => {
    const { mock } = await load();
    expect(Object.keys(mock.cliHandlers)).toEqual(COMMANDS);
    const bare = new Plugin(makeFakeApp(), MANIFEST);
    expect(registerCliActions(bare as never, imageCliActions(deps()), { state: () => ({}) }).defects).toEqual([]);
  });

  it("loads on an app without the API", async () => {
    const app = makeFakeApp();
    const plugin = new ImageToMarkdownPlugin(app as never, MANIFEST as never);
    (plugin as unknown as { registerCliHandler: unknown }).registerCliHandler = undefined;
    await (plugin as unknown as Plugin).saveData({ visionEndpoints: [] });
    await expect(plugin.onload()).resolves.toBeUndefined();
  });

  it("shows named settings in the status, never an endpoint address or a key", async () => {
    const { plugin } = await load({ exportFolder: "Transcripts" });
    const raw = await runCli(plugin, `${ID}:status`, { format: "json" });
    const envelope = JSON.parse(raw) as Record<string, any>;
    expect(validateCliStatus(envelope)).toEqual([]);
    expect(envelope.data.state).toMatchObject({ mode: "transcribe", ocr_method: "vision", endpoint_source: "local", local_endpoints: 1, export_folder: "Transcripts", sidebar_open: false });
    expect(raw).not.toContain("hunter2");
    expect(raw).not.toContain("127.0.0.1");
  });

  it("answers an unknown parameter with usage at every command", async () => {
    const v = await load();
    for (const command of COMMANDS) {
      const envelope = await call(v.plugin, command.slice(ID.length + 1), { bogus: "1" });
      expect(envelope.error.code).toBe("usage");
    }
    expect(v.complete).not.toHaveBeenCalled();
  });

  it("refuses dry-run at the reading actions", async () => {
    const { plugin } = await load();
    expect((await call(plugin, "extract-text", { path: "pics/scan.png", "dry-run": "true" })).error.code).toBe("usage");
  });
});

describe("check-connection", () => {
  it("resolves anew and says whether an endpoint answers", async () => {
    const v = await load();
    const envelope = await call(v.plugin, "check-connection");
    expect(v.resolve).toHaveBeenCalledWith({ force: true });
    expect(envelope).toMatchObject({ ok: true, effect: "none", data: { reachable: true, endpoint_source: "local", model: "probe-model", backend: "lmstudio", reason: null } });
    v.source.config = null;
    v.source.reason = "not-found";
    expect((await call(v.plugin, "check-connection")).data).toMatchObject({ reachable: false, reason: "not-found" });
    noWrites(v);
  });
});

describe("extract-text", () => {
  it("returns the text of the image and writes nothing", async () => {
    const v = await load();
    const envelope = await call(v.plugin, "extract-text", { path: "pics/scan.png" });
    expect(envelope).toMatchObject({ ok: true, effect: "none", paths: [], data: { image: "pics/scan.png", text: "TOTAL 42\nthank you" } });
    expect(v.complete).toHaveBeenCalledTimes(1);
    expect(await runCli(v.plugin, `${ID}:extract-text`, { file: "scan.png" })).toContain("TOTAL 42");
    noWrites(v);
  });

  it("names every error", async () => {
    const v = await load();
    expect((await call(v.plugin, "extract-text")).error.code).toBe("usage");
    expect((await call(v.plugin, "extract-text", { path: "pics/none.png" })).error.code).toBe("not-found");
    expect((await call(v.plugin, "extract-text", { path: "pics/paper.pdf" })).error.code).toBe("usage");
    expect((await call(v.plugin, "extract-text", { path: "Plain.md" })).error.code).toBe("usage");
    expect(v.complete).not.toHaveBeenCalled();
    v.source.config = null;
    expect((await call(v.plugin, "extract-text", { path: "pics/scan.png" })).error.code).toBe("refused");
    v.source.config = {};
    v.complete.mockResolvedValue(answer("  ") as never);
    expect((await call(v.plugin, "extract-text", { path: "pics/scan.png" })).error.code).toBe("failed");
    v.complete.mockResolvedValue({ ok: false, kind: "http", status: 500, detail: "echo Bearer abcdefgh12345678", source: { model: "" } } as never);
    const failed = await call(v.plugin, "extract-text", { path: "pics/scan.png" });
    expect(failed.error.code).toBe("failed");
    expect(failed.error.message).toContain("500");
    expect(failed.error.message).not.toContain("abcdefgh12345678");
  });

  it("is refused while the OCR method is the Apple shortcut, without starting it", async () => {
    const v = await load({ ocrMethod: "shortcut" });
    const extract = vi.spyOn(v.plugin.api, "extractText");
    expect((await call(v.plugin, "extract-text", { path: "pics/scan.png" })).error.code).toBe("refused");
    expect(extract).not.toHaveBeenCalled();
  });

  it("answers failed and aborts when no answer comes within the deadline", async () => {
    let signal: AbortSignal | undefined;
    const waited: number[] = [];
    const plugin = new Plugin(makeFakeApp(), MANIFEST);
    const app = plugin.app as App & { vault: any };
    app.vault.getAbstractFileByPath.mockReturnValue(new TFile("a.png"));
    registerCliActions(plugin as never, imageCliActions(deps({
      api: { version: 1, extractText: (_p, o) => { signal = o?.signal; return new Promise(() => {}); }, describeImage: async () => ({ text: "x" }) },
      timers: { setTimeout: (fn, ms) => { waited.push(ms); queueMicrotask(fn); return 1; }, clearTimeout: () => {} },
    })), { state: () => ({}) });
    const envelope = await call(plugin, "extract-text", { path: "a.png" });
    expect(envelope.error.code).toBe("failed");
    expect(waited).toEqual([CLI_DEADLINE_MS]);
    expect(CLI_DEADLINE_MS).toBeLessThan(300_000);
    expect(signal?.aborted).toBe(true);
  });
});

describe("describe-image", () => {
  it("returns description, category and tags and writes nothing", async () => {
    const v = await load();
    v.complete.mockResolvedValue(answer("category: receipt\ntags: shop, total\n\nA receipt.") as never);
    const envelope = await call(v.plugin, "describe-image", { path: "pics/scan.png", categories: "receipt, photo", language: "en", length: "short" });
    expect(envelope).toMatchObject({ ok: true, effect: "none", data: { image: "pics/scan.png", category: "receipt", model: "probe-model" } });
    expect(envelope.data.text).toContain("A receipt.");
    expect(JSON.stringify(v.complete.mock.calls[0][0])).toContain("receipt");
    noWrites(v);
  });

  it("names every error", async () => {
    const v = await load();
    for (const params of [{}, { path: "pics/scan.png", language: "fr" }, { path: "pics/scan.png", length: "huge" }, { path: "pics/scan.png", categories: " , " }, { path: "pics/paper.pdf" }]) {
      expect((await call(v.plugin, "describe-image", params as Record<string, string>)).error.code).toBe("usage");
    }
    expect((await call(v.plugin, "describe-image", { path: "pics/none.png" })).error.code).toBe("not-found");
    expect(v.complete).not.toHaveBeenCalled();
    v.source.config = null;
    expect((await call(v.plugin, "describe-image", { path: "pics/scan.png" })).error.code).toBe("refused");
    v.source.config = {};
    v.complete.mockResolvedValue(answer("", "length") as never);
    expect((await call(v.plugin, "describe-image", { path: "pics/scan.png" })).error.code).toBe("failed");
  });
});

describe("fm-migration-preview", () => {
  it("lists the notes that would change and the conflicts, and writes nothing", async () => {
    const v = await load();
    const envelope = await call(v.plugin, "fm-migration-preview", { field: "sourceImage", key: "origin" });
    expect(envelope).toMatchObject({ ok: true, effect: "none", data: { field: "sourceImage", from: "source_image", to: "origin", notes: ["out/Ours.md"], conflicts: ["out/Clash.md"] } });
    expect(v.plugin.settings.frontmatterMap.sourceImage).toBe("source_image");
    noWrites(v);
  });

  it("says that an unchanged entry changes no note, without reading the vault", async () => {
    const v = await load();
    expect((await call(v.plugin, "fm-migration-preview", { field: "sourceImage", key: "source_image" })).data.notes).toEqual([]);
    expect(v.app.vault.read).not.toHaveBeenCalled();
  });

  it("names every error", async () => {
    const v = await load();
    for (const params of [{}, { field: "sourceImage" }, { key: "x" }, { field: "nope", key: "x" }, { field: "sourceImage", key: "  " }, { field: "sourceImage", key: "a\nb" }]) {
      expect((await call(v.plugin, "fm-migration-preview", params as Record<string, string>)).error.code).toBe("usage");
    }
    expect(v.app.vault.read).not.toHaveBeenCalled();
  });
});
