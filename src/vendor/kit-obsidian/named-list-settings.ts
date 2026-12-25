// vendored from obsidian-kit@0.171.0, src/obsidian/named-list-settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** named-list-settings — Listen-Editor für benannte Vorlagen in den Einstellungen (Einstellungs-Angleichung Runde 1, K6, 2026-12-05).
 *
 *  Herkunft (sechs Eigenbauten, gelesen am 2026-12-06): `lingotuner` (Regler-Vorlagen `{ name, dials }`, nur Löschen), `local-image-generator` (Stile `{ id, label, suffix }`), `obsidian-transmute` (Suchen-Ersetzen-Vorlagen
 *  `{ id, name, regex, flags, replacement }`), `vault-retrieval` (Umformatier-Funktionen `{ id, title, prompt }`), `image-to-markdown` (Kategorien, Textliste), `anysource-sideloader` (Kataloge, Textliste).
 *
 *  Gestalt: **eine Zeile je Eintrag** (Name, Kurzwert) in Obsidians Liste (`type: "list"`: Ziehen, Löschen, Hinzufügen im Kopf, Leerzustand), **Bearbeiten in einem Fenster**. Damit stehen auch lange Felder (Prompt,
 *  Muster) auf dem Telefon in voller Breite, und die Einstellungsseite bleibt kurz.
 *  - **Bearbeiten** per Stift-Knopf je Zeile (Tastaturweg: Enter auf einer fokussierten Listenzeile führt keine Zeilenaktion aus, gemessen 1.15.1) und per Klick auf Zeile oder Text; Klicks auf Knöpfe und Ziehgriff nicht.
 *  - **Löschen** fragt nach (`confirmAction`). Obsidians `onDelete` entfernt selbst nichts.
 *  - **Ordnen:** `onReorder(alt, neu)` nennt den Zielindex der fertigen Liste; die Liste wird entsprechend umgestellt.
 *  - **Fenster:** Abbrechen links, Speichern rechts im `modal-button-container` (UI-STANDARD § 2). Enter in einem einzeiligen Feld speichert, im mehrzeiligen erst Strg/Cmd+Enter; eine IME-Komposition nie.
 *    **Ein neuer Eintrag entsteht erst beim Speichern.** Abbrechen ist eine ausdrückliche Absage und schließt sofort; **Escape, Klick daneben und X** verwerfen nichts still, sondern fragen bei geänderter Eingabe nach.
 *    Scheitert das Speichern (`onChange` wirft oder verwirft), bleibt das Fenster mit der Eingabe offen; ein neuer Versuch legt nichts doppelt an.
 *  - **Der Aufrufer bekommt immer die ganze neue Liste** (`onChange(items)`), speichert sie und ist fertig; danach ruft der Baustein `update()` (meist `() => refreshSettingsTab(this)`).
 *    Wiedergefunden wird ein Eintrag beim Speichern und Löschen über `idOf`, sonst über dasselbe Objekt, sonst über gleichen Inhalt (so tragen auch Träger, die `items()` je Aufruf neu bauen, etwa Textlisten als
 *    `strings.map((name) => ({ name }))`). Ist der Eintrag inzwischen weg, wird die Eingabe angehängt statt verworfen.
 *  - **Felder** beschreibt der Aufrufer: `text`, `textarea`, `toggle`, `dropdown` und der Ausweg `render` (Regler, Auswahl mit Netzabfrage). Der Entwurf ist eine Kopie (`structuredClone`), Einträge sind Datenobjekte.
 *    `text` wird beim Speichern getrimmt, `textarea` nicht (Einrückung und Zeilenende gehören zum Text); `trim` stellt beides um. Ein gespeicherter Auswahlwert, den die Optionen nicht kennen, bleibt gewählt.
 *
 *  Konsumenten kopieren {@link NAMED_LIST_SETTINGS_CSS} in ihre `styles.css`. */
import { ButtonComponent, Modal, Notice, Setting } from "obsidian";
import type { App, SettingDefinitionList, SettingDefinitionRender } from "obsidian";
import { errorMessage } from "../kit/error-message";
import { confirmAction } from "./confirm";
import { promptKeyAction } from "./prompt-text";

type KeysOfType<T, V> = { [K in keyof T]-?: NonNullable<T[K]> extends V ? K : never }[keyof T] & string;

interface NamedListFieldBase {
  label: string;
  desc?: string;
}

interface NamedListTextBase<T> extends NamedListFieldBase {
  key: KeysOfType<T, string>;
  placeholder?: string;
  /** Leer (nur Leerraum) hält das Fenster offen. */
  required?: boolean;
  /** Prüft den Wert beim Speichern; eine Meldung hält das Fenster offen, `null` lässt durch. `others` sind die übrigen Einträge. */
  validate?: (value: string, draft: Readonly<T>, others: readonly T[]) => string | null;
}

/** Der Zugriff eines `render`-Felds auf den Entwurf. */
export interface NamedListFieldContext<T> {
  /** Der Entwurf, wie er gerade ist. Nicht verändern; Änderungen gehen über `set`. */
  draft(): Readonly<T>;
  set(patch: Partial<T>): void;
}

export type NamedListField<T> =
  /** Einzeilig. `trim` Vorgabe `true`; `wide` stellt das Feld in eine eigene Zeile voller Breite. */
  | (NamedListTextBase<T> & { type: "text"; trim?: boolean; wide?: boolean })
  /** Mehrzeilig, immer volle Breite. `trim` Vorgabe `false`. */
  | (NamedListTextBase<T> & { type: "textarea"; trim?: boolean; rows?: number })
  | (NamedListFieldBase & { type: "toggle"; key: KeysOfType<T, boolean> })
  | (NamedListFieldBase & { type: "dropdown"; key: KeysOfType<T, string>; options: Record<string, string> | (() => Record<string, string>) })
  /** Sonderfeld: zeichnet in die Zeile und schreibt über `ctx.set`; die Rückgabe wird beim Schließen des Fensters aufgerufen. */
  | {
      type: "render"; label?: string; desc?: string; wide?: boolean;
      render: (setting: Setting, ctx: NamedListFieldContext<T>) => void | (() => void);
      validate?: (draft: Readonly<T>, others: readonly T[]) => string | null;
    };

export interface NamedListTexts {
  add: string;
  empty: string;
  /** Zeile eines Eintrags ohne Namen. */
  unnamed: string;
  /** Tooltip des Stift-Knopfs; `{name}`. */
  edit: string;
  newTitle: string;
  editTitle: string;
  save: string;
  cancel: string;
  required: string;
  /** `{message}`. */
  saveFailed: string;
  deleteTitle: string;
  /** `{name}`. */
  deleteMessage: string;
  delete: string;
  discardTitle: string;
  discardMessage: string;
  discard: string;
  keepEditing: string;
}

export const NAMED_LIST_TEXTS_EN: NamedListTexts = {
  add: "Add entry", empty: "No entries yet.", unnamed: "(unnamed)", edit: "Edit “{name}”", newTitle: "New entry", editTitle: "Edit entry", save: "Save", cancel: "Cancel",
  required: "Please fill in this field.", saveFailed: "Could not save: {message}", deleteTitle: "Delete entry", deleteMessage: "Delete “{name}”?", delete: "Delete",
  discardTitle: "Discard changes?", discardMessage: "Your changes to this entry have not been saved.", discard: "Discard", keepEditing: "Keep editing",
};

export const NAMED_LIST_TEXTS_DE: NamedListTexts = {
  add: "Eintrag hinzufügen", empty: "Noch keine Einträge.", unnamed: "(ohne Namen)", edit: "„{name}“ bearbeiten", newTitle: "Neuer Eintrag", editTitle: "Eintrag bearbeiten", save: "Speichern", cancel: "Abbrechen",
  required: "Bitte ausfüllen.", saveFailed: "Speichern fehlgeschlagen: {message}", deleteTitle: "Eintrag löschen", deleteMessage: "„{name}“ löschen?", delete: "Löschen",
  discardTitle: "Änderungen verwerfen?", discardMessage: "Die Änderungen an diesem Eintrag sind noch nicht gespeichert.", discard: "Verwerfen", keepEditing: "Weiter bearbeiten",
};

export type NamedListTextsOverride = Partial<NamedListTexts> & { lang?: "en" | "de" };

/** Die Texte von `lang` (Vorgabe Englisch), die angegebenen Felder ersetzt. */
export function resolveNamedListTexts(override?: NamedListTextsOverride): NamedListTexts {
  const base = override?.lang === "de" ? NAMED_LIST_TEXTS_DE : NAMED_LIST_TEXTS_EN;
  if (!override) return base;
  const { lang: _lang, ...fields } = override;
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<NamedListTexts>) };
}

export interface NamedListSettingsOptions<T extends object> {
  app: App;
  /** Die aktuelle Liste; wird bei jedem Zugriff neu gelesen. */
  items: () => readonly T[];
  /** Die neue Liste: übernehmen und speichern. */
  onChange: (items: T[]) => void | Promise<void>;
  /** Zeichnet die Einstellungsseite neu, meist `() => refreshSettingsTab(this)`. */
  update: () => void;
  /** Name der Zeile. */
  name: (item: T) => string;
  /** Kurzwert unter dem Namen. */
  summary?: (item: T) => string;
  fields: readonly NamedListField<T>[];
  /** Vorbelegung eines neuen Eintrags (samt Id); ohne sie gibt es kein Hinzufügen. */
  createItem?: () => T;
  /** Beständige Kennung eines Eintrags, wenn es eine gibt. Nur eine nicht leere, in der Liste einmalige Kennung zählt; sonst findet das Kit den Eintrag über Stelle und Inhalt. */
  idOf?: (item: T) => string;
  /** Ziehen zum Ordnen; Vorgabe `true`. */
  reorderable?: boolean;
  /** Löschen (mit Nachfrage); Vorgabe `true`. */
  deletable?: boolean;
  heading?: string;
  visible?: boolean | (() => boolean);
  /** Prüft den ganzen Entwurf, nachdem alle Felder gültig sind. */
  validate?: (draft: Readonly<T>, others: readonly T[]) => string | null;
  lang?: "en" | "de";
  texts?: Partial<NamedListTexts>;
}

/** Ein Eintrag, wie er beim Öffnen oder Fragen dastand: zum Wiederfinden in einer inzwischen neu gelesenen Liste. */
interface Target<T> { item: T; index: number; json: string }
const targetOf = <T>(item: T, index: number): Target<T> => ({ item, index, json: JSON.stringify(item) });

function locate<T extends object>(list: readonly T[], target: Target<T>, idOf: ((item: T) => string) | undefined): number {
  if (idOf) {
    const id = idOf(target.item);
    const hits = id === "" ? [] : list.flatMap((x, i) => (idOf(x) === id ? [i] : []));
    if (hits.length === 1) return hits[0] ?? -1;
  }
  const same = list.indexOf(target.item);
  if (same >= 0) return same;
  const equal = (x: T | undefined): boolean => x !== undefined && JSON.stringify(x) === target.json;
  return equal(list[target.index]) ? target.index : list.findIndex(equal);
}

const fillIn = (template: string, key: "name" | "message", value: string): string => template.replace(`{${key}}`, () => value);
const label = <T extends object>(opts: NamedListSettingsOptions<T>, item: T, texts: NamedListTexts): string => opts.name(item) || texts.unnamed;

interface Check { setError(message: string): void; focus(): void; problem(value: unknown, others: readonly unknown[]): string | null }

let nextId = 0;

/** Welcher Bearbeiten-Knopf nach dem nächsten `update()` den Fokus bekommt; gilt nur, solange dieses `update()` zeichnet. */
let focusNext: { list: string; index: number } | null = null;
const listKey = <T extends object>(opts: NamedListSettingsOptions<T>): string => JSON.stringify([opts.heading ?? "", opts.fields.map((f) => ("label" in f ? f.label ?? "" : ""))]);

/** `update()`, danach steht der Fokus wieder am Eintrag `index`: die Zeilen werden neu gebaut, ohne das landet die Tastatur am Seitenanfang. */
function updateAndFocus<T extends object>(opts: NamedListSettingsOptions<T>, index: number): void {
  focusNext = index < 0 ? null : { list: listKey(opts), index };
  try { opts.update(); } finally { focusNext = null; }
}

class EntryModal<T extends object> extends Modal {
  private readonly draft: T;
  private readonly initial: string;
  private readonly checks: Check[] = [];
  private readonly cleanups: (() => void)[] = [];
  private formError: HTMLElement | null = null;
  /** Nach dem ersten gescheiterten Speichern folgen die Meldungen der Eingabe; vorher schweigt das Fenster. */
  private checking = false;
  private forced = false;
  private asking = false;
  private busy = false;
  private gone = false;
  /** Wie oft während des laufenden Speicherns geschlossen werden sollte; beim zweiten Mal wird gefragt, damit ein hängendes Speichern das Fenster nicht einsperrt. */
  private insisted = 0;
  /** Der letzte gescheiterte Versuch: was an welche Stelle geschrieben werden sollte. */
  private attempt: (Target<T> & { length: number }) | null = null;

  constructor(private readonly opts: NamedListSettingsOptions<T>, private readonly texts: NamedListTexts, item: T, private readonly target: Target<T> | null) {
    super(opts.app);
    this.draft = structuredClone(item);
    this.initial = JSON.stringify(this.draft);
  }

  onOpen(): void {
    this.modalEl.addClass("okit-titled-modal");
    this.titleEl.setText(this.target === null ? this.texts.newTitle : this.texts.editTitle);
    this.modalEl.addClass("okit-named-list-modal");
    let first: (() => void) | null = null;
    for (const field of this.opts.fields) {
      const check = this.addField(field);
      if (check !== null) this.checks.push(check);
      if (first === null && field.type !== "render" && check !== null) first = () => { check.focus(); };
    }
    this.formError = this.contentEl.createDiv({ cls: "okit-named-list-error", attr: { role: "alert" } });
    const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(buttons).setButtonText(this.texts.cancel).onClick(() => { if (this.busy) this.close(); else this.finish(); });
    new ButtonComponent(buttons).setButtonText(this.texts.save).setCta().onClick(() => { void this.save(); });
    first?.();
  }

  /** Escape, Klick daneben und X laufen hier durch: eine geänderte Eingabe geht nicht ohne Frage verloren. */
  close(): void {
    if (this.forced) { super.close(); return; }
    if (this.asking) return;
    if (this.busy && ++this.insisted < 2) return;
    if (JSON.stringify(this.draft) === this.initial) { super.close(); return; }
    this.asking = true;
    const { discardTitle: title, discardMessage: message, discard: confirmLabel, keepEditing: cancelLabel } = this.texts;
    void confirmAction(this.opts.app, { title, message, confirmLabel, cancelLabel }).then((discard) => {
      this.asking = false;
      if (discard) this.finish();
    });
  }

  onClose(): void {
    this.gone = true;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.contentEl.empty();
  }

  private finish(): void {
    this.forced = true;
    this.close();
  }

  private changed(patch: Partial<T>): void {
    Object.assign(this.draft, patch);
    if (this.checking) this.check();
  }

  private addField(field: NamedListField<T>): Check | null {
    const setting = new Setting(this.contentEl).setName(field.label ?? "");
    if (field.desc !== undefined) setting.setDesc(field.desc);
    if (field.type === "textarea" || ((field.type === "text" || field.type === "render") && field.wide === true)) setting.settingEl.addClass("okit-named-list-wide");
    const values = this.draft as Record<string, unknown>;
    const set = (key: string, value: unknown): void => { this.changed({ [key]: value } as Partial<T>); };
    if (field.type === "toggle") {
      setting.addToggle((t) => t.setValue(values[field.key] === true).onChange((v) => { set(field.key, v); }));
      return null;
    }
    if (field.type === "dropdown") {
      const options = typeof field.options === "function" ? field.options() : field.options;
      const current = typeof values[field.key] === "string" ? (values[field.key] as string) : "";
      setting.addDropdown((d) => {
        d.addOptions(options);
        if (current !== "" && !Object.prototype.hasOwnProperty.call(options, current)) d.addOption(current, current);
        d.setValue(current).onChange((v) => { set(field.key, v); });
      });
      return null;
    }

    const errorId = `okit-named-list-error-${(nextId += 1)}`;
    let input: HTMLElement | null = null;
    let problem: Check["problem"];
    if (field.type === "render") {
      const cleanup = field.render(setting, { draft: () => this.draft, set: (patch) => { this.changed(patch); } });
      if (typeof cleanup === "function") this.cleanups.push(cleanup);
      if (!field.validate) return null;
      const validate = field.validate;
      problem = (value, others) => validate(value as T, others as readonly T[]);
    } else {
      const multiline = field.type === "textarea";
      const wire = (c: { inputEl: HTMLInputElement | HTMLTextAreaElement; setValue(v: string): unknown; setPlaceholder(v: string): unknown; onChange(cb: (v: string) => void): unknown }): void => {
        const stored = values[field.key];
        c.setValue(typeof stored === "string" ? stored : "");
        if (field.placeholder !== undefined) c.setPlaceholder(field.placeholder);
        c.onChange((v) => { set(field.key, v); });
        const el: HTMLElement = c.inputEl;
        el.setAttribute("aria-label", field.label);
        el.addEventListener("keydown", (e: KeyboardEvent) => {
          if (promptKeyAction(e, multiline) !== "submit") return;
          e.preventDefault();
          void this.save();
        });
        input = el;
      };
      if (field.type === "textarea") setting.addTextArea((c) => { c.inputEl.rows = field.rows ?? 6; wire(c); });
      else setting.addText(wire);
      problem = (value, others) => {
        const raw = (value as Record<string, unknown>)[field.key];
        const text = typeof raw === "string" ? raw : "";
        if (field.required === true && text.trim() === "") return this.texts.required;
        return field.validate?.(text, value as T, others as readonly T[]) ?? null;
      };
    }
    const errorEl = this.contentEl.createDiv({ cls: "okit-named-list-error", attr: { id: errorId, role: "alert" } });
    const control = (): HTMLElement | null => input;
    return {
      problem,
      focus: () => { control()?.focus(); },
      setError: (message) => {
        errorEl.setText(message);
        const el = control();
        if (message === "") { el?.removeAttribute("aria-invalid"); el?.removeAttribute("aria-describedby"); }
        else { el?.setAttribute("aria-invalid", "true"); el?.setAttribute("aria-describedby", errorId); }
      },
    };
  }

  /** Der Eintrag, wie er gespeichert würde. */
  private result(): T {
    const value = structuredClone(this.draft) as Record<string, unknown>;
    for (const field of this.opts.fields) {
      if (field.type !== "text" && field.type !== "textarea") continue;
      const raw = value[field.key];
      if (typeof raw === "string" && (field.trim ?? field.type === "text")) value[field.key] = raw.trim();
    }
    return value as T;
  }

  private others(): T[] {
    const list = [...this.opts.items()];
    const at = this.position(list);
    if (at >= 0) list.splice(at, 1);
    return list;
  }

  /** Wo der Eintrag dieses Fensters gerade steht: erst der gescheiterte Versuch (falls er im Speicher ankam), dann das Original; -1 heißt anhängen. */
  private position(list: readonly T[]): number {
    const attempt = this.attempt;
    if (attempt !== null) {
      if (this.opts.idOf) {
        const at = locate(list, attempt, this.opts.idOf);
        if (at >= 0) return at;
      } else {
        const same = list.indexOf(attempt.item);
        if (same >= 0) return same;
        if (list.length === attempt.length && JSON.stringify(list[attempt.index]) === attempt.json) return attempt.index;
      }
    }
    return this.target === null ? -1 : locate(list, this.target, this.opts.idOf);
  }

  /** Zeichnet alle Meldungen zum aktuellen Entwurf; liefert die erste ungültige Prüfung oder `null`, wenn alles gilt. */
  private check(): { focus(): void } | null {
    const value = this.result();
    const others = this.others();
    let invalid: { focus(): void } | null = null;
    for (const c of this.checks) {
      const message = c.problem(value, others) ?? "";
      c.setError(message);
      if (message !== "") invalid ??= c;
    }
    const form = invalid === null ? this.opts.validate?.(value, others) ?? "" : "";
    this.formError?.setText(form);
    if (form !== "") invalid = { focus: () => {} };
    return invalid;
  }

  private async save(): Promise<void> {
    if (this.busy) return;
    this.checking = true;
    const invalid = this.check();
    if (invalid !== null) { invalid.focus(); return; }
    const value = this.result();
    if (this.target !== null && this.attempt === null && JSON.stringify(value) === this.initial) { this.finish(); return; }
    const list = [...this.opts.items()];
    let at = this.position(list);
    if (at >= 0) list[at] = value;
    else at = list.push(value) - 1;
    this.busy = true;
    this.insisted = 0;
    try {
      await this.opts.onChange(list);
    } catch (e) {
      this.busy = false;
      this.attempt = { ...targetOf(value, at), length: list.length };
      const message = fillIn(this.texts.saveFailed, "message", errorMessage(e));
      if (this.gone) new Notice(message);
      else this.formError?.setText(message);
      this.opts.update();
      return;
    }
    this.busy = false;
    if (this.gone) { this.opts.update(); return; }
    this.finish();
    updateAndFocus(this.opts, at);
  }
}

/** Die Liste als Einstellungs-Definition; bei jedem `getSettingDefinitions()` neu bauen. */
export function namedListSettingDefinition<T extends object>(opts: NamedListSettingsOptions<T>): SettingDefinitionList {
  const texts = resolveNamedListTexts({ ...opts.texts, lang: opts.lang });
  const edit = (item: T, index: number): void => { new EntryModal(opts, texts, item, targetOf(item, index)).open(); };

  /** Übergibt die Liste; ein Fehler wird gemeldet, und die Seite folgt in jedem Fall dem Stand im Speicher. */
  const persist = async (list: T[], focus: number): Promise<void> => {
    try {
      await opts.onChange(list);
    } catch (e) {
      new Notice(fillIn(texts.saveFailed, "message", errorMessage(e)));
    }
    updateAndFocus(opts, focus);
  };

  const remove = async (index: number): Promise<void> => {
    const item = opts.items()[index];
    if (item === undefined) return;
    const target = targetOf(item, index);
    const message = fillIn(texts.deleteMessage, "name", label(opts, item, texts));
    if (!(await confirmAction(opts.app, { title: texts.deleteTitle, message, confirmLabel: texts.delete, cancelLabel: texts.cancel }))) return;
    const list = [...opts.items()];
    const at = locate(list, target, opts.idOf);
    if (at < 0) { opts.update(); return; }
    list.splice(at, 1);
    await persist(list, Math.min(at, list.length - 1));
  };

  const move = async (from: number, to: number): Promise<void> => {
    const list = [...opts.items()];
    const [moved] = list.splice(from, 1);
    if (moved === undefined) return;
    list.splice(to, 0, moved);
    await persist(list, to);
  };

  const row = (item: T, index: number): SettingDefinitionRender => {
    const name = label(opts, item, texts);
    const desc = opts.summary?.(item);
    return {
      name,
      ...(desc !== undefined ? { desc } : {}),
      render: (setting) => {
        setting.setName(name);
        if (desc !== undefined) setting.setDesc(desc);
        setting.settingEl.addClass("okit-named-list-row");
        const wanted = focusNext !== null && focusNext.index === index && focusNext.list === listKey(opts);
        setting.addExtraButton((b) => {
          b.setIcon("pencil").setTooltip(fillIn(texts.edit, "name", name)).onClick(() => { edit(item, index); });
          if (wanted) queueMicrotask(() => { (b.extraSettingsEl as HTMLElement | undefined)?.focus?.(); });
        });
        // Der zweite Klick eines Doppelklicks träfe den Hintergrund des eben geöffneten Fensters.
        const onClick = (e: Event): void => { if (((e as MouseEvent).detail ?? 1) <= 1 && hitsText(setting, e.target as HTMLElement | null)) edit(item, index); };
        const el: HTMLElement = setting.settingEl;
        el.addEventListener("click", onClick);
        return () => { el.removeEventListener("click", onClick); };
      },
    };
  };

  const create = opts.createItem;
  return {
    type: "list",
    ...(opts.heading !== undefined ? { heading: opts.heading } : {}),
    ...(opts.visible !== undefined ? { visible: opts.visible } : {}),
    emptyState: texts.empty,
    items: opts.items().map(row),
    ...(opts.reorderable === false ? {} : { onReorder: (from: number, to: number) => { void move(from, to); } }),
    ...(opts.deletable === false ? {} : { onDelete: (index: number) => { void remove(index); } }),
    ...(create ? { addItem: { name: texts.add, action: () => { new EntryModal(opts, texts, create(), null).open(); } } } : {}),
  };
}

/** Galt der Klick der Zeile selbst oder ihrem Text? Knöpfe (`controlEl`) und Ziehgriff liegen außerhalb davon. */
function hitsText(setting: Setting, target: HTMLElement | null): boolean {
  if (target === setting.settingEl) return true;
  for (let node = target; node !== null && node !== setting.settingEl; node = node.parentElement) if (node === setting.infoEl) return true;
  return false;
}

/** Styles des Listen-Editors: lange Felder im Fenster in voller Breite (eine Textzeile mit Beschreibung nimmt bei 390 px sonst nur die halbe Breite), Fehlerzeile, Zeiger auf dem klickbaren Zeilentext.
 *  Konsumenten kopieren die Konstante wortgleich in ihre `styles.css`. */
export const NAMED_LIST_SETTINGS_CSS = `
.okit-named-list-row > .setting-item-info { cursor: pointer; }
.okit-named-list-wide { flex-wrap: wrap; }
.okit-named-list-wide > .setting-item-info { flex: 1 1 100%; margin-inline-end: 0; }
.okit-named-list-wide > .setting-item-control { flex: 1 1 100%; }
.okit-named-list-wide > .setting-item-control > input[type="text"], .okit-named-list-wide > .setting-item-control > textarea { width: 100%; box-sizing: border-box; }
.okit-named-list-wide > .setting-item-control > textarea { resize: vertical; }
.okit-named-list-modal [aria-invalid="true"], .okit-named-list-modal [aria-invalid="true"]:focus { border-color: var(--text-error); }
.okit-named-list-error { margin: var(--size-4-1) 0; color: var(--text-error); font-size: var(--font-ui-small); }
.okit-named-list-error:empty { display: none; }
`;
