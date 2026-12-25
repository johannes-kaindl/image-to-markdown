// vendored from obsidian-kit@0.171.1, src/obsidian/trash-path.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Eine Datei in den Papierkorb, nach der Einstellung „Gelöschte Dateien“ von Obsidian (`fileManager.trashFile`; dort kann auch endgültiges Löschen stehen). Kennt der Index die Datei nicht
 *  (gerade erst geschrieben, unter `configDir`, auf einer Platte ohne Groß/klein anders geschrieben), geht sie in den Papierkorb des Systems, sonst in `.trash/`: auch dann nie endgültig.
 *  Eine Datei, die es nicht gibt, ist kein Fehler. */
import { TFile, type App, type TAbstractFile } from "obsidian";

/** `fileManager.trashFile`, das auch wirft, wenn der Papierkorb des Systems ablehnt: Obsidian zeigt dann nur einen Hinweis und liefert `false` (gelesen in 1.16.2; die
 *  Typen sagen `void`). Ohne den Wurf meldete der Aufrufer die Datei als entfernt, obwohl sie noch daliegt. */
export async function trashOrThrow(app: App, file: TAbstractFile): Promise<void> {
  if ((await app.fileManager.trashFile(file) as unknown) === false) throw new Error(`The system trash refused ${file.path}`);
}

export async function trashPath(app: App, path: string): Promise<void> {
  const file = app.vault.getFileByPath(path);
  if (file instanceof TFile) { await trashOrThrow(app, file); return; }
  const { adapter } = app.vault;
  if ((await adapter.exists(path).catch(() => false)) && !(await adapter.trashSystem(path))) await adapter.trashLocal(path);
}
