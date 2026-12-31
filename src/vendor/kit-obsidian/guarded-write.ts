// vendored from obsidian-kit@0.174.0, src/obsidian/guarded-write.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Eine bestehende Notiz überschreiben: erst den heutigen Stand sichern (Kit `file-snapshot`), dann nur über GENAU dem gesicherten Text schreiben (Kit `swapConfirmed`, also Editor, wenn offen, sonst `vault.process`).
// Scheitert die Sicherung, wird nicht geschrieben. Herkunft: App `image-to-markdown` `obsidian/guarded-write.ts` (gehoben Welle 48, E20). Unterschied zur Vorlage, mit Grund: Ergebnisse sind Werte statt
// geworfener, übersetzter Fehler (Kit-Konvention; der Text gehört dem Aufrufer). Die Migration über viele Notizen als EIN Lauf (`run-snapshot`) bleibt in der App: ihre Datenform ist app-eigen.
import type { App } from "obsidian";
import { NoteNotSavedError } from "./edit-note";
import { obsidianWritePorts } from "./write-ports";
import { readCurrentText, snapshotFile } from "./file-snapshot";
import { isOnDisk, swapConfirmed } from "../kit/edit-confirmed";
import { sameNoteText } from "../kit/note-edit";
import { errorMessage } from "../kit/error-message";

export type GuardedWriteFailure =
  /** Die Notiz gibt es nicht (mehr) oder sie steht nicht im Vault-Index. */
  | "gone"
  /** Ihr Text ist nicht mehr der erwartete; nichts geschrieben. */
  | "changed"
  /** Der Stand ließ sich nicht sichern; nichts geschrieben. */
  | "no-stand"
  | "not-text"
  /** Obsidian lädt oder sichert die Notiz noch; nichts geschrieben. `message` ist der fertige Satz in der Sprache des Plugins, mit dem Namen der Notiz. */
  | "busy"
  | "read-failed"
  /** Auch, wenn der Text in der offenen Notiz steht, aber nicht nachweislich auf der Platte: Wer danach etwas wegräumt, lässt es dann liegen. `message` ist dann ein fertiger Satz wie bei `busy`. */
  | "write-failed";

/** `ok: true` heißt: Der Text steht auf der Platte. */
export type GuardedWriteResult = { ok: true; changed: boolean } | { ok: false; reason: GuardedWriteFailure; message: string };

/** So oft liest `editNoteGuarded` neu, wenn sich die Notiz zwischen Lesen und Schreiben ändert. */
const EDIT_TRIES = 3;

const fail = (reason: GuardedWriteFailure, message: string): GuardedWriteResult => ({ ok: false, reason, message });

async function currentText(app: App, path: string): Promise<{ text: string } | GuardedWriteResult> {
  const now = await readCurrentText(app, path);
  if (!now.ok) return fail(now.reason, now.message);
  if (now.text === null || !now.inIndex) return fail("gone", `no note at ${path}`);
  return { text: now.text };
}

/** Nichts zu ändern. Trägt nur der offene Editor den Text (das Sichern des letzten Versuchs ist gescheitert), wird jetzt gesichert, und gelingt das nicht, ist es kein Erfolg. */
const unchanged = async (app: App, path: string, text: string): Promise<GuardedWriteResult> =>
  ((await isOnDisk(obsidianWritePorts(app), path, text)) ? { ok: true, changed: false } : fail("write-failed", new NoteNotSavedError(path).message));

/** Sichert `current` und tauscht ihn gegen `next`. `changed: false`: die Notiz trägt inzwischen etwas anderes. */
async function secureAndSwap(app: App, pluginId: string, path: string, current: string, next: string): Promise<GuardedWriteResult> {
  const saved = await snapshotFile(app, { pluginId, path, content: current });
  if (!saved.ok) return fail("no-stand", saved.message);
  const r = await swapConfirmed(obsidianWritePorts(app), path, current, next);
  if (r.kind === "error") return fail(r.reason === "busy" ? "busy" : "write-failed", errorMessage(r.error));
  if (r.kind === "stale") return fail("changed", `the note changed: ${path}`);
  return r.persisted ? { ok: true, changed: r.kind === "swapped" } : fail("write-failed", new NoteNotSavedError(path).message);
}

/** Ersetzt die Notiz durch `next`, wenn sie noch `expected` enthält (verglichen ohne BOM, `\r\n` als `\n`); sonst wird nichts geschrieben. */
export async function replaceNoteGuarded(app: App, o: { pluginId: string; path: string; next: string; expected: string }): Promise<GuardedWriteResult> {
  const now = await currentText(app, o.path);
  if (!("text" in now)) return now;
  if (!sameNoteText(now.text, o.expected)) return fail("changed", `the note changed: ${o.path}`);
  if (sameNoteText(now.text, o.next)) return await unchanged(app, o.path, now.text);
  return await secureAndSwap(app, o.pluginId, o.path, now.text, o.next);
}

/** Wendet `edit` auf den heutigen Text an und versucht es bei einer Änderung dazwischen neu; für Änderungen, die sich auf jedem Stand wiederholen lassen. `edit` muss rein sein. */
export async function editNoteGuarded(app: App, o: { pluginId: string; path: string; edit: (current: string) => string }): Promise<GuardedWriteResult> {
  let last: GuardedWriteResult = fail("changed", `the note changed: ${o.path}`);
  for (let tries = 0; tries < EDIT_TRIES; tries++) {
    const now = await currentText(app, o.path);
    if (!("text" in now)) return now;
    const next = o.edit(now.text);
    last = next === now.text ? await unchanged(app, o.path, now.text) : await secureAndSwap(app, o.pluginId, o.path, now.text, next);
    if (last.ok || last.reason !== "changed") return last;
  }
  return last;
}
