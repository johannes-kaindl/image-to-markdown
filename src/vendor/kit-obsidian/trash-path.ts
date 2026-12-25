// vendored from obsidian-kit@0.171.0, src/obsidian/trash-path.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Eine Datei in den Papierkorb, nach der Einstellung „Gelöschte Dateien“ von Obsidian (`fileManager.trashFile`; dort kann auch endgültiges Löschen stehen). Kennt der Index die Datei nicht
 *  (gerade erst geschrieben, unter `configDir`, auf einer Platte ohne Groß/klein anders geschrieben), geht sie in den Papierkorb des Systems, sonst in `.trash/`: auch dann nie endgültig.
 *  Eine Datei, die es nicht gibt, ist kein Fehler. */
import { TFile, type App } from "obsidian";

export async function trashPath(app: App, path: string): Promise<void> {
  const file = app.vault.getFileByPath(path);
  if (file instanceof TFile) { await app.fileManager.trashFile(file); return; }
  const { adapter } = app.vault;
  if ((await adapter.exists(path).catch(() => false)) && !(await adapter.trashSystem(path))) await adapter.trashLocal(path);
}
