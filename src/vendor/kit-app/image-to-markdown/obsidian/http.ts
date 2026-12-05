// vendored from obsidian-kit@0.126.0, src/apps/image-to-markdown/obsidian/http.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { requestUrl } from "obsidian";
import type { HttpFetch } from "../core/vision-client";

/** Obsidian-Transport-Adapter: erfüllt HttpFetch über requestUrl (CORS-/Mobil-tauglich, keine
 *  no-restricted-globals-Verstöße). Wird in main.ts via setHttp() in den reinen Kern injiziert —
 *  seit dem Verbindungs-Tausch nur noch für die Fähigkeits-Probe (`visionConfidence`); Chat,
 *  Ping und Modellliste laufen über die Kit-Verbindung. */
export const obsidianHttp: HttpFetch = async (url, init) => {
  const r = await requestUrl({
    url,
    method: init?.method ?? "GET",
    headers: init?.headers,
    body: init?.body,
    throw: false,
  });
  return { ok: r.status >= 200 && r.status < 300, status: r.status, text: r.text };
};
