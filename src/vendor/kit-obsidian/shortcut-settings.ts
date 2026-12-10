// vendored from obsidian-kit@0.143.0, src/obsidian/shortcut-settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// obsidian-kit/src/obsidian/shortcut-settings.ts
//
// Die zwei Einstellungszeilen eines Kurzbefehls, Name und „Zeitlimit“ (Welle 42, Einstellungs-Angleichung K2 und D8), zur Brücke `shortcuts-bridge`. Eigenes Modul, damit die Brücke ohne
// Einstellungs-Texte bleibt. Träger: audio-interface (zwei Kurzbefehle), image-to-markdown, local-image-generator (nur der Name).
//
// D8: Angezeigt wird das Zeitlimit überall in **Sekunden**; gespeichert bleibt es in der bisherigen Einheit unter dem bisherigen Schlüssel (keine Migration, ein Downgrade liest den Wert richtig).
// Umgerechnet wird im Tab, mit `timeoutUnits` in zwei Zeilen:
//
//   const units = timeoutUnits({ ocrTimeoutMs: "ms" });
//   getControlValue(key) { return units.toDisplay(key, settings[key]); }
//   setControlValue(key, value) { settings[key] = units.toStored(key, value); … }
//
// `min`, `max` und `defaultValue` der Zeile sind Sekunden. `defaultValue` ist Pflicht: ohne ihn speichert Obsidian für ein leeres Feld 0 (Modulkopf `settings_walker`), und ein Zeitlimit 0 bricht jeden Lauf ab.
import type { SettingDefinitionControl } from "obsidian";
import { kitTexts } from "./setting-status";

export interface ShortcutSettingTexts {
  shortcutName: string;
  shortcutNameDesc: string;
  timeout: string;
  timeoutDesc: string;
}

export const SHORTCUT_SETTING_TEXTS_EN: ShortcutSettingTexts = {
  shortcutName: "Shortcut name",
  shortcutNameDesc: "Exact name of the shortcut in the Shortcuts app.",
  timeout: "Timeout",
  timeoutDesc: "In seconds.",
};

export const SHORTCUT_SETTING_TEXTS_DE: ShortcutSettingTexts = {
  shortcutName: "Name des Kurzbefehls",
  shortcutNameDesc: "Genau wie in der Kurzbefehle-App.",
  timeout: "Zeitlimit",
  timeoutDesc: "In Sekunden.",
};

/** Die Texte von `lang` (Vorgabe Englisch), die angegebenen Felder ersetzt. */
export function resolveShortcutSettingTexts(override?: Partial<ShortcutSettingTexts> & { lang?: "en" | "de" }): ShortcutSettingTexts {
  return kitTexts({ en: SHORTCUT_SETTING_TEXTS_EN, de: SHORTCUT_SETTING_TEXTS_DE }, override);
}

interface RowOptions {
  /** Ersetzt die Beschreibung der Zeile. */
  desc?: string;
  aliases?: string[];
  lang?: "en" | "de";
  texts?: Partial<ShortcutSettingTexts>;
}

export interface ShortcutNameOptions<K extends string = string> extends RowOptions {
  key: K;
  /** Der ausgelieferte Kurzbefehlname: Platzhalter und `defaultValue` des Felds. */
  defaultName?: string;
}

export interface ShortcutTimeoutOptions<K extends string = string> extends RowOptions {
  key: K;
  /** Vorgabe in **Sekunden**; gilt auch für ein geleertes Feld. */
  defaultSeconds: number;
  /** Untergrenze in Sekunden; Vorgabe 1. */
  minSeconds?: number;
  maxSeconds?: number;
}

export interface ShortcutSettingsOptions<K extends string = string> {
  nameKey: K;
  timeoutKey: K;
  defaultName?: string;
  defaultSeconds: number;
  minSeconds?: number;
  maxSeconds?: number;
  lang?: "en" | "de";
  texts?: Partial<ShortcutSettingTexts>;
}

const aliasesOf = (o: RowOptions): { aliases?: string[] } => (o.aliases !== undefined ? { aliases: o.aliases } : {});

/** Die Zeile mit dem Namen des Kurzbefehls. */
export function shortcutNameDefinition<K extends string = string>(o: ShortcutNameOptions<K>): SettingDefinitionControl<K> {
  const texts = resolveShortcutSettingTexts({ ...o.texts, lang: o.lang });
  return {
    name: texts.shortcutName,
    desc: o.desc ?? texts.shortcutNameDesc,
    ...aliasesOf(o),
    control: { type: "text", key: o.key, ...(o.defaultName !== undefined ? { placeholder: o.defaultName, defaultValue: o.defaultName } : {}) },
  };
}

/** Die Zeile „Zeitlimit“ in Sekunden; auch für ein Zeitlimit ohne Kurzbefehl (Anfrage an einen Endpunkt, D8). */
export function shortcutTimeoutDefinition<K extends string = string>(o: ShortcutTimeoutOptions<K>): SettingDefinitionControl<K> {
  const texts = resolveShortcutSettingTexts({ ...o.texts, lang: o.lang });
  return {
    name: texts.timeout,
    desc: o.desc ?? texts.timeoutDesc,
    ...aliasesOf(o),
    control: { type: "number", key: o.key, min: o.minSeconds ?? 1, ...(o.maxSeconds !== undefined ? { max: o.maxSeconds } : {}), defaultValue: o.defaultSeconds },
  };
}

/** Name und Zeitlimit eines Kurzbefehls. */
export function shortcutSettingDefinitions<K extends string = string>(o: ShortcutSettingsOptions<K>): SettingDefinitionControl<K>[] {
  const shared = { lang: o.lang, texts: o.texts };
  return [
    shortcutNameDefinition({ ...shared, key: o.nameKey, defaultName: o.defaultName }),
    shortcutTimeoutDefinition({ ...shared, key: o.timeoutKey, defaultSeconds: o.defaultSeconds, minSeconds: o.minSeconds, maxSeconds: o.maxSeconds }),
  ];
}

export interface TimeoutUnits {
  /** Gespeicherter Wert → angezeigte Sekunden (`getControlValue`). */
  toDisplay(key: string, stored: unknown): unknown;
  /** Eingegebene Sekunden → gespeicherter Wert (`setControlValue`); Millisekunden ganzzahlig. */
  toStored(key: string, value: unknown): unknown;
}

/** Die Umrechnung eines Tabs: je Zeitlimit-Schlüssel die Einheit, in der er **gespeichert** ist. Fremde Schlüssel und alles, was keine endliche Zahl ist, gehen unverändert durch. */
export function timeoutUnits(units: Readonly<Record<string, "ms" | "s">>): TimeoutUnits {
  const isMs = (key: string, v: unknown): v is number => Object.prototype.hasOwnProperty.call(units, key) && units[key] === "ms" && typeof v === "number" && Number.isFinite(v);
  return {
    toDisplay: (key, stored) => (isMs(key, stored) ? stored / 1000 : stored),
    toStored: (key, value) => (isMs(key, value) ? Math.round(value * 1000) : value),
  };
}
