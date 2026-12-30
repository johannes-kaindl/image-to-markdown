// vendored from obsidian-kit@0.172.0, src/obsidian/chat-transport.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die zwei Transporte für `chat-client`: `fetch` für den Stream, `requestUrl`/Node für die Anfrage ohne
 *  Stream (Fallback). Beide erfüllen `SseTransport`.
 *
 *  **Weiterleitungen (Welle 50, Sicherheit):** eine Anfrage trägt Nachrichten und Schlüssel. Sie geht nie
 *  an einen anderen Ursprung als den eingetragenen; im selben Ursprung wird die Weiterleitung befolgt. Die
 *  Ablehnung ist ein `TransportError` (`redirect-cross-origin`, `redirect-downgrade`) und löst keinen Fallback aus.
 *
 *  **Warum `fetch` statt XHR:** `XMLHttpRequest` folgt 307/308 selbst, samt Körper und `x-api-key`, und hat
 *  keinen Schalter dagegen. `fetch` mit `redirect: "manual"` hält an, läuft durch denselben Netzstapel (Proxy,
 *  Zertifikate, `Origin`) und streamt. Es nennt das Ziel nicht: am Desktop stellt Node die Anfrage neu und prüft
 *  jeden Sprung; mobil (ohne Node) endet jede Weiterleitung als Fehler. Der Name `xhrSseTransport` bleibt.
 *  `window.fetch`, nicht `activeWindow.fetch`: ein Stream, der an einem abgetrennten Fenster hängt, bricht ab, wenn der Nutzer es schließt.
 *  `StreamNetworkError` als Fallback-Auslöser stammt aus der XHR-Linie (vault-crews, slide-deck).
 *
 *  **Fallback:** er sendet keinen `Origin`, ein Server mit Origin-/CORS-Prüfung beantwortet ihn. Am Desktop
 *  geht er über Node (`postWithoutForeignRedirect`); Grenze: ohne den Proxy des Wirts. Mobil geht eine Anfrage
 *  MIT Schlüssel nur über `fetch` mit `redirect: "manual"` (`fetchWithoutRedirect`): der Server muss CORS erlauben.
 *  **Grenze:** ohne Schlüssel bleibt mobil `requestUrl`, das Weiterleitungen selbst folgt; dabei gehen die Nachrichten
 *  an das neue Ziel. `requestUrl` kennt weder Abbruch noch Frist. */
import { requestUrl } from "obsidian";
import type { SseTransport, ChatWireMessage } from "./chat-client";
import type { ShortcutsBridge } from "./shortcuts-bridge";
import { canCheckRedirects, fetchWithoutRedirect, hasCredentials, postWithoutForeignRedirect, TransportError } from "./safe-redirect-request";

function namedError(message: string, name: string): Error {
  const e = new Error(message);
  e.name = name;
  return e;
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/** Wie eine Meldung den Server nennt: nur der Ursprung. Die Adresse selbst kann Benutzer, Passwort oder Token tragen. */
function namedServer(url: string): string {
  const origin = URL.canParse(url) ? new URL(url).origin : "null";
  return origin === "null" ? "(unreadable-address)" : origin;
}

export const xhrSseTransport: SseTransport = {
  async postStream(url, body, headers, onChunk, signal) {
    if (signal.aborted) throw namedError("aborted", "AbortError");
    const payload = JSON.stringify(body);
    const allHeaders = { "Content-Type": "application/json", ...headers };
    const broken = (): Error => (signal.aborted ? namedError("aborted", "AbortError") : namedError(`network error POST ${namedServer(url)}`, "StreamNetworkError"));
    let res: Response;
    try {
      res = await window.fetch(url, { method: "POST", headers: allHeaders, body: payload, signal, redirect: "manual" });
    } catch {
      throw broken();
    }
    // Der Browser verbirgt Status und Ziel (`opaqueredirect`, Status 0); andere `fetch`-Fassungen (Node) liefern die 3xx-Antwort selbst.
    if (res.type === "opaqueredirect" || REDIRECT_STATUS.has(res.status)) {
      const status = await postWithoutForeignRedirect(url, payload, allHeaders, onChunk, signal);
      if (status !== null) return status;
      throw new TransportError("desktop-required", `the server at ${namedServer(url)} answered with a redirect; this device cannot check where it leads, so nothing further was sent. Enter the final address.`);
    }
    const reader = res.body?.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      let part: ReadableStreamReadResult<Uint8Array> | undefined;
      try {
        part = await reader?.read();
      } catch {
        throw broken();
      }
      const done = part === undefined || part.done === true;
      const text = done ? decoder.decode() : decoder.decode(part?.value, { stream: true });
      if (text !== "") onChunk(text);
      if (done) return res.status;
    }
  },
};

export const requestUrlTransport: SseTransport = {
  redirectSafe: canCheckRedirects,
  postStream(url, body, headers, onChunk, signal) {
    return new Promise<number>((resolve, reject) => {
      if (signal.aborted) { reject(namedError("aborted", "AbortError")); return; }
      let settled = false;
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        reject(namedError("aborted", "AbortError"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      sendWhole(url, JSON.stringify(body), { "Content-Type": "application/json", ...headers }, signal).then(
        (res) => {
          signal.removeEventListener("abort", onAbort);
          if (settled) return;
          settled = true;
          onChunk(res.text);
          resolve(res.status);
        },
        (e: unknown) => {
          signal.removeEventListener("abort", onAbort);
          if (settled) return;
          settled = true;
          reject(e instanceof Error ? e : namedError(String(e), "Error"));
        },
      );
    });
  },
};

/** Die ganze Antwort auf einmal: am Desktop über Node mit geprüften Weiterleitungen, sonst `requestUrl`. */
async function sendWhole(url: string, body: string, headers: Record<string, string>, signal: AbortSignal): Promise<{ status: number; text: string }> {
  let text = "";
  const status = await postWithoutForeignRedirect(url, body, headers, (t) => { text += t; }, signal);
  if (status !== null) return { status, text };
  // Ohne Node folgte `requestUrl` einer Weiterleitung samt Schlüssel: mit Schlüssel nur der Weg, der sie ablehnt.
  const params = { url, method: "POST", headers, body, throw: false };
  const res = hasCredentials(params) ? await fetchWithoutRedirect(params, signal) : await requestUrl(params);
  return { status: res.status, text: res.text };
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part !== null && typeof part === "object" && (part as { type?: unknown }).type === "text") {
          const t = (part as { text?: unknown }).text;
          return typeof t === "string" ? t : "";
        }
        return "";
      })
      .filter((t) => t !== "")
      .join("\n");
  }
  return "";
}

/** Faltet System + Gesprächsverlauf zu EINEM Prompt-Text — die Brücke ist one-shot und kennt kein
 *  Nachrichten-Array. Vorbild: `apps/yijing/scripts/ios-app/Sources/FoundationModelsEngine.swift`
 *  (nur gelesen, nicht verändert) — System zuerst, dann der Rest mit Leerzeile getrennt. */
export function foldMessagesToPrompt(messages: readonly ChatWireMessage[]): string {
  const system = messages.find((m) => m.role === "system");
  const rest = messages.filter((m) => m.role !== "system");
  const systemText = system ? contentToText(system.content) : "";
  const historyText = rest.map((m) => contentToText(m.content)).filter((t) => t !== "").join("\n\n");
  if (systemText === "") return historyText;
  return historyText === "" ? systemText : `${systemText}\n\n${historyText}`;
}

export interface ShortcutsChatTransportOptions {
  bridge: Pick<ShortcutsBridge, "run">;
  /** Kurzbefehl-Name und Timeout kommen aus dem `ResolvedEndpoint` des Konsumenten. */
  shortcut: { name: string; timeoutMs: number };
}

/** Dritter Transport neben XHR/`requestUrl`: erfüllt dieselbe `SseTransport`-Signatur, fährt aber
 *  über die Kurzbefehl-Brücke (`shortcuts-bridge.ts`) statt HTTP — one-shot, kein Streaming.
 *  `url`/`headers` werden ignoriert (die Brücke kennt nur den Kurzbefehl-Namen aus
 *  `opts.shortcut`). Die Antwort geht als komplettes, OpenAI-kompatibles JSON-Envelope
 *  (`choices[0].message.content`) an `onChunk` — der `chat-client` erkennt es an der fehlenden
 *  SSE-Form und parst es über seinen bestehenden No-Stream-Pfad, null Änderung dort nötig.
 *
 *  **Fähigkeitsgrenze statt stillem Schlucken:** Werkzeuge (`body.tools`) kennt die Aktion
 *  „Modell verwenden" nicht — ein Aufruf mit Tool-Definitionen schlägt sichtbar fehl (Status 501,
 *  Fehlerkörper), statt sie zu ignorieren.
 *  **`signal` verwirft nur das Ergebnis:** x-callback kann einen laufenden Kurzbefehl nicht
 *  abbrechen — der Bridge-Lauf läuft im Hintergrund weiter, nur diese Promise lehnt vorzeitig ab. */
export function createShortcutsChatTransport(opts: ShortcutsChatTransportOptions): SseTransport {
  return {
    postStream(_url, body, _headers, onChunk, signal) {
      return new Promise<number>((resolve, reject) => {
        if (signal.aborted) { reject(namedError("aborted", "AbortError")); return; }
        const b = body as { messages?: unknown; tools?: unknown };
        const messages: ChatWireMessage[] = Array.isArray(b.messages) ? (b.messages as ChatWireMessage[]) : [];
        if (Array.isArray(b.tools) && b.tools.length > 0) {
          onChunk(JSON.stringify({ error: { message: "apple-shortcuts transport: tool calls are not supported (capability boundary)" } }));
          resolve(501);
          return;
        }
        const prompt = foldMessagesToPrompt(messages);
        let settled = false;
        const onAbort = (): void => {
          if (settled) return;
          settled = true;
          reject(namedError("aborted", "AbortError"));
        };
        signal.addEventListener("abort", onAbort, { once: true });
        opts.bridge
          .run({ shortcut: opts.shortcut.name, input: prompt, timeoutMs: opts.shortcut.timeoutMs })
          .then((res) => {
            signal.removeEventListener("abort", onAbort);
            if (settled) return;
            settled = true;
            if (res.ok) {
              onChunk(JSON.stringify({ choices: [{ message: { role: "assistant", content: res.result }, finish_reason: "stop" }] }));
              resolve(200);
              return;
            }
            const status = res.reason === "timeout" ? 408 : res.reason === "cancel" ? 499 : res.reason === "busy" ? 429 : 502;
            onChunk(JSON.stringify({ error: { message: res.message, reason: res.reason } }));
            resolve(status);
          })
          .catch((e: unknown) => {
            signal.removeEventListener("abort", onAbort);
            if (settled) return;
            settled = true;
            reject(e instanceof Error ? e : namedError(String(e), "Error"));
          });
      });
    },
  };
}

/** Ein aufgelöster Endpunkt verlangt einen Transport, den der Konsument nicht bereitgestellt hat (Bridge nicht verbaut, Opt-in fehlt).
 *  Eine eigene Klasse statt einer bloßen `Error`-Meldung, damit `createLlmConnection` ihn als „Transport fehlt“ melden kann und nicht
 *  als allgemeinen Fehler. Der Text bleibt wie bisher. */
export class TransportMissingError extends Error {
  constructor(readonly transport: "shortcuts" | "anthropic") {
    super(`resolved endpoint requires transport "${transport}", but none was provided`);
    this.name = "TransportMissingError";
  }
}

export interface TransportChoice { primary: SseTransport; fallback?: SseTransport }

/** Wählt den Transport (samt HTTP-Fallback) für einen aufgelösten Endpunkt — kein Konsument baut
 *  die `if (resolved.transport === "shortcuts")`-Kette selbst. Ein `"shortcuts"`-Endpunkt ohne
 *  bereitgestellten Shortcuts-Transport ist ein Konfigurationsfehler des Konsumenten (Bridge nicht
 *  verbaut) und wirft — das ist ehrlicher als still auf HTTP zurückzufallen und gegen die falsche
 *  URL zu feuern (Spec § Baustein 2, Vertragsentscheidung). */
export function transportFor(
  resolved: { transport?: "http" | "shortcuts" | "anthropic" },
  opts: { http: SseTransport; httpFallback?: SseTransport; shortcuts?: SseTransport; anthropic?: TransportChoice },
): TransportChoice {
  if (resolved.transport === "shortcuts") {
    if (!opts.shortcuts) throw new TransportMissingError("shortcuts");
    return { primary: opts.shortcuts };
  }
  if (resolved.transport === "anthropic") {
    if (!opts.anthropic) throw new TransportMissingError("anthropic");
    return opts.anthropic;
  }
  return opts.httpFallback ? { primary: opts.http, fallback: opts.httpFallback } : { primary: opts.http };
}
