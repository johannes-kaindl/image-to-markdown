// vendored from obsidian-kit@0.174.0, src/obsidian/run-restore-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Dialog „Lauf zurückholen“ (Welle 42, K-A, Design Runde A, F2). Herkunft: settings-assistant `src/obsidian/restore-modal.ts` (hier im Kit unter `src/apps/settings-assistant/`, bestes Exemplar laut Spec),
// gehoben mit dem Ablauf aus `apply-service.ts`/`snapshots.ts` (Sicherungslauf davor, `force` nur für angehakte geänderte Dateien, beim ersten Fehler anhalten).
//
// - **Eine Zeile je Datei.** Unveränderte Dateien sind angehakt, geänderte, ungeprüfte und seither gelöschte nicht — anhaken heißt bewusst überschreiben (`force`). Der Zustand steht als Text, nie nur als Farbe.
//   Zeilen, die nie geholt werden dürfen (`taken`, `missing`, `blocked`) oder sich gerade nicht lesen lassen (`unreadable`), haben keinen Haken; ebenso `linked`: das Zurückschieben würde abgewiesen, weil eine verlinkende Notiz kein UTF-8 ist (der Zusatz nennt sie).
// - **Kanon (UI-STANDARD §8 Confirm-Modal):** Abbrechen links, Bestätigen rechts, nativer Container; Schließen heißt Abbrechen (`null`).
// - **`restoreRunInteractive`** ist der ganze Weg: Plan (`restoreRun` mit `dryRun`), Dialog, **Sicherungslauf** (`origin: "restore:<id>"`) über jeden Pfad, den das Zurückholen anfasst, erst dann Zurückholen
//   mit `only` und `force` für die angehakten, `stopOnError`. Scheitert die Sicherung, wird nichts zurückgeholt. Der Sicherungslauf steht danach selbst in der Liste und lässt sich zurückholen.
// - **Pfade aus Manifesten sind Eingaben.** Gesperrt ist, was `restorePathRule` ablehnt: ohne `allowPath` bei einem Lauf, den diese Sitzung nicht geschrieben hat, jede Zeile, deren Eintrag (`path` oder `movedFrom`) nicht in sichtbaren Vault-Inhalt geht (`isVaultContentPath`): ein untergeschobenes
//   Manifest schreibt nie in den Konfigurationsordner, nach `.git` oder aus dem Vault hinaus. Gesperrte Pfade werden nicht einmal gelesen. Wer Konfigurationsdateien zurückholt (settings-assistant), prüft
//   selbst und nutzt nur den Dialog.
// - **Der bestätigte Plan bindet das Schreiben.** Manifest und Vorabstände werden einmal gelesen (`readCheckedRun`); Plan, Dialog und Schreiben benutzen genau diesen Stand (`checked`), ein Tausch bei offenem
//   Dialog (Sync, geteilter Vault) wirkt nicht. Geschrieben wird nur über genau dem Stand, den der Sicherungslauf gesehen hat (eine Änderung dazwischen bleibt stehen und steht in `failed`).
// - **Versiegelt (`seal`, `run-snapshot`):** Plan, Dialog, Sicherungslauf und Zurückholen lesen und schreiben versiegelt. Lässt sich der Lauf nicht öffnen, fragt der Dialog nur, ob er verworfen
//   werden soll (`status: "sealed"`); ohne `seal` wird nichts angeboten, er scheitert nur. Ein einzelner Vorabstand, der sich nicht öffnen lässt, steht als `missing` ohne Haken.
// - **Nur Text** (Ausnahmen: eine vom Lauf angelegte Binärdatei mit unverändertem Byte-Hash wird als Zeile angeboten und gelöscht, der Sicherungslauf sichert sie nicht; `bareBinaryMoves`: ein reines Verschieben nimmt eine Binärdatei mit, der Sicherungslauf hält dann nur den Zug fest). Liegt an einem Ort eines Eintrags eine Datei, deren Bytes kein UTF-8 sind, heißt die Zeile `not-text` und hat keinen Haken: sie wird weder gesichert noch überschrieben noch gelöscht.

import { ButtonComponent, Modal, Notice, Setting, type App } from "obsidian";
import { errorMessage } from "../kit/error-message";
import { noteName } from "../kit/rel-path";
import { confirmAction } from "./confirm";
import type { RunRestoreStep } from "../kit/run-manifest";
import { readCurrentText } from "./file-snapshot";
import { type CheckedRun, type RestoreRunResult, type RunSnapshotIo, type RunSnapshotOptions, RunLockedError, RunUnavailableError, SealedRunError, discardRun, isOwnBinaryDelete, readCheckedRun, restorePathRule, restoreRun, startRunSnapshot, vaultRunIo } from "./run-snapshot";
import { type RunRestoreRowState, type RunRestoreStrings, type RunRestoreStringsOverride, resolveRunRestoreStrings } from "./snapshot-strings";

export interface RunRestoreRow {
  path: string;
  decision: RunRestoreRowState;
  checked: boolean;
  /** Zusatz hinter dem Zustand, etwa „wird gelöscht“. */
  note?: string;
}

const SELECTABLE: readonly RunRestoreRowState[] = ["restore", "changed", "unverified", "gone"];
const selectable = (r: RunRestoreRow): boolean => SELECTABLE.includes(r.decision);

class RunRestoreModal extends Modal {
  private done: ((chosen: Set<string> | null) => void) | null;
  private applyBtn: ButtonComponent | null = null;
  private readonly rows: RunRestoreRow[];

  constructor(app: App, rows: readonly RunRestoreRow[], private readonly strings: RunRestoreStrings, done: (chosen: Set<string> | null) => void) {
    super(app);
    this.rows = rows.map((r) => ({ ...r, checked: r.checked && selectable(r) }));
    this.done = done;
  }

  private chosen(): Set<string> { return new Set(this.rows.filter((r) => r.checked).map((r) => r.path)); }

  private refresh(): void {
    const n = this.chosen().size;
    this.applyBtn?.setButtonText(this.strings.apply(n)).setDisabled(n === 0);
    // Gesperrt auch ohne Hauptknopf-Farbe: die Deckkraft allein (0.7) las sich im dunklen Thema wie ein aktiver Knopf.
    this.applyBtn?.buttonEl.toggleClass("mod-cta", n > 0);
  }

  onOpen(): void {
    this.modalEl.addClass("okit-titled-modal");
    this.titleEl.setText(this.strings.title);
    for (const r of this.rows) {
      const state = this.strings.state[r.decision];
      const setting = new Setting(this.contentEl).setName(r.path).setDesc(r.note === undefined ? state : `${state} · ${r.note}`);
      if (!selectable(r)) continue;
      setting.addToggle((toggle) => {
        toggle.setValue(r.checked).onChange((v) => { r.checked = v; this.refresh(); });
        toggle.toggleEl.setAttribute("aria-label", this.strings.select(r.path));
      });
    }
    const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(buttons).setButtonText(this.strings.cancel).onClick(() => { this.finish(null); });
    this.applyBtn = new ButtonComponent(buttons).setCta().onClick(() => { this.finish(this.chosen()); });
    this.refresh();
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }

  /** Callback VOR dem Auflösen nullen (Klick und nachlaufendes `onClose`). */
  private finish(result: Set<string> | null): void {
    if (!this.done) return;
    const cb = this.done;
    this.done = null;
    cb(result);
    this.close();
  }
}

/** Zeigt die Zeilen und liefert die angehakten Pfade; `null` heißt Abbruch. Die übergebenen Zeilen bleiben unverändert. */
export function openRunRestoreModal(app: App, rows: readonly RunRestoreRow[], opts: { strings?: RunRestoreStringsOverride } = {}): Promise<Set<string> | null> {
  return new Promise((resolve) => { new RunRestoreModal(app, rows, resolveRunRestoreStrings(opts.strings), resolve).open(); });
}

/** Liegt an einem der Pfade eine Datei, deren Bytes kein UTF-8 sind? */
async function anyBinary(app: App, paths: readonly string[]): Promise<boolean> {
  for (const path of paths) {
    const now = await readCurrentText(app, path);
    if (!now.ok && now.reason === "not-text") return true;
  }
  return false;
}

/** Die Zeilen eines Laufs in der Reihenfolge des Manifests. Nur Einträge, deren Pfade `allow` zulässt, werden gelesen und geplant; die übrigen stehen als `blocked` da. */
async function planRows(
  app: App, run: RunSnapshotOptions & { id: string }, checked: CheckedRun, allow: (path: string) => boolean, strings: RunRestoreStrings,
): Promise<{ rows: RunRestoreRow[]; steps: Map<string, RunRestoreStep> }> {
  const { manifest } = checked;
  const permitted = manifest.entries.filter((e) => allow(e.path) && (e.movedFrom === undefined || allow(e.movedFrom)));
  const plan = await restoreRun(app, { ...run, dryRun: true, only: permitted.map((e) => e.path), checked, allowPath: allow });
  const steps = new Map(plan.steps.map((s) => [s.path, s]));
  const linked = new Map((plan.linkerBlocked ?? []).map((b) => [b.path, b.linkers]));
  const rows: RunRestoreRow[] = [];
  for (const e of manifest.entries) {
    const step = steps.get(e.path);
    if (run.seal && e.saved !== null && !checked.saved.has(e.saved) && permitted.includes(e)) { rows.push({ path: e.path, decision: "missing", checked: false }); continue; }
    // Ein erlaubter Eintrag ohne Schritt ließ sich nicht lesen, etwa weil Obsidian die Notiz gerade lädt oder sichert.
    if (step === undefined) { rows.push({ path: e.path, decision: permitted.includes(e) ? "unreadable" : "blocked", checked: false }); continue; }
    const row = toRow(step, strings);
    if (row === null) continue;
    const linkers = linked.get(e.path);
    if (linkers !== undefined && selectable(row)) {
      rows.push({ path: row.path, decision: "linked", checked: false, note: linkers.length > 3 ? `${linkers.slice(0, 3).join(", ")} (+${linkers.length - 3})` : linkers.join(", ") });
      continue;
    }
    // Eine vom Lauf angelegte Binärdatei, deren Bytes unverändert sind, bleibt eine gewöhnliche Zeile (Byte-Hash als Nachweis, nichts zu sichern).
    const ownBinary = isOwnBinaryDelete(e, step);
    rows.push(selectable(row) && !ownBinary && !(run.bareBinaryMoves === true && onlyMoves(step)) && (await anyBinary(app, touched(step))) ? { path: row.path, decision: "not-text", checked: false } : row);
  }
  return { rows, steps };
}

/** Verschiebt der Schritt nur, ohne zu schreiben oder zu löschen? */
const onlyMoves = (step: RunRestoreStep): boolean => step.actions.every((a) => a.op === "move");

/** Die Züge der gewählten Schritte, die eine Binärdatei nur verschieben (`bareBinaryMoves`). Ihr Inhalt lässt sich nicht als Text sichern, ihr Zug schon. */
async function binaryMoves(app: App, steps: ReadonlyMap<string, RunRestoreStep>, picked: readonly string[]): Promise<Map<string, { from: string; to: string }>> {
  const out = new Map<string, { from: string; to: string }>();
  for (const entry of picked) {
    const step = steps.get(entry);
    const a = step?.actions[0];
    if (step && a?.op === "move" && onlyMoves(step) && (await anyBinary(app, [a.from]))) out.set(entry, { from: a.from, to: a.to });
  }
  return out;
}

/** Alle Pfade, die die Aktionen eines Schritts anfassen. */
function touched(step: RunRestoreStep): string[] {
  const out = new Set<string>([step.path]);
  for (const a of step.actions) {
    if (a.op === "move") { out.add(a.from); out.add(a.to); } else out.add(a.path);
  }
  return [...out];
}

function toRow(step: RunRestoreStep, strings: RunRestoreStrings): RunRestoreRow | null {
  if (step.decision === "done") return null;
  // Ein Schritt ohne Aktion (kein gesicherter Stand) ließe sich nicht zurückholen: ein Haken bewirkte nichts, die Zeile bekommt keinen.
  if (step.actions.length === 0 && SELECTABLE.includes(step.decision)) return { path: step.path, decision: "missing", checked: false };
  const row: RunRestoreRow = { path: step.path, decision: step.decision, checked: step.decision === "restore" };
  const move = step.actions.find((a) => a.op === "move");
  if (move?.op === "move") row.note = strings.movesBack(move.to);
  else if (step.actions.some((a) => a.op === "delete")) row.note = strings.deletes;
  return row;
}

export interface RunRestoreInteractiveOptions extends RunSnapshotOptions {
  /** `id` aus `listRuns`. */
  id: string;
  strings?: RunRestoreStringsOverride;
  /** Darf in `path` geschrieben werden? Vorgabe wie `restoreRun` (`restorePathRule`): bei einem Lauf dieser Sitzung alles, sonst nur sichtbarer Vault-Inhalt. */
  allowPath?: (path: string) => boolean;
  /** Ersetzt den Dialog (Tests). */
  confirm?: (rows: RunRestoreRow[]) => Promise<Set<string> | null>;
  /** Ersetzt die Frage „Lauf verwerfen?“ bei einem versiegelten Lauf, der sich nicht öffnen lässt (Tests). */
  confirmDiscard?: () => Promise<boolean>;
  /** Zeitpunkt des Sicherungslaufs. */
  now?: Date;
  /** `false`: keine eigene Meldung „n Datei(en) zurückgeholt“ nach dem Zurückholen (der Träger meldet das Ergebnis selbst, sonst stünden zwei Meldungen nacheinander). Vorgabe: Meldung. */
  notify?: boolean;
}

export type RunRestoreOutcome =
  | { status: "restored"; restored: string[]; refused: RestoreRunResult["refused"]; failed: RestoreRunResult["failed"]; skipped: string[]; safetyId: string }
  | { status: "nothing" }
  /** Nur mit versiegeltem Lauf: er lässt sich nicht öffnen; `discarded`, wenn der Nutzer ihn verworfen hat. */
  | { status: "sealed"; discarded: boolean }
  | { status: "cancelled" }
  | { status: "failed"; message: string };

/** Der ganze Weg vom Lauf bis zum Zurückholen mit Dialog; meldet das Ergebnis als Notice. Wirft nie. */
export async function restoreRunInteractive(app: App, o: RunRestoreInteractiveOptions): Promise<RunRestoreOutcome> {
  const strings = resolveRunRestoreStrings(o.strings);
  const fail = (error: unknown): RunRestoreOutcome => {
    // Versiegelt: eine fremde Meldung kann Pfade nennen.
    const message = o.seal && !(error instanceof SealedRunError) ? "sealed run: restoring failed" : errorMessage(error);
    // Nur gerade nicht zu lesen: Hinweis statt Fehlertext, nie ein Verwerfen.
    new Notice(error instanceof RunUnavailableError ? strings.sealedUnavailable : strings.failed(message));
    return { status: "failed", message };
  };
  const { strings: _strings, allowPath, confirm, confirmDiscard, now, id, notify, ...run } = o;
  const allow = restorePathRule(app, { pluginId: run.pluginId, id, allowPath });
  try {
    // Der hier gelesene Stand ist der geprüfte: Plan, Dialog und Schreiben benutzen genau ihn (`checked`).
    let checked: CheckedRun;
    try {
      checked = await readCheckedRun(app, { ...run, id, allow });
    } catch (error) {
      // Ohne `seal` ist nicht gesagt, dass der Lauf unlesbar ist (nur, dass dieser Aufrufer ihn nicht öffnen kann): dann kein Verwerfen.
      if (!(error instanceof RunLockedError) || run.seal === undefined) throw error;
      const ask = confirmDiscard ?? (() => confirmAction(app, { title: strings.sealedTitle, message: strings.sealedBody, confirmLabel: strings.sealedDiscard, cancelLabel: strings.cancel }));
      const discarded = await ask();
      if (discarded) await discardRun(app, { ...run, id });
      return { status: "sealed", discarded };
    }
    const { rows, steps } = await planRows(app, { ...run, id }, checked, allow, strings);
    if (rows.length === 0) { new Notice(strings.nothing); return { status: "nothing" }; }
    const chosen = await (confirm ?? ((r) => openRunRestoreModal(app, r, { strings: o.strings })))(rows);
    const picked = rows.filter((r) => selectable(r) && chosen?.has(r.path) === true);
    if (picked.length === 0) return { status: "cancelled" };
    const only = picked.map((r) => r.path);
    const pathsOf = (entry: string): string[] => { const step = steps.get(entry); return step ? touched(step) : []; };
    // Eine angelegte Binärdatei wird nicht gesichert (der Sicherungslauf könnte es nicht): sie geht in den Papierkorb, ihre Bytes hat `restoreRun` gerade am Hash geprüft.
    const ownBinary = new Set(only.filter((entry) => { const step = steps.get(entry); return step !== undefined && isOwnBinaryDelete(checked.manifest.entries.find((x) => x.path === entry), step); }));
    const io = run.io ?? vaultRunIo(app);
    const safety = await startRunSnapshot(app, { ...run, io, origin: `restore:${id}`, now, thin: false, holdBareMoves: run.bareBinaryMoves === true });
    const bare = run.bareBinaryMoves === true ? await binaryMoves(app, steps, only) : new Map<string, { from: string; to: string }>();
    await safety.capture([...new Set(only.filter((e) => !bare.has(e) && !ownBinary.has(e)).flatMap(pathsOf))]);
    for (const move of bare.values()) await safety.captureMove(move.from, move.to);
    const bytesAt = new Set([...bare.values()].map((m) => m.to));
    // Welche Pfade das Zurückholen wirklich anzufassen versucht hat: nur deren Stand gilt im Sicherungslauf als sein Ergebnis. Eine fremde Änderung an den übrigen bleibt als „geändert“ erkennbar.
    const tried = new Set<string>();
    const recording: RunSnapshotIo = {
      read: (path) => io.read(path),
      write: (path, text) => { tried.add(path); return io.write(path, text); },
      ...(io.create ? { // Erst nach dem Anlegen als angefasst zählen: scheitert es an einer fremden Datei, gehört deren Inhalt nicht dem Zurückholen (sonst räumte ein Zurückholen des Sicherungslaufs sie weg).
      create: async (path: string, text: string) => { await io.create?.(path, text); tried.add(path); } } : {}),
      remove: (path) => { tried.add(path); return io.remove(path); },
      rename: (from, to) => { tried.add(from); tried.add(to); return io.rename(from, to); },
    };
    const left = new Map<string, string | ArrayBuffer | null>();
    let result: RestoreRunResult;
    try {
      result = await restoreRun(app, {
        ...run, io: recording, id, only, force: picked.filter((r) => r.decision !== "restore").map((r) => r.path), stopOnError: true,
        checked, allowPath: allow, secured: safety.secured(),
      });
      for (const path of tried) {
        // Eine offene Notiz, die sich nicht sichern lässt, ist auch nicht zu lesen. Sie steht schon in `failed`; was zurückgeholt ist, wird trotzdem gemeldet, und der Sicherungslauf führt sie als unverändert.
        try { left.set(path, bytesAt.has(path) && (await app.vault.adapter.exists(path)) ? await app.vault.adapter.readBinary(path) : await io.read(path)); } catch { continue; }
      }
    } finally {
      // Der Sicherungslauf bekommt, was das Zurückholen hinterlassen hat; scheitert das, bleibt er ungeprüft und lässt sich mit Anhaken zurückholen.
      await safety.finish(left).catch(() => undefined);
    }
    if (notify !== false) {
      new Notice(strings.restored(result.restored.length, picked.length - result.restored.length));
      // Versiegelt: Namen stehen nur im Dialog.
      const kept = o.seal ? [] : result.refused.map((r) => noteName(r.path));
      if (kept.length > 0) new Notice(strings.changedMeanwhile(kept.slice(0, 3), Math.max(0, kept.length - 3)));
      const [why] = result.failed;
      if (why !== undefined) new Notice(strings.failed(why.message));
    }
    return { status: "restored", restored: result.restored, refused: result.refused, failed: result.failed, skipped: result.skipped, safetyId: safety.id };
  } catch (error) {
    return fail(error);
  }
}
