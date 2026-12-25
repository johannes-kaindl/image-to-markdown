// vendored from obsidian-kit@0.171.0, src/pure/image-message.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Eine Nachricht mit Text und Bildern in der Wire-Form, die OpenAI-kompatible Server verstehen (`image_url` mit Daten-URL). Der Übersetzer in code-kit `anthropic-wire` macht daraus `image`-Blöcke.
// Herkunft: image-to-markdown `imageMessages`. Kein DOM, kein `obsidian`-Import.

export type ImageMessagePart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export interface ImageMessage {
  role: "user";
  content: ImageMessagePart[];
}

/** Die Nachricht für `dataUrls` (in dieser Reihenfolge) mit dem Auftrag `text` davor. Passt in `complete({ messages })` der Kit-Verbindung. */
export function imageMessage(text: string, dataUrls: readonly string[]): ImageMessage {
  return { role: "user", content: [{ type: "text", text }, ...dataUrls.map((url): ImageMessagePart => ({ type: "image_url", image_url: { url } }))] };
}
