import { describe, it, expect, vi, afterEach } from "vitest";

// Eine zu große Fläche: der Browser liefert dann kein Bild (`toBlob` → null, `toDataURL` → "data:,"). Vorher ging die leere Angabe ans Modell.
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({ promise: Promise.resolve({
    getPage: async () => ({ getViewport: () => ({ width: 10, height: 10 }), render: () => ({ promise: Promise.resolve() }) }),
    destroy: async () => {},
  }) }),
}));

import { renderPdfPage } from "../src/pdf_render";

function stubCanvas(blob: Blob | null): void {
  vi.stubGlobal("createEl", () => ({
    width: 0, height: 0, getContext: () => ({}),
    toBlob: (cb: (b: Blob | null) => void) => { cb(blob); },
    toDataURL: () => (blob ? "data:image/png;base64,AQID" : "data:,"),
  }));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:worker");
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("renderPdfPage", () => {
  it("liefert die Seite als PNG-Data-URL", async () => {
    stubCanvas(new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }));
    await expect(renderPdfPage(new ArrayBuffer(4), 1, 1)).resolves.toBe("data:image/png;base64,AQID");
  });

  it("meldet einen Fehler statt eines leeren Bildes", async () => {
    stubCanvas(null);
    await expect(renderPdfPage(new ArrayBuffer(4), 1, 4)).rejects.toThrow(/toBlob returned no data/);
  });
});
