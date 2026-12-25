// vendored from obsidian-kit@0.171.1, src/obsidian/change-review.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// „Änderungen prüfen“ vor dem Schreiben (Welle 42, K-B, Design Runde A, F4 und F5). Ein Modell schlägt Text vor; bevor er etwas überschreibt, nimmt der Nutzer jede Änderung an, lehnt sie ab
// oder kommentiert sie, und abgelehnte Änderungen und Kommentare gehen als Rückmeldung in die nächste Runde. Herkunft: svg-studio `src/obsidian/panel/review.ts` (bestes Exemplar für „kommentieren,
// damit das Modell nachschärft“: Vorgabe angenommen, Kommentar je Eintrag, Rückmeldung nur für Abgelehntes und Kommentiertes) auf dem Kit-Baustein `review-list`; Rechnen in code-kit `change-review`
// (Abschnitte aus `groupHunks`, Wortänderungen aus `diffWords`, Übernahme über `applySelection`/`applyWordChanges`).
//
// - **Eine Karte je Abschnitt** (Block geänderter Zeilen). Ein Markdown-Absatz ist eine Zeile: hat ein Abschnitt zwei oder mehr Wortänderungen, teilt „Wort für Wort“ ihn in eine Karte je Änderung,
//   „Als ein Abschnitt“ fasst sie wieder zusammen. **Aufteilen und Zusammenfassen ändern das Ergebnis nie:** zusammengefasst wird nur, solange alle Wortkarten gleich entschieden sind (der Abschnitt
//   übernimmt dieses Urteil); bei gemischten fehlt der Knopf, sonst würde eine abgelehnte Stelle unter einer Karte „angenommen“ doch geschrieben. Kommentare bleiben in beide Richtungen.
// - **Vorgabe angenommen** (wie svg-studio): „Übernehmen“ ohne Änderung an den Karten schreibt den ganzen Vorschlag.
// - **Drei Ausgänge:** `apply` (das Ergebnis wird geschrieben), `revise` (nichts schreiben, die Rückmeldung steuert die nächste Runde), `cancel` (nichts schreiben; auch Escape und Schließen).
//   Die Rückmeldung kommt bei allen drei zurück. Der Haken (`createChangeReviewHook`) merkt sich die Entscheidungen zum letzten Vorschlag und zeigt sie beim nächsten gleichen wieder, auch nach
//   „Übernehmen“: ob das Schreiben danach gelang, erfährt er nicht (nach einem gelungenen ist der alte Text ein anderer, der Vorschlag also nicht mehr der gleiche).
// - **Zwei Stellungen** (`ChangeReviewMode`, Einstellungszeile „Änderungen prüfen“, Vorgabe „Vor dem Schreiben“). „In der Notiz“ hat noch keinen Schreibweg (K-C): der Haken nimmt ihn über
//   `inNote` entgegen; fehlt er oder lehnt er ab (`fallback`), wird vor dem Schreiben geprüft, mit Hinweis. Still geschrieben wird in keiner Stellung.
// - **Geschrieben wird hier nichts.** Das tut der Aufrufer (`acceptPanel`), mit dem Schnappschuss davor.

import { ButtonComponent, Modal, Setting, type App, type SettingDefinitionRender } from "obsidian";
import {
  changeFeedback, changeResult, changeUnits, commentUnit, compareTexts, decideAll, decideUnit, formatChangeFeedback, initialDecisions, splitSection,
  type ChangeDecisions, type ChangeFeedback, type ChangeReviewHook, type ChangeReviewRequest, type ChangeReviewVerdict, type ChangeSet, type ChangeUnit, type ChangeVerdict,
} from "../kit/change-review";
import { resolveChangeReviewStrings, type ChangeReviewStrings, type ChangeReviewStringsOverride } from "./change-review-strings";
import { promptText } from "./prompt-text";
import { buildReviewList, type ReviewChange, type ReviewListStrings } from "./review-list";
import { buildSegmentedControl } from "./segmented-control";

export type { ChangeFeedback, ChangeReviewHook, ChangeReviewRequest, ChangeReviewVerdict } from "../kit/change-review";

/* ── Stellung ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Wo geprüft wird: vor dem Schreiben im Dialog, oder als Markierungen in der Notiz (K-C). */
export type ChangeReviewMode = "before-write" | "in-note";

/** F5: ohne bewusste Wahl landen keine Marken in Notizen. */
export const CHANGE_REVIEW_DEFAULT: ChangeReviewMode = "before-write";

/** Der Wert einer gespeicherten Stellung; alles andere fällt auf die Vorgabe. */
export function changeReviewMode(raw: unknown): ChangeReviewMode {
  return raw === "in-note" ? "in-note" : CHANGE_REVIEW_DEFAULT;
}

/** Die Rückmeldung als Textblock für die nächste Anweisung ans Modell; leer ohne Einträge. */
export function changeFeedbackText(feedback: readonly ChangeFeedback[], strings?: ChangeReviewStringsOverride): string {
  return formatChangeFeedback(feedback, resolveChangeReviewStrings(strings).feedback);
}

/* ── Karten ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ChangeReviewOptions {
  app: App;
  /** Der Text, der überschrieben würde. */
  before: string;
  /** Der Vorschlag. */
  after: string;
  strings?: ChangeReviewStringsOverride;
  /** Entscheidungen einer früheren Prüfung desselben Vorschlags; passen sie nicht zum Vergleich, gelten die Vorgaben. */
  initial?: ChangeDecisions;
  /** Der schon gerechnete Vergleich derselben Texte (spart die zweite Rechnung); passt er nicht zu `before`/`after`, wird neu verglichen. */
  set?: ChangeSet;
  /** Nach jeder Änderung einer Entscheidung (nicht beim Bau). */
  onChange?: () => void;
  /** Fragt den Kommentar (Vorgabe: `promptText`, mehrzeilig; leer entfernt ihn). `null`: Abbruch. */
  askComment?: (initial: string) => Promise<string | null>;
}

export interface ChangeReview {
  readonly rootEl: HTMLElement;
  readonly set: ChangeSet;
  decisions(): ChangeDecisions;
  /** Der Text nach den Entscheidungen. */
  result(): string;
  feedback(): ChangeFeedback[];
  counts(): { total: number; accepted: number; rejected: number; commented: number };
}

const countsOf = (units: readonly ChangeUnit[]): { total: number; accepted: number; rejected: number; commented: number } => {
  const rejected = units.filter((u) => u.verdict === "rejected").length;
  return { total: units.length, accepted: units.length - rejected, rejected, commented: units.filter((u) => u.comments.length > 0).length };
};

function listStrings(s: ChangeReviewStrings, counts: () => ReturnType<typeof countsOf>): ReviewListStrings {
  return {
    accept: s.accept, reject: s.reject, comment: s.comment, acceptAll: s.acceptAll, rejectAll: s.rejectAll,
    // Kommentarkarten und „veraltet“ gibt es hier nicht.
    reply: "", resolve: "", reopen: "", stale: "", orphan: "",
    openCount: () => { const c = counts(); return s.summary(c.total, c.rejected, c.commented); },
    empty: s.empty, kind: s.kind, decided: s.decided, commentLabel: s.commentLabel,
  };
}

/** Das gemeinsame Urteil aller Wortänderungen eines Abschnitts, `null` bei gemischten. */
function uniformWords(d: ChangeDecisions, section: number): ChangeVerdict | null {
  const words = d.sections[section]?.words ?? [];
  const first = words[0]?.verdict ?? null;
  return words.every((w) => w.verdict === first) ? first : null;
}

function cardOf(unit: ChangeUnit, set: ChangeSet, d: ChangeDecisions, s: ChangeReviewStrings): ReviewChange {
  const words = set.sections[unit.ref.section]?.words.length ?? 0;
  const merge = unit.ref.word === 0 && uniformWords(d, unit.ref.section) !== null ? { label: s.merge, pressed: true } : undefined;
  const more = unit.split ? merge : unit.splittable ? { label: s.split(words), pressed: false } : undefined;
  return {
    kind: "change", id: unit.id, author: s.author, when: s.line(unit.line), changeKind: unit.kind, segments: unit.segments, decision: unit.verdict,
    comments: unit.comments.map((c) => (c.scope === "section" ? s.onSection(c.text) : c.scope === "word" ? s.onWord(c.text) : c.text)),
    ...(more === undefined ? {} : { more }),
  };
}

/* Fokus über das Neuzeichnen hinweg: Karte (`data-id`) und Knopf (erste `okit-review-*`-Klasse). */
interface FocusKey { id: string | null; cls: string }

const ownClass = (el: Element): string | undefined => String(el.className).split(/\s+/).find((c) => c.startsWith("okit-review-"));

function descendants(el: Element, out: Element[] = []): Element[] {
  for (const c of Array.from(el.children)) { out.push(c); descendants(c, out); }
  return out;
}

function focusKey(list: HTMLElement): FocusKey | null {
  const active = (list.ownerDocument as Document | undefined)?.activeElement ?? null;
  if (active === null || !descendants(list).includes(active)) return null;
  const cls = ownClass(active);
  if (cls === undefined) return null;
  let id: string | null = null;
  for (let n: Element | null = active; n !== null && n !== list; n = n.parentElement) { id = n.getAttribute("data-id"); if (id !== null) break; }
  return { id, cls };
}

function restoreFocus(list: HTMLElement, key: FocusKey | null): void {
  if (key === null) return;
  const all = descendants(list);
  // Nach „Wort für Wort“ und zurück heißt die Karte anders (`s0` ↔ `s0.w0`): dann die erste Karte desselben Abschnitts.
  const section = key.id?.split(".")[0];
  const card = key.id === null ? list : (all.find((e) => e.getAttribute("data-id") === key.id) ?? all.find((e) => e.getAttribute("data-id")?.split(".")[0] === section));
  if (card === undefined) return;
  const button = descendants(card).find((e) => ownClass(e) === key.cls) as HTMLElement | undefined;
  button?.focus();
}

/** Baut die Karten in `parent`. Der Zustand liegt im Baustein; jede Entscheidung zeichnet die Liste neu und meldet `onChange`. */
export function buildChangeReview(parent: HTMLElement, opts: ChangeReviewOptions): ChangeReview {
  const s = resolveChangeReviewStrings(opts.strings);
  const set = opts.set?.before === opts.before && opts.set.after === opts.after ? opts.set : compareTexts(opts.before, opts.after);
  let d: ChangeDecisions = initialDecisions(set);
  if (opts.initial !== undefined) {
    try { changeResult(set, opts.initial); d = opts.initial; } catch { /* Entscheidungen eines anderen Vorschlags */ }
  }
  const ask = opts.askComment ?? ((initial: string) => promptText(opts.app, {
    title: s.commentTitle, message: s.commentHint, placeholder: s.commentPlaceholder, initial, okLabel: s.commentOk, cancelLabel: s.commentCancel, multiline: true, allowEmpty: true,
  }));

  const rootEl = parent.createDiv({ cls: "okit-change-review" });
  if (!set.exact) rootEl.createDiv({ cls: "okit-change-review-coarse", text: s.coarse });
  let list: HTMLElement | null = null;

  const units = (): ChangeUnit[] => changeUnits(set, d);
  const strings = listStrings(s, () => countsOf(units()));

  function render(focus?: FocusKey): void {
    const old = list;
    const key = focus ?? (old === null ? null : focusKey(old));
    list = buildReviewList(rootEl, {
      items: units().map((u) => cardOf(u, set, d, s)),
      strings,
      jumps: false,
      onAction: (action, id) => {
        const unit = units().find((u) => u.id === id);
        if (unit === undefined) return;
        if (action === "accept" || action === "reject") { update(decideUnit(d, unit.ref, action === "accept" ? "accepted" : "rejected")); return; }
        if (action !== "comment") return;
        return ask(unit.comment).then((text) => {
          if (text !== null) update(commentUnit(d, unit.ref, text), { id, cls: "okit-review-comment" });
        });
      },
      onBulk: (action) => { update(decideAll(d, action === "accept-all" ? "accepted" : "rejected")); },
      onMore: (id) => {
        const unit = units().find((u) => u.id === id);
        if (unit === undefined) return;
        const section = unit.ref.section;
        if (!unit.split) { update(splitSection(d, section, true)); return; }
        const verdict = uniformWords(d, section);
        if (verdict !== null) update(decideUnit(splitSection(d, section, false), { section }, verdict));
      },
    });
    if (old !== null) rootEl.removeChild(old);
    restoreFocus(list, key);
  }

  function update(next: ChangeDecisions, focus?: FocusKey): void {
    d = next;
    render(focus);
    opts.onChange?.();
  }

  render();
  return {
    rootEl,
    set,
    decisions: () => d,
    result: () => changeResult(set, d),
    feedback: () => changeFeedback(set, d),
    counts: () => countsOf(units()),
  };
}

/* ── Dialog ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ChangeReviewDialogOptions extends Omit<ChangeReviewOptions, "onChange"> {
  /** Was überschrieben würde (Dateiname, Blockbeschriftung). */
  label: string;
  /** Darf das Ergebnis geschrieben werden? Eine Meldung hält den Dialog beim Übernehmen offen. */
  check?: (text: string) => string | null;
  /** Hinweis über den Karten (etwa warum nicht in der Notiz geprüft wird). */
  notice?: string;
  /** `true`: der Hauptknopf bleibt auch frei, wenn alles abgelehnt ist, und liefert `apply` mit dem jetzigen Text. Für einen Aufrufer, der sich „geprüft, mein Text bleibt“ merkt: ohne diesen Ausgang
   *  bliebe nur `cancel`, und dieselbe Prüfung käme jedes Mal wieder. */
  allowUnchanged?: boolean;
  /** `false`: ohne den Knopf „nachschärfen“. */
  revise?: boolean;
  /** Stopp oder Entladen: der Dialog schließt und liefert `cancel`; ein schon abgebrochenes Signal öffnet ihn gar nicht. */
  signal?: AbortSignal;
}

export interface ChangeReviewDialogResult {
  action: "apply" | "revise" | "cancel";
  /** Der Text nach den Entscheidungen (geschrieben werden soll er nur bei `apply`). */
  text: string;
  feedback: ChangeFeedback[];
  decisions: ChangeDecisions;
}

class ChangeReviewModal extends Modal {
  private done: ((r: ChangeReviewDialogResult) => void) | null;
  private review: ChangeReview | null = null;

  constructor(private readonly opts: ChangeReviewDialogOptions, done: (r: ChangeReviewDialogResult) => void, private readonly failed: (error: unknown) => void) {
    super(opts.app);
    this.done = done;
  }

  /** Scheitert der Aufbau, lehnt das Promise ab: ein Wurf, den der Wirt nur protokolliert, ließe den Aufrufer sonst für immer warten. */
  onOpen(): void {
    try {
      this.build();
    } catch (error) {
      this.done = null;
      this.close();
      this.failed(error);
    }
  }

  private build(): void {
    const o = this.opts;
    const s = resolveChangeReviewStrings(o.strings);
    this.modalEl.addClass("okit-change-review-modal");
    this.modalEl.addClass("okit-titled-modal");
    this.titleEl.setText(s.title);
    this.contentEl.createDiv({ cls: "okit-change-review-intro", text: s.intro(o.label) });
    if (o.notice !== undefined) this.contentEl.createDiv({ cls: "okit-change-review-notice", text: o.notice, attr: { role: "note" } });
    const scroll = this.contentEl.createDiv({ cls: "okit-change-review-scroll" });
    const review = buildChangeReview(scroll, { ...o, onChange: () => { status.setText(""); refresh(); } });
    this.review = review;
    const status = this.contentEl.createDiv({ cls: "okit-change-review-status", attr: { "aria-live": "polite" } });
    const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(buttons).setButtonText(s.cancel).onClick(() => { this.finish("cancel"); });
    const revise = o.revise === false ? null : new ButtonComponent(buttons).setButtonText(s.revise).onClick(() => { if (review.feedback().length > 0) this.finish("revise"); });
    const apply = new ButtonComponent(buttons).setCta().onClick(() => {
      const text = review.result();
      if (text === o.before && o.allowUnchanged !== true) return;
      const problem = o.check?.(text) ?? null;
      if (problem !== null) { status.setText(problem); return; }
      this.finish("apply");
    });
    const refresh = (): void => {
      const c = review.counts();
      const nothing = review.result() === o.before;
      const keeps = nothing && o.allowUnchanged === true;
      apply.setButtonText(keeps ? s.applyUnchanged : nothing ? s.applyNothing : s.apply(c.accepted, c.total)).setDisabled(nothing && !keeps);
      revise?.setDisabled(review.feedback().length === 0);
    };
    refresh();
  }

  onClose(): void {
    this.finish("cancel");
    this.contentEl.empty();
  }

  /** Von außen beenden (`signal`): wie Escape. */
  abort(): void {
    this.finish("cancel");
  }

  /** Callback VOR dem Auflösen nullen (Klick und nachlaufendes `onClose`). */
  private finish(action: ChangeReviewDialogResult["action"]): void {
    if (this.done === null || this.review === null) return;
    const cb = this.done;
    this.done = null;
    cb({ action, text: this.review.result(), feedback: this.review.feedback(), decisions: this.review.decisions() });
    this.close();
  }
}

/** Der Dialog „Änderungen prüfen“. Escape und Schließen heißen `cancel`; lässt er sich nicht bauen, lehnt das Promise ab. */
export function openChangeReview(opts: ChangeReviewDialogOptions): Promise<ChangeReviewDialogResult> {
  return new Promise((resolve, reject) => {
    const { signal } = opts;
    const aborted = (): ChangeReviewDialogResult => ({ action: "cancel", text: opts.before, feedback: [], decisions: { sections: [] } });
    if (signal?.aborted) { resolve(aborted()); return; }
    const done = (result: ChangeReviewDialogResult): void => { signal?.removeEventListener("abort", stop); resolve(result); };
    const modal = new ChangeReviewModal(opts, done, reject);
    const stop = (): void => modal.abort();
    signal?.addEventListener("abort", stop, { once: true });
    modal.open();
  });
}

/* ── Haken ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Der Schreibweg „In der Notiz prüfen“ (K-C): er liefert, was zu schreiben ist (`apply` mit dem Text samt Marken, geschrieben wird er vom Aufrufer mit Schnappschuss davor), bricht ab, oder
 *  lehnt ab (`fallback`, etwa Codeblock oder Tabelle) und lässt vor dem Schreiben prüfen. */
export type InNoteReview = (request: ChangeReviewRequest) => Promise<ChangeReviewVerdict | { action: "fallback"; reason: string }>;

export interface ChangeReviewHookOptions {
  /** Die gespeicherte Stellung, zur Zeit des Schreibens gelesen. */
  mode: () => ChangeReviewMode;
  strings?: ChangeReviewStringsOverride;
  inNote?: InNoteReview;
  /** Ersetzt den Dialog (Tests). */
  open?: (opts: ChangeReviewDialogOptions) => Promise<ChangeReviewDialogResult>;
}

/** Der Haken für `AcceptSpec.review`: prüft jeden Vorschlag, bevor er etwas überschreibt. Einmal je Fenster bauen, damit die Entscheidungen zum selben Vorschlag beim nächsten Mal wieder dastehen. */
export function createChangeReviewHook(app: App, opts: ChangeReviewHookOptions): ChangeReviewHook {
  let memory: { key: string; decisions: ChangeDecisions } | null = null;
  return async (request) => {
    // Nur Zeilenenden verschieden: es gibt nichts zu entscheiden.
    const set = compareTexts(request.before, request.after);
    if (set.sections.length === 0) return { action: "apply", text: request.after, feedback: [] };
    const s = resolveChangeReviewStrings(opts.strings);
    let notice: string | undefined;
    if (opts.mode() === "in-note") {
      if (opts.inNote === undefined) notice = s.inNoteUnavailable;
      else {
        const verdict = await opts.inNote(request);
        if (verdict.action !== "fallback") return verdict;
        notice = s.inNoteFallback(verdict.reason);
      }
    }
    const key = JSON.stringify([request.path, request.before, request.after]);
    const r = await (opts.open ?? openChangeReview)({
      app, before: request.before, after: request.after, set, label: request.label, check: (text) => request.check(text),
      ...(opts.strings === undefined ? {} : { strings: opts.strings }),
      ...(memory?.key === key ? { initial: memory.decisions } : {}),
      ...(notice === undefined ? {} : { notice }),
    });
    memory = { key, decisions: r.decisions };
    return r.action === "apply" ? { action: "apply", text: r.text, feedback: r.feedback } : { action: r.action, feedback: r.feedback };
  };
}

/** Der wählbare Prüfschritt eines Fensters: Haken zum Schreiben und Rückmeldeblock in einer Sprache. */
export interface ChangeReviewStepParts {
  hook: ChangeReviewHook;
  feedbackText(feedback: readonly ChangeFeedback[]): string;
}

/** Vom Träger gebaut (`changeReviewStep`), vom Fensterrahmen je Fenster gerufen. */
export type ChangeReviewStep = (app: App, lang: "en" | "de") => ChangeReviewStepParts;

/** Für `deps.changeReview` des `prompt-panel`: der Rahmen importiert von hier nur Typen, ins Bundle kommt der Prüfschritt nur beim Träger, der ihn wählt. */
export function changeReviewStep(options: ChangeReviewHookOptions): ChangeReviewStep {
  return (app, lang) => {
    const strings = { lang, ...options.strings };
    return { hook: createChangeReviewHook(app, { ...options, strings }), feedbackText: (feedback) => changeFeedbackText(feedback, strings) };
  };
}

/* ── Einstellungszeile ──────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ChangeReviewSettingOptions {
  /** Die gespeicherte Stellung. Als Funktion wird sie bei jedem Zeichnen neu gelesen. */
  value: ChangeReviewMode | (() => ChangeReviewMode);
  /** Speichern; lehnt es ab, springt der Schalter zurück. */
  onChange: (mode: ChangeReviewMode) => void | Promise<void>;
  strings?: ChangeReviewStringsOverride;
  /** `true`, sobald der Aufrufer „In der Notiz“ wirklich anbietet (`inNote`); sonst sagt die Beschreibung, dass es das noch nicht gibt. */
  inNoteAvailable?: boolean;
}

const settingDesc = (s: ChangeReviewStrings, o: ChangeReviewSettingOptions): string => (o.inNoteAvailable === true ? s.settingDesc : `${s.settingDesc} ${s.settingInNoteMissing}`);

function applySegment(setting: Setting, s: ChangeReviewStrings, o: ChangeReviewSettingOptions): Setting {
  setting.setName(s.settingName).setDesc(settingDesc(s, o));
  const stored = typeof o.value === "function" ? o.value() : o.value;
  let current = stored;
  const control = buildSegmentedControl<ChangeReviewMode>(setting.controlEl, {
    options: [{ value: "before-write", label: s.modeBeforeWrite }, { value: "in-note", label: s.modeInNote }],
    value: stored,
    ariaLabel: s.settingName,
    onChange: (mode) => {
      const previous = current;
      current = mode;
      void Promise.resolve().then(() => o.onChange(mode)).catch(() => { current = previous; control.setValue(previous); });
    },
  });
  return setting;
}

/** Die Zeile „Änderungen prüfen“ (Segment-Schalter, UI-STANDARD §8). Dazu `SEGMENTED_CONTROL_CSS` in die `styles.css`. */
export function buildChangeReviewSetting(containerEl: HTMLElement, opts: ChangeReviewSettingOptions): Setting {
  return applySegment(new Setting(containerEl), resolveChangeReviewStrings(opts.strings), opts);
}

/** Dieselbe Zeile als deklarative Definition (Render-Hatch) für Tabs mit `getSettingDefinitions()`; Name und Beschreibung stehen auch an der Definition (Suche).
 *  `value` ist hier eine Funktion: Obsidian zeichnet aus derselben Definition erneut, ein mitgegebener Wert bliebe der von vor dem letzten Wechsel. */
export function changeReviewSettingDefinition(opts: ChangeReviewSettingOptions & { value: () => ChangeReviewMode }): SettingDefinitionRender {
  const s = resolveChangeReviewStrings(opts.strings);
  return { name: s.settingName, desc: settingDesc(s, opts), render: (setting) => { applySegment(setting, s, opts); } };
}

/** Gehört in die `styles.css` des Consumers, zusammen mit `REVIEW_LIST_CSS` und `REDLINE_CSS` (Dialog) und `SEGMENTED_CONTROL_CSS` (Einstellungszeile). Nur Theme-Variablen. */
export const CHANGE_REVIEW_CSS = `
.okit-change-review-modal .modal-content {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-2);
  min-height: 0;
}

.okit-change-review-intro,
.okit-change-review-coarse {
  font-size: var(--font-ui-small);
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.okit-change-review-notice {
  padding: var(--size-4-2);
  border: 1px solid var(--background-modifier-border);
  border-inline-start: 3px solid var(--interactive-accent);
  border-radius: var(--radius-s);
  font-size: var(--font-ui-small);
}

.okit-change-review-scroll {
  flex: 1 1 auto;
  min-height: 0;
  max-height: 60vh;
  overflow-y: auto;
}

.okit-change-review-status {
  color: var(--text-error);
  font-weight: var(--font-semibold);
  overflow-wrap: anywhere;
}

.okit-change-review-status:empty {
  display: none;
}

.okit-change-review-modal .modal-button-container {
  flex-wrap: wrap;
  gap: var(--size-4-2);
  margin-top: 0;
}
`;
