// vendored from obsidian-kit@0.171.2, src/obsidian/crew-handover.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Übergabe-Hülle zur Crews-API von vault-crews (Welle 40, kw40d; Spec vault-crews „Plugin-API für vault-crews“ 2026-11-14, Abschnitt Kit-Bausteine; Vertrag `pure/vault-crews-source`).
//
// Ein erzeugendes Plugin (image-to-markdown als erster Konsument, später jedes, das Notizen anlegt) übergibt eine frisch geschriebene Notiz an die Crew, die der Nutzer in seiner Einstellung gewählt
// hat (`crew-picker-setting`), und läuft in jedem Fall weiter: **die Übergabe ist Zugewinn, keine Kopplung** (Dach-AGENTS.md). Ohne gewählte Crew und ohne vault-crews tut die Hülle nichts und meldet
// es still; scheitert die Übergabe, meldet sie den Grund und wirft nie. Sie ruft `run`, wartet nicht auf das Ende (wer es braucht, hört über `readCrewsApi(app)?.wait/on` selbst) und fasst keinen
// Schreibbereich an: `run` nimmt nur Crew-Id, Pfade und Aufrufer, was die Crew schreiben darf, entscheidet allein vault-crews.
//
// Angleichung an die Nachbar-Hüllen (`pseudonymizer-call`, `filename-sanitizer`), jede Abweichung mit Grund:
// - **Schalter:** dort Aus / Wenn verfügbar / Verlangt, hier die gewählte Crew-Id (leer = aus). Ein Dreier-Schalter bräuchte einen Fall „Verlangt“, den es hier nicht gibt: eine fehlende Crew-Übergabe schadet
//   nichts, anders als ein Klartext, den der Nutzer geschützt glaubt. Der Rückfall ist deshalb wie beim `filename-sanitizer` das Weiterlaufen des Verbrauchers.
// - **Fehler sind Werte, die Hülle wirft nie** (ein Wurf der API und eine unlesbare Antwort werden `threw` und `failed`); die Plugin-API wird bei jedem Aufruf frisch gelesen (`readCrewsApi`), nichts gemerkt.
//   Ein Fehlercode einer späteren API-Version, den diese Hülle nicht kennt, ist `failed` (der Vertrag erlaubt neue Werte), nie ein stilles `handed: true`.
// - **Pakete:** `run` nimmt höchstens `CREWS_MAX_NOTES` (20) Pfade. Ein Vorgang des Verbrauchers („alle schreiben“) kann mehr Notizen anlegen; die Hülle teilt die Liste in Pakete und ruft `run` je Paket nacheinander,
//   statt jedem Verbraucher das Aufteilen zu überlassen. `ticket` ist das erste, `tickets` alle; bricht ein späteres Paket ab, bleibt `handed: true` (die ersten Pakete laufen), und `skipped` nennt Grund und die
//   nicht übergebenen Pfade. Doppelte und leere Pfade fallen vorher weg (der Vertrag lässt einen identischen wartenden Eintrag ohnehin nicht doppelt zu).
// - **Anzeige:** `crewHandoverNotice` liefert die Notice je Grund in EN oder DE (Vorgabe EN, `{ lang: "de" }`), `null` für die stillen Gründe `no-crew-chosen`, `no-plugin` und `no-notes`. Ein eingeschaltetes vault-crews, das auf eine lesbare Einstellungsdatei wartet, ist `waiting` und nicht still: die Crew ist gewählt, die Notiz bleibt liegen. Ein Verbraucher schreibt
//   keine eigenen Texte je Grund (so wie `pseudonymizer-call-strings`); die `message` einer API-Antwort steht daneben in `message`, wird aber nicht gezeigt, weil sie die Sprache des Plugins ist.

import { errorMessage } from "../kit/error-message";
import { CREWS_MAX_NOTES, VAULT_CREWS_PLUGIN_ID, type CrewsApiErrorCode } from "../kit/vault-crews-source";
import { readCrewsApi } from "./capability-apis";
import { pluginWaits } from "./plugin-api";

/** Warum nichts (oder nicht alles) übergeben wurde. `no-crew-chosen`, `no-plugin` und `no-notes` sind still; `waiting`: vault-crews ist eingeschaltet, kann aber seine Einstellungen nicht lesen; die Codes der API stehen unverändert da, `failed` ist ein unbekannter Code oder eine unlesbare Antwort, `threw` ein Wurf. */
export type HandOverReason = "no-crew-chosen" | "no-plugin" | "no-notes" | "waiting" | "failed" | "threw" | CrewsApiErrorCode;

export type HandOverOutcome =
  | {
      handed: true;
      /** Das Ticket des ersten Pakets. */
      ticket: string;
      /** Alle Tickets, in der Reihenfolge der Pakete. */
      tickets: string[];
      /** Gesetzt, wenn ein späteres Paket abgelehnt wurde: Grund und die Pfade, die nicht übergeben sind. */
      skipped?: { reason: HandOverReason; message?: string; notes: string[] };
    }
  | { handed: false; reason: HandOverReason; /** Die `message` der API, falls es eine gab (Sprache des Plugins). */ message?: string };

const KNOWN_CODES: readonly string[] = ["invalid-input", "unknown-crew", "crew-invalid", "notes-not-accepted", "notes-required", "queue-full", "unknown-ticket", "unloaded", "callback-failed"];

function apiErrorOf(x: unknown): { error: string; message?: string } | null {
  if (x === null || typeof x !== "object") return null;
  const e = (x as { error?: unknown }).error;
  if (typeof e !== "string") return null;
  const m = (x as { message?: unknown }).message;
  return typeof m === "string" ? { error: e, message: m } : { error: e };
}

function cleanNotes(notes: readonly unknown[] | null | undefined): string[] {
  const out: string[] = [];
  for (const n of notes ?? []) if (typeof n === "string" && n.trim() !== "" && !out.includes(n)) out.push(n);
  return out;
}

/** Übergibt `notes` (Vault-Pfade der Notizen, die der Aufrufer gerade angelegt oder überschrieben hat, nie die Quellnotiz) an die Crew `crewId` von vault-crews. Wirft nie.
 *  - `crewId` leer, `null` oder `undefined`: `no-crew-chosen`, ohne die API zu lesen (der Normalfall, solange der Nutzer nichts gewählt hat).
 *  - keine Pfade übrig: `no-notes`. vault-crews nicht geladen, nicht von dieser Form oder Version: `no-plugin`; eingeschaltet, aber im Warten auf seine Einstellungen (`pluginWaits`): `waiting`.
 *  - sonst `run` je Paket von höchstens `CREWS_MAX_NOTES` Pfaden; ein Fehlerwert beim ersten Paket ist `handed: false` mit dem Code der API, bei einem späteren `handed: true` mit `skipped`. */
export async function handOverToCrew(app: unknown, crewId: string | null | undefined, notes: readonly string[], opts: { caller: string }): Promise<HandOverOutcome> {
  const id = typeof crewId === "string" ? crewId.trim() : "";
  if (id === "") return { handed: false, reason: "no-crew-chosen" };
  const paths = cleanNotes(notes);
  if (paths.length === 0) return { handed: false, reason: "no-notes" };
  const tickets: string[] = [];
  let first: string | null = null;   // das erste Ticket (nicht `tickets[0]`: unter noUncheckedIndexedAccess `string | undefined`)
  let at = 0;
  try {
    const api = readCrewsApi(app);
    if (api === null) return { handed: false, reason: pluginWaits(app, VAULT_CREWS_PLUGIN_ID) ? "waiting" : "no-plugin" };
    for (; at < paths.length; at += CREWS_MAX_NOTES) {
      const chunk = paths.slice(at, at + CREWS_MAX_NOTES);
      const out: unknown = await api.run(id, { caller: opts.caller, notes: chunk });
      const err = apiErrorOf(out);
      const ticket = err === null && out !== null && typeof out === "object" ? (out as { ticket?: unknown }).ticket : undefined;
      if (err !== null || typeof ticket !== "string" || ticket === "") {
        const reason: HandOverReason = err !== null && KNOWN_CODES.includes(err.error) ? (err.error as CrewsApiErrorCode) : "failed";
        const message = err?.message;
        const rest = paths.slice(at);
        if (first === null) return message === undefined ? { handed: false, reason } : { handed: false, reason, message };
        return { handed: true, ticket: first, tickets, skipped: message === undefined ? { reason, notes: rest } : { reason, message, notes: rest } };
      }
      first ??= ticket;
      tickets.push(ticket);
    }
    return first === null ? { handed: false, reason: "failed" } : { handed: true, ticket: first, tickets };
  } catch (e) {
    // Ein Wurf trifft ein Paket; was davor angenommen wurde, läuft schon in vault-crews und darf nicht als „nicht übergeben“ gemeldet werden.
    const message = errorMessage(e);
    if (first === null) return { handed: false, reason: "threw", message };
    return { handed: true, ticket: first, tickets, skipped: { reason: "threw", message, notes: paths.slice(at) } };
  }
}

/** Die Notice-Texte je Grund. `lang` wählt die Fassung, einzelne Felder überlagern sie (Teil-Merge wie bei `LinkSettingsStringsOverride`). */
export interface CrewHandoverStrings {
  waiting: string;
  "invalid-input": string;
  "unknown-crew": string;
  "crew-invalid": string;
  "notes-not-accepted": string;
  "notes-required": string;
  "queue-full": string;
  "unknown-ticket": string;
  unloaded: string;
  "callback-failed": string;
  failed: string;
  threw: string;
  /** Zusatz hinter dem Text, wenn nur ein Teil der Pfade übergeben wurde (`skipped`); `n` ist die Zahl der nicht übergebenen Notizen. */
  skipped: (n: number) => string;
}
export interface CrewHandoverStringsOverride extends Partial<CrewHandoverStrings> { lang?: "en" | "de" }

export const CREW_HANDOVER_STRINGS_EN: CrewHandoverStrings = {
  waiting: "The notes were not handed over: vault-crews is turned on, but its settings file cannot be read.",
  "invalid-input": "The crew did not accept the notes.",
  "unknown-crew": "The chosen crew no longer exists. Choose another one in the settings.",
  "crew-invalid": "The chosen crew has an error in its file. Fix it in vault-crews or choose another one.",
  "notes-not-accepted": "The chosen crew does not take notes. Choose another one in the settings.",
  "notes-required": "The chosen crew expects notes, but none were handed over.",
  "queue-full": "Too many hand-overs are waiting for vault-crews. Try again later.",
  "unknown-ticket": "vault-crews does not know this hand-over.",
  unloaded: "vault-crews was switched off while the notes were handed over.",
  "callback-failed": "The crew run ended, but vault-crews could not report its result.",
  failed: "Handing the notes over to the crew failed.",
  threw: "Handing the notes over to the crew failed.",
  skipped: (n) => (n === 1 ? "1 note was not handed over." : `${n} notes were not handed over.`),
};

export const CREW_HANDOVER_STRINGS_DE: CrewHandoverStrings = {
  waiting: "Die Notizen wurden nicht übergeben: vault-crews ist eingeschaltet, seine Einstellungsdatei ist aber nicht lesbar.",
  "invalid-input": "Die Crew hat die Notizen nicht angenommen.",
  "unknown-crew": "Die gewählte Crew gibt es nicht mehr. Wähle in den Einstellungen eine andere.",
  "crew-invalid": "Die gewählte Crew hat einen Fehler in ihrer Datei. Behebe ihn in vault-crews oder wähle eine andere.",
  "notes-not-accepted": "Die gewählte Crew nimmt keine Notizen an. Wähle in den Einstellungen eine andere.",
  "notes-required": "Die gewählte Crew erwartet Notizen, es wurden aber keine übergeben.",
  "queue-full": "Zu viele Übergaben warten auf vault-crews. Versuche es später noch einmal.",
  "unknown-ticket": "vault-crews kennt diese Übergabe nicht.",
  unloaded: "vault-crews wurde während der Übergabe abgeschaltet.",
  "callback-failed": "Der Lauf der Crew ist beendet, vault-crews konnte sein Ergebnis aber nicht melden.",
  failed: "Die Übergabe der Notizen an die Crew ist fehlgeschlagen.",
  threw: "Die Übergabe der Notizen an die Crew ist fehlgeschlagen.",
  skipped: (n) => (n === 1 ? "1 Notiz wurde nicht übergeben." : `${n} Notizen wurden nicht übergeben.`),
};

/** Default der Sprache (EN ohne Angabe), Feld für Feld von `override` überlagert; ein ausdrückliches `undefined` überschreibt nichts. */
export function resolveCrewHandoverStrings(override?: CrewHandoverStringsOverride): CrewHandoverStrings {
  const base = override?.lang === "de" ? CREW_HANDOVER_STRINGS_DE : CREW_HANDOVER_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, ...fields } = override;
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<CrewHandoverStrings>) };
}

/** Der Text für eine Notice zu einem Ergebnis von `handOverToCrew`, oder `null`, wenn nichts zu zeigen ist: gelungen ohne Rest, und die stillen Gründe `no-crew-chosen`, `no-plugin`, `no-notes`.
 *  Die Meldung über das Ende des Laufs kommt von vault-crews selbst, der Verbraucher zeigt dazu nichts. */
export function crewHandoverNotice(outcome: HandOverOutcome, strings?: CrewHandoverStringsOverride): string | null {
  const t = resolveCrewHandoverStrings(strings);
  if (outcome.handed) {
    if (outcome.skipped === undefined) return null;
    const why = outcome.skipped.reason === "no-crew-chosen" || outcome.skipped.reason === "no-plugin" || outcome.skipped.reason === "no-notes" ? t.failed : t[outcome.skipped.reason];
    return `${why} ${t.skipped(outcome.skipped.notes.length)}`;
  }
  if (outcome.reason === "no-crew-chosen" || outcome.reason === "no-plugin" || outcome.reason === "no-notes") return null;
  return t[outcome.reason];
}
