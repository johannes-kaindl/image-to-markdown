// vendored from obsidian-kit@0.171.1, src/pure/visible-path.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Vault-relative Pfade, die Obsidian im Vault-Index führt: ein Einstellungswert für Ordner oder Datei (Welle 47, pseudonymizer: Tabellen-Ordner, ausgenommene Ordner, Muster-Datei). Kein obsidian-Import.
// Eigenes Modul statt `vault-path`, weil es `rel-path` braucht und `vault-path` in vielen Plugins ohne diese Abhängigkeit vendort ist.
import { normalizeRelPath } from "./rel-path";

/** Relativ zum Vault, ohne `..`, nicht leer, ohne Segment aus Leerraum und ohne versteckte Segmente (Punkt am Anfang). Obsidian führt versteckte Ordner nicht im
 *  Vault-Index; der Konfigurationsordner (`Vault#configDir`) ist einer davon, also deckt die Regel „nicht darunter“ ab, ohne ihn beim Namen zu kennen.
 *  Gibt den normalisierten Pfad oder `null`. */
export function visibleVaultPath(input: string): string | null {
  const r = normalizeRelPath(input.trim());
  if (!r.ok) return null;
  if (r.segments.some((s) => s.trim() === "" || s.startsWith("."))) return null;
  return r.path;
}

/** Wie `visibleVaultPath`, dazu mit der Endung `extension` (mit Punkt, Groß/klein egal). */
export function visibleVaultFile(input: string, extension: string): string | null {
  const path = visibleVaultPath(input);
  return path !== null && path.toLowerCase().endsWith(extension.toLowerCase()) ? path : null;
}
