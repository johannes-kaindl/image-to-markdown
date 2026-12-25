// vendored from obsidian-kit@0.171.0, src/apps/image-to-markdown/obsidian/http.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { requestWithTimeout, type RequestWithTimeoutOptions } from "../../../kit-obsidian/request";
import { keyedRequest } from "../../../kit-obsidian/safe-redirect-request";
import type { HttpFetch } from "../core/vision-client";

/** Frist je Anfrage der Fähigkeits-Probe (Sekunden, keine Chat-Anfrage). */
const PROBE_TIMEOUT_MS = 10_000;

/** Obsidian-Transport-Adapter: erfüllt HttpFetch über das Kit `requestWithTimeout` (requestUrl mit Frist, CORS-/Mobil-tauglich).
 *  Nur für die Fähigkeits-Probe (`visionConfidence`); Chat, Ping und Modellliste laufen über die Kit-Verbindung.
 *  Ein Netzfehler oder eine Frist ist ein Wert (`ok: false`, Status 0), nie ein Wurf; ein Fehlerstatus behält Status und Körper. */
export function createObsidianHttp(opts: Partial<RequestWithTimeoutOptions> = {}): HttpFetch {
  return async (url, init) => {
    const r = await requestWithTimeout(
      { url, method: init?.method ?? "GET", ...(init?.headers ? { headers: init.headers } : {}), ...(init?.body !== undefined ? { body: init.body } : {}) },
      { timeoutMs: PROBE_TIMEOUT_MS, request: keyedRequest, ...opts },
    );
    return { ok: r.ok, status: r.status, text: r.text };
  };
}

export const obsidianHttp: HttpFetch = createObsidianHttp();
