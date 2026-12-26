// vendored from obsidian-kit@0.171.2, src/obsidian/change-review-strings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Texte (EN/DE) für „Änderungen prüfen“ (`change-review`): Dialog, Karten, Kommentar, Einstellungszeile und die Rückmeldung an die nächste Runde. Muster wie `redline-strings`:
 *  `strings: { lang: "de", title: "…" }` ist ein Teil-Merge über dem Default der Sprache; `kind`, `decided` und `feedback` werden je Eintrag zusammengeführt. */
import type { ChangeFeedbackLabels, ChangeKind, ChangeVerdict } from "../kit/change-review";

export interface ChangeReviewStrings {
  /** Titel des Dialogs. */
  title: string;
  /** Satz unter dem Titel; `label` benennt, was überschrieben wird. */
  intro: (label: string) => string;
  /** Autor in der Meta-Zeile der Karte. */
  author: string;
  /** Zeile des Ausgangstextes, in der die Änderung beginnt. */
  line: (n: number) => string;
  accept: string;
  reject: string;
  comment: string;
  acceptAll: string;
  rejectAll: string;
  /** Kopfzeile über den Karten. */
  summary: (total: number, rejected: number, commented: number) => string;
  empty: string;
  kind: Record<ChangeKind, string>;
  decided: Record<ChangeVerdict, string>;
  commentLabel: string;
  /** Ein Kommentar zum ganzen Abschnitt, gezeigt an dessen erster Wortkarte. */
  onSection: (text: string) => string;
  /** Ein Kommentar zu einer Wortänderung, gezeigt am zusammengefassten Abschnitt. */
  onWord: (text: string) => string;
  /** Knopf: den Abschnitt Wort für Wort entscheiden. */
  split: (words: number) => string;
  /** Knopf: die Wortkarten wieder zu einem Abschnitt zusammenfassen. */
  merge: string;
  /** Hinweis, wenn der Vergleich wegen der Größe grob ist. */
  coarse: string;
  commentTitle: string;
  commentHint: string;
  commentPlaceholder: string;
  commentOk: string;
  commentCancel: string;
  /** Hauptknopf: so viele der Karten werden geschrieben. */
  apply: (accepted: number, total: number) => string;
  /** Hauptknopf, wenn das Ergebnis dem jetzigen Text gleicht (gesperrt). */
  applyNothing: string;
  /** Derselbe Fall mit `allowUnchanged`: der Knopf bleibt frei. */
  applyUnchanged: string;
  revise: string;
  cancel: string;
  /** Die Stellung „In der Notiz“ hat noch keinen Schreibweg: es wird hier geprüft. */
  inNoteUnavailable: string;
  /** Der Schreibweg „In der Notiz“ lehnt ab; `reason` sagt warum. */
  inNoteFallback: (reason: string) => string;
  settingName: string;
  settingDesc: string;
  /** Zusatz zur Beschreibung, solange „In der Notiz“ noch nicht gebaut ist. */
  settingInNoteMissing: string;
  modeBeforeWrite: string;
  modeInNote: string;
  feedback: ChangeFeedbackLabels;
}

export type ChangeReviewStringsOverride = Partial<Omit<ChangeReviewStrings, "kind" | "decided" | "feedback">> & {
  lang?: "en" | "de";
  kind?: Partial<ChangeReviewStrings["kind"]>;
  decided?: Partial<ChangeReviewStrings["decided"]>;
  feedback?: Partial<ChangeFeedbackLabels>;
};

const plural = (n: number, one: string, many: string): string => `${String(n)} ${n === 1 ? one : many}`;

export const CHANGE_REVIEW_STRINGS_EN: ChangeReviewStrings = {
  title: "Review changes",
  intro: (label) => `Proposal for ${label}. Nothing is written until you apply it.`,
  author: "Proposal",
  line: (n) => `line ${String(n)}`,
  accept: "Accept",
  reject: "Reject",
  comment: "Comment",
  acceptAll: "Accept all",
  rejectAll: "Reject all",
  summary: (total, rejected, commented) => [plural(total, "change", "changes"), ...(rejected > 0 ? [`${String(rejected)} rejected`] : []), ...(commented > 0 ? [`${String(commented)} commented`] : [])].join(" · "),
  empty: "No changes.",
  kind: { insertion: "Insertion", deletion: "Deletion", substitution: "Replacement" },
  decided: { accepted: "Accepted", rejected: "Rejected" },
  commentLabel: "Comment",
  onSection: (text) => `on the whole section: ${text}`,
  onWord: (text) => `on one word in it: ${text}`,
  split: (words) => `Word by word (${String(words)})`,
  merge: "As one section",
  coarse: "Long text: compared coarsely.",
  commentTitle: "Comment on this change",
  commentHint: "Goes back to the model with the next round. Leave empty to remove it.",
  commentPlaceholder: "What should be different?",
  commentOk: "Save comment",
  commentCancel: "Cancel",
  apply: (accepted, total) => (accepted === total ? "Apply all" : `Apply ${String(accepted)} of ${String(total)}`),
  applyNothing: "Nothing to apply",
  applyUnchanged: "Keep the current text",
  revise: "Don't write, revise",
  cancel: "Cancel",
  inNoteUnavailable: "Reviewing in the note is not available yet; review here before writing.",
  inNoteFallback: (reason) => `Can't review this in the note (${reason}); review here before writing.`,
  settingName: "Review changes",
  settingDesc: "Before writing: accept, reject or comment on each change first. In the note: write the changes into the note as marks and decide there.",
  settingInNoteMissing: "Reviewing in the note is not available yet; until then you review before writing.",
  modeBeforeWrite: "Before writing",
  modeInNote: "In the note",
  feedback: {
    heading: "Feedback on the last proposal:",
    accepted: "accepted",
    rejected: "rejected",
    partial: "partly accepted",
    insertion: (text) => `new text “${text}”`,
    deletion: (text) => `deleting “${text}”`,
    substitution: (before, after) => `“${before}” → “${after}”`,
    comment: "comment",
  },
};

export const CHANGE_REVIEW_STRINGS_DE: ChangeReviewStrings = {
  title: "Änderungen prüfen",
  intro: (label) => `Vorschlag für ${label}. Geschrieben wird erst beim Übernehmen.`,
  author: "Vorschlag",
  line: (n) => `Zeile ${String(n)}`,
  accept: "Annehmen",
  reject: "Ablehnen",
  comment: "Kommentar",
  acceptAll: "Alle annehmen",
  rejectAll: "Alle ablehnen",
  summary: (total, rejected, commented) => [plural(total, "Änderung", "Änderungen"), ...(rejected > 0 ? [`${String(rejected)} abgelehnt`] : []), ...(commented > 0 ? [`${String(commented)} kommentiert`] : [])].join(" · "),
  empty: "Keine Änderungen.",
  kind: { insertion: "Einfügung", deletion: "Löschung", substitution: "Ersetzung" },
  decided: { accepted: "Angenommen", rejected: "Abgelehnt" },
  commentLabel: "Kommentar",
  onSection: (text) => `zum ganzen Abschnitt: ${text}`,
  onWord: (text) => `zu einem Wort darin: ${text}`,
  split: (words) => `Wort für Wort (${String(words)})`,
  merge: "Als ein Abschnitt",
  coarse: "Langer Text: grob verglichen.",
  commentTitle: "Kommentar zu dieser Änderung",
  commentHint: "Geht mit der nächsten Runde an das Modell. Leer lassen entfernt ihn.",
  commentPlaceholder: "Was soll anders sein?",
  commentOk: "Kommentar speichern",
  commentCancel: "Abbrechen",
  apply: (accepted, total) => (accepted === total ? "Alles übernehmen" : `${String(accepted)} von ${String(total)} übernehmen`),
  applyNothing: "Nichts zu übernehmen",
  applyUnchanged: "Jetzigen Text behalten",
  revise: "Nicht schreiben, nachschärfen",
  cancel: "Abbrechen",
  inNoteUnavailable: "„In der Notiz prüfen“ gibt es noch nicht; du prüfst hier vor dem Schreiben.",
  inNoteFallback: (reason) => `In der Notiz geht das hier nicht (${reason}); du prüfst vor dem Schreiben.`,
  settingName: "Änderungen prüfen",
  settingDesc: "Vor dem Schreiben: jede Änderung zuerst annehmen, ablehnen oder kommentieren. In der Notiz: die Änderungen als Markierungen in die Notiz schreiben und dort entscheiden.",
  settingInNoteMissing: "„In der Notiz“ gibt es noch nicht; bis dahin wird vor dem Schreiben geprüft.",
  modeBeforeWrite: "Vor dem Schreiben",
  modeInNote: "In der Notiz",
  feedback: {
    heading: "Rückmeldung zum letzten Vorschlag:",
    accepted: "angenommen",
    rejected: "abgelehnt",
    partial: "teilweise angenommen",
    insertion: (text) => `neuer Text „${text}“`,
    deletion: (text) => `Löschen von „${text}“`,
    substitution: (before, after) => `„${before}“ → „${after}“`,
    comment: "Kommentar",
  },
};

export function resolveChangeReviewStrings(override?: ChangeReviewStringsOverride): ChangeReviewStrings {
  const base = override?.lang === "de" ? CHANGE_REVIEW_STRINGS_DE : CHANGE_REVIEW_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, kind, decided, feedback, ...rest } = override;
  return { ...base, ...rest, kind: { ...base.kind, ...kind }, decided: { ...base.decided, ...decided }, feedback: { ...base.feedback, ...feedback } };
}
