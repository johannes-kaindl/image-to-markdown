// vendored from obsidian-kit@0.137.0, src/obsidian/field-mapping-settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** field-mapping-settings — Feld-Zuordnung in den Einstellungen: eine Zeile je Feld mit Schalter und Schlüssel (Einstellungs-Angleichung Runde 1, K7, 2026-12-05).
 *
 *  Herkunft (gelesen am 2026-12-06): `image-to-markdown` (`renderFmField`: Textfeld je Frontmatter-Schlüssel, übernommen beim Verlassen, leer = Standard, danach Migrationsfrage) und `yijing-oracle`
 *  (`frontmatterRows`/`calloutRows`: Textfeld plus Aktiv-Schalter je Feld, leer = Standard; Callout-Typen dürfen sich wiederholen).
 *
 *  Gestalt je Zeile: Bezeichnung (und Beschreibung), rechts der Schalter (nur mit `enabled`) und das Schlüssel-Textfeld. Der Platzhalter ist der Standardschlüssel; das Feld ist leer, solange der Standard gilt.
 *  - **Übernommen wird beim Verlassen** (`change`/`blur`), nie je Tastendruck: ein geänderter Schlüssel kann eine vaultweite Umschreibung auslösen. Wird die Zeile vorher abgebaut (Seite neu gezeichnet, Tab zu),
 *    übernimmt der Abbau die getippte Eingabe; eine unberührte Zeile schreibt nichts.
 *  - `onKeyChange(id, schlüssel, bisher)` bekommt den **wirksamen** Schlüssel (getrimmt, leer = Standard). Speichert der Aufrufer nicht (Abbruch seiner Rückfrage), zeigt das Feld danach wieder den gespeicherten Wert.
 *    Der Baustein ruft **kein** `update()`.
 *  - **Doppelte Schlüssel** (ohne Rücksicht auf Groß und Klein, nur unter eingeschalteten Feldern) werden an beiden Zeilen mit dem Status-Indikator (UI-STANDARD § 8) gemeldet; nichts wird gesperrt.
 *    `checkDuplicates: false` (ganz oder je Feld) für Felder, die **Werte** tragen und sich wiederholen dürfen (Callout-Typen, `kind`-Werte).
 *
 *  Konsumenten kopieren {@link FIELD_MAPPING_SETTINGS_CSS} und `STATUS_INDICATOR_CSS` in ihre `styles.css`. */
import { Notice } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import { errorMessage } from "../kit/error-message";
import { buildStatus, paintStatus } from "./status-indicator";

export interface FieldMappingField {
  id: string;
  /** Name der Zeile. */
  label: string;
  desc?: string;
  /** Gilt, solange nichts eigenes eingetragen ist. */
  defaultKey: string;
  /** Der gespeicherte Schlüssel; `""` oder der Standard heißt Standard. */
  key: () => string;
  /** Mit dieser Funktion bekommt die Zeile einen Schalter. */
  enabled?: () => boolean;
  /** `false`: das Feld trägt einen Wert, der sich wiederholen darf. Vorgabe `true`. */
  checkDuplicates?: boolean;
}

export interface FieldMappingTexts {
  /** Tooltip des Schalters. */
  enabled: string;
  /** Name des Textfelds für Screenreader; `{name}`. */
  keyLabel: string;
  /** `{name}` ist die andere Zeile. */
  duplicate: string;
  /** `{message}`. */
  saveFailed: string;
}

export const FIELD_MAPPING_TEXTS_EN: FieldMappingTexts = {
  enabled: "Use this field", keyLabel: "Key for “{name}”", duplicate: "Same key as “{name}”", saveFailed: "Could not save: {message}",
};

export const FIELD_MAPPING_TEXTS_DE: FieldMappingTexts = {
  enabled: "Dieses Feld verwenden", keyLabel: "Schlüssel für „{name}“", duplicate: "Gleicher Schlüssel wie „{name}“", saveFailed: "Speichern fehlgeschlagen: {message}",
};

export type FieldMappingTextsOverride = Partial<FieldMappingTexts> & { lang?: "en" | "de" };

/** Die Texte von `lang` (Vorgabe Englisch), die angegebenen Felder ersetzt. */
export function resolveFieldMappingTexts(override?: FieldMappingTextsOverride): FieldMappingTexts {
  const base = override?.lang === "de" ? FIELD_MAPPING_TEXTS_DE : FIELD_MAPPING_TEXTS_EN;
  if (!override) return base;
  const { lang: _lang, ...fields } = override;
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<FieldMappingTexts>) };
}

export interface FieldMappingOptions {
  fields: readonly FieldMappingField[];
  onKeyChange: (id: string, key: string, previous: string) => void | Promise<void>;
  /** Nötig, wenn Felder `enabled` tragen. */
  onToggle?: (id: string, enabled: boolean) => void | Promise<void>;
  /** `false` schaltet die Meldung doppelter Schlüssel für alle Zeilen ab. */
  checkDuplicates?: boolean;
  visible?: boolean | (() => boolean);
  lang?: "en" | "de";
  texts?: Partial<FieldMappingTexts>;
  /** Fehler aus `onKeyChange`/`onToggle`; Vorgabe: Notice. */
  onError?: (error: unknown) => void;
}

const fillIn = (template: string, key: "name" | "message", value: string): string => template.replace(`{${key}}`, () => value);
const effective = (field: FieldMappingField): string => field.key().trim() || field.defaultKey;
/** Was im Textfeld steht: nichts, solange der Standard gilt. */
const typedForm = (field: FieldMappingField): string => (effective(field) === field.defaultKey ? "" : effective(field));
const isOn = (field: FieldMappingField): boolean => field.enabled?.() ?? true;

/** Je Feld eine Zeilen-Definition, in der Reihenfolge der Felder; gehört in eine Gruppe oder direkt in die Seite. */
export function fieldMappingSettingDefinitions(opts: FieldMappingOptions): SettingDefinitionRender[] {
  const texts = resolveFieldMappingTexts({ ...opts.texts, lang: opts.lang });
  /** Die gezeichneten Zeilen: eine Änderung an einer zeichnet die Meldungen aller neu. */
  const painters = new Set<() => void>();
  const repaint = (): void => { for (const paint of painters) paint(); };

  const run = async (work: () => void | Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (e) {
      if (opts.onError) opts.onError(e);
      else new Notice(fillIn(texts.saveFailed, "message", errorMessage(e)));
    }
  };

  const duplicateOf = (field: FieldMappingField): FieldMappingField | undefined => {
    const counts = (f: FieldMappingField): boolean => f.checkDuplicates !== false && isOn(f);
    if (opts.checkDuplicates === false || !counts(field)) return undefined;
    const key = effective(field).toLowerCase();
    return opts.fields.find((other) => other !== field && counts(other) && effective(other).toLowerCase() === key);
  };

  return opts.fields.map((field): SettingDefinitionRender => ({
    name: field.label,
    ...(field.desc !== undefined ? { desc: field.desc } : {}),
    aliases: [field.defaultKey],
    ...(opts.visible !== undefined ? { visible: opts.visible } : {}),
    render: (setting) => {
      setting.setName(field.label);
      if (field.desc !== undefined) setting.setDesc(field.desc);
      setting.settingEl.addClass("okit-field-mapping");
      if (field.enabled) {
        const enabled = field.enabled;
        setting.addToggle((toggle) => toggle.setTooltip(texts.enabled).setValue(enabled()).onChange((on) => {
          void run(() => opts.onToggle?.(field.id, on)).then(repaint);
        }));
      }
      let edited = false;
      let commit: () => void = () => {};
      setting.addText((text) => {
        text.setPlaceholder(field.defaultKey).setValue(typedForm(field)).onChange(() => { edited = true; });
        const input: HTMLElement = text.inputEl;
        input.setAttribute("aria-label", fillIn(texts.keyLabel, "name", field.label));
        commit = () => {
          if (!edited) return;
          edited = false;
          const typed = text.getValue();
          const next = typed.trim() || field.defaultKey;
          const previous = effective(field);
          const settle = (): void => {
            // Nur die Eingabe zurechtrücken, die gerade übernommen wurde; wer weitertippt, behält seinen Text.
            if (!edited && text.getValue() === typed) text.setValue(typedForm(field));
            repaint();
          };
          if (next === previous) settle();
          else void run(() => opts.onKeyChange(field.id, next, previous)).then(settle);
        };
        input.addEventListener("change", () => { commit(); });
        input.addEventListener("blur", () => { commit(); });
      });
      const warning = setting.descEl.createDiv({ cls: "okit-field-mapping-warning" });
      const paint = (): void => {
        warning.empty();
        const other = duplicateOf(field);
        if (other) paintStatus(buildStatus(warning), "warning", fillIn(texts.duplicate, "name", other.label));
      };
      painters.add(paint);
      paint();
      return () => {
        painters.delete(paint);
        commit();
      };
    },
  }));
}

/** Styles der Feld-Zuordnung: die Meldung nimmt nur Platz, wenn sie etwas sagt, und das Schlüsselfeld darf neben dem Schalter schmal werden. Konsumenten kopieren die Konstante wortgleich in ihre `styles.css`. */
export const FIELD_MAPPING_SETTINGS_CSS = `
.okit-field-mapping > .setting-item-control > input[type="text"] { min-width: 0; }
.okit-field-mapping-warning { margin-top: var(--size-4-1); }
.okit-field-mapping-warning:empty { display: none; }
/* Am Telefon steht eine Zeile mit Schalter sonst quer und kürzt den Namen; drei Klassen gegen Obsidians Mobilregeln. */
.is-phone .setting-item.okit-field-mapping { flex-wrap: wrap; }
.is-phone .setting-item.okit-field-mapping > .setting-item-info { flex: 1 1 100%; margin-inline-end: 0; }
.is-phone .setting-item.okit-field-mapping > .setting-item-control { flex: 1 1 100%; }
.is-phone .setting-item.okit-field-mapping > .setting-item-control > input[type="text"] { flex: 1 1 0; }
`;
