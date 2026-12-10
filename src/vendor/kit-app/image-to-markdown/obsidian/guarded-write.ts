// vendored from obsidian-kit@0.143.0, src/apps/image-to-markdown/obsidian/guarded-write.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Schreibwege der App in bestehende Notizen (Design Runde A): vor jedem Überschreiben ein Stand, geschrieben wird nur über genau dem Text, der gesichert ist. Eine einzelne Notiz bekommt einen Stand je Datei
// (Kit `file-snapshot`), die Frontmatter-Migration über viele Notizen ist ein Lauf (Kit `run-snapshot`), der als Ganzes zurückgeholt wird. Scheitert die Sicherung, wird nicht geschrieben.

import type { App } from "obsidian";
import { readCurrentText, snapshotFile } from "../../../kit-obsidian/file-snapshot";
import { type RunHandle, startRunSnapshot } from "../../../kit-obsidian/run-snapshot";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { plainNoteText, sameNoteText, swapNote } from "../../../kit/note-edit";
import { errorMessage } from "../../../kit/error-message";
import { t } from "../../../kit/i18n";
import type { NotePlan } from "../core/fm-migration";

/** Herkunft des Laufs der Frontmatter-Migration (steht im Manifest). */
export const MIGRATION_RUN_ORIGIN = "frontmatter-migration";

/** So oft liest `editNoteText` neu, wenn sich die Notiz zwischen Lesen und Schreiben ändert. */
const EDIT_TRIES = 3;

/** Der heutige Text einer Notiz im Vault (aus dem Quell-Editor, wenn sie offen ist). Wirft, wenn es sie nicht gibt oder sie kein Text ist. */
export async function currentNoteText(app: App, path: string): Promise<string> {
  const now = await readCurrentText(app, path);
  if (!now.ok) throw new Error(now.message);
  if (now.text === null || !now.inIndex) throw new Error(t("write.gone"));
  return now.text;
}

/** Sichert `current` und tauscht ihn gegen `next`. `false`: die Notiz trägt inzwischen etwas anderes, nichts geschrieben. */
async function secureAndSwap(app: App, pluginId: string, path: string, current: string, next: string): Promise<boolean> {
  const saved = await snapshotFile(app, { pluginId, path, content: current });
  if (!saved.ok) throw new Error(t("write.noStand", saved.message));
  const r = await swapNote(obsidianWritePorts(app), path, current, next);
  if (r.kind === "error") throw new Error(errorMessage(r.error));
  return r.kind !== "stale";
}

/** Ersetzt die Notiz durch `next`, wenn sie noch `expected` enthält; sonst wirft es und schreibt nichts (der Vorschlag ist gegen einen anderen Text geprüft). */
export async function replaceNoteText(app: App, pluginId: string, path: string, next: string, expected: string): Promise<void> {
  const current = await currentNoteText(app, path);
  if (!sameNoteText(current, expected)) throw new Error(t("write.changed"));
  if (sameNoteText(current, next)) return;
  if (!(await secureAndSwap(app, pluginId, path, current, next))) throw new Error(t("write.changed"));
}

/** Wendet `edit` auf den heutigen Text an; für Änderungen, die sich auf jedem Stand wiederholen lassen (Einbettung ersetzen). */
export async function editNoteText(app: App, pluginId: string, path: string, edit: (current: string) => string): Promise<void> {
  for (let tries = 0; tries < EDIT_TRIES; tries++) {
    const current = await currentNoteText(app, path);
    const next = edit(current);
    if (next === current) return;
    if (await secureAndSwap(app, pluginId, path, current, next)) return;
  }
  throw new Error(t("write.changed"));
}

/** Schreibt die geplante Frontmatter-Migration als EINEN Lauf. Eine Notiz, die sich seit der Planung geändert hat oder sich nicht sichern lässt, bleibt und zählt als `failed`.
 *  `beforeWrite` läuft, sobald der Lauf angelegt ist, vor dem ersten Schreiben (dort wird die neue Zuordnung gespeichert); lässt sich der Lauf nicht anlegen, läuft es nicht und `started` ist falsch. */
export async function runMigrationWrites(app: App, pluginId: string, plan: readonly NotePlan[], beforeWrite: () => Promise<void> = () => Promise.resolve()): Promise<{ ok: number; failed: number; started: boolean }> {
  if (plan.length === 0) { await beforeWrite(); return { ok: 0, failed: 0, started: true }; }
  let run: RunHandle;
  try {
    run = await startRunSnapshot(app, { pluginId, origin: MIGRATION_RUN_ORIGIN });
  } catch (error) {
    console.error("[i2m-migration]", error);
    return { ok: 0, failed: plan.length, started: false };
  }
  try {
    await beforeWrite();
  } catch (error) {
    await run.finish(new Map()).catch((e: unknown) => { console.error("[i2m-migration]", e); });
    throw error;
  }
  const left = new Map<string, string>();
  let failed = 0;
  for (const note of plan) {
    try {
      const current = await currentNoteText(app, note.path);
      if (!sameNoteText(current, note.old)) throw new Error(t("write.changed"));
      await run.capture([note.path]);
      const r = await swapNote(obsidianWritePorts(app), note.path, current, note.next);
      if (r.kind === "error") throw new Error(errorMessage(r.error));
      if (r.kind === "stale") throw new Error(t("write.changed"));
      // Über den Editor geschrieben, speichert Obsidian LF ohne BOM: genau das muss der Lauf als sein Ergebnis kennen, sonst gilt die Notiz beim Zurückholen als „geändert“.
      left.set(note.path, r.kind === "swapped" && r.via === "editor" ? plainNoteText(note.next) : note.next);
    } catch (error) {
      failed++;
      console.error("[i2m-migration]", note.path, error);
    }
  }
  try { await run.finish(left); } catch (error) { console.error("[i2m-migration]", error); }
  return { ok: left.size, failed, started: true };
}
