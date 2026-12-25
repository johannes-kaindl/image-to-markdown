// vendored from obsidian-kit@0.171.0, src/obsidian/short-name.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: obsidian-kit selbst (Welle 50). Windows gibt einer Datei neben ihrem Namen oft einen zweiten, die 8.3-Kurzform; auch über sie lässt sie sich öffnen.
import { Platform, type App } from "obsidian";
import { endsInShortName, isVaultContentPath } from "../kit/vault-write-guard";

/** Steht `path` unter Windows für eine Datei, die in Wahrheit anders heißt? Vor dem Zurückholen an einen Ort fragen, der aus einer Datei auf der Platte stammt: `isVaultContentPath` sieht nur den Pfad
 *  und lässt die Kurzform zu, weil `x~1.md` auch ein gewöhnlicher Name ist. Entschieden wird am Vault: Die echte `x~1.md` führt Obsidian unter diesem Namen, die versteckte Datei hinter der Kurzform nicht.
 *  Eine Datei, die es nicht gibt, ist keine (Anlegen geht über `vault.create`, das ein vorhandenes Ziel ablehnt). Orte außerhalb des sichtbaren Vault-Inhalts beantwortet der Aufrufer (`allowPath`), hier `false`.
 *
 *  Gemessen am 2026-12-25 mit Obsidian 1.16.2 unter Windows (windows-test-runner, Lauf 51704057450): `adapter.write("HIDDEN~1.MD", …)` überschreibt `.hidden long name.md`, `vault.create` lehnt ab. */
export async function isOtherFileByShortName(app: App, path: string): Promise<boolean> {
  return Platform.isWin && endsInShortName(path) && isVaultContentPath(path, app.vault.configDir) && app.vault.getFileByPath(path) === null && (await app.vault.adapter.exists(path));
}
