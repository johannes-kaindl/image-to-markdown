// vendored from obsidian-kit@0.143.0, src/apps/image-to-markdown/core/resolve-endpoint.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Konstanten rund um die Endpunkt-Quelle. Die Auflösung selbst (Manager zuerst, sonst die lokale
// Liste) macht seit dem Verbindungs-Tausch die Kit-Verbindung (`createLlmConnection`); die
// Bereinigung der gespeicherten Wahl (`sanitizeChoice`) kommt seit Welle 19 aus dem Kit.
export const ENDPOINT_CALLER = "image-to-markdown";
