// vendored from obsidian-kit@0.171.1, src/obsidian/crew-picker-setting.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import { VAULT_CREWS_PLUGIN_ID, type CrewInfo, type VaultCrewsApi } from "../kit/vault-crews-source";
import { readCrewsApi } from "./capability-apis";
import { pluginWaits } from "./plugin-api";

/** Die Einstellungszeile „An Crew übergeben“ (Welle 40, kw40d; Spec vault-crews „Plugin-API für vault-crews“ 2026-11-14, Abschnitt Kit-Bausteine; Vorbild der Bauart `link-settings`): eine Auswahl aus „keine“ und
 *  allen Crews von vault-crews, die Notizen annehmen und gültig sind. Das Plugin speichert **nur die Crew-Id** (Standard „keine“, `null`) und übergibt sie an `handOverToCrew` (`crew-handover`).
 *  Native `Setting` mit einem Dropdown, kein CSS und keine `*_CSS`-Konstante. Texte EN und DE wie bei `link-settings` (Vorgabe EN, `strings: { lang: "de" }`, einzelne Felder überlagern).
 *
 *  **Die Liste wird beim Bau der Zeile gelesen** (also beim Öffnen des Tabs), nicht gemerkt: `readCrewsApi(app)` ist frisch, ein später geladenes vault-crews zeigt sich beim nächsten Öffnen.
 *
 *  **Zustände** (Funktion `crewPickerModel`, rein und einzeln getestet):
 *  - `no-plugin`: vault-crews fehlt oder ist abgeschaltet (auf dem iPhone immer, `isDesktopOnly`). Hinweis statt Auswahl; die gespeicherte Crew-Id bleibt unangetastet und wird im Hinweis genannt.
 *  - `no-crew`: vault-crews läuft, aber keine gültige Crew nimmt Notizen an. Hinweis mit Verweis auf die Beispiel-Crew; auch hier bleibt die gespeicherte Id unangetastet.
 *  - `choose`: die Auswahl. Ist die gespeicherte Crew nicht mehr in der Liste, **bleibt sie als Eintrag stehen und ist als fehlend markiert**, statt still auf „keine“ zu fallen (sonst schaltete ein Neuladen
 *    von vault-crews die Übergabe unbemerkt ab). Gibt es die Crew noch, nimmt sie aber keine Notizen mehr an oder ist ungültig, steht sie mit ihrem Namen und dem Zusatz „nicht nutzbar“ da.
 *  - Unter der Auswahl nennt die Zeile den `write_scope` der gewählten Crew im Klartext („schreibt nur in: …“). Das ist die einzige Vorwarnung dafür, dass eine Crew den Zielordner des Plugins nicht deckt;
 *    ob ein Pfad passt, prüft allein vault-crews beim Lauf, **die Glob-Regeln wandern nicht ins Kit**.
 *
 *  Verdrahtung im Plugin: `crewPickerSettingDefinition({ app, value: settings.handoverCrew, onChange: (id) => { settings.handoverCrew = id; return save(); } })` im Einstellungs-Tab (Floor 1.15.1, ohne `display()`);
 *  `buildCrewPickerSetting(containerEl, opts)` nur an Orten ohne Definitionen (Modal, Panel). Nur ein Eintrag je Tab: der Schlüssel ist im Plugin, das Kit kennt ihn nicht. */
export interface CrewPickerStrings {
  name: string;
  desc: string;
  /** Der Eintrag „keine“ (Übergabe aus). */
  none: string;
  /** Hinweis statt Auswahl, wenn vault-crews fehlt. */
  noPlugin: string;
  /** Hinweis statt Auswahl, wenn vault-crews eingeschaltet ist, aber seine Einstellungen nicht lesen kann (`pluginWaits`). */
  pluginWaits: string;
  /** Zusatz hinter dem Hinweis, wenn eine Crew gespeichert ist, die die Zeile gerade nicht zeigen kann (die Id bleibt lesbar, sie wird nicht gelöscht). */
  chosen: (id: string) => string;
  /** Hinweis statt Auswahl, wenn keine Crew Notizen annimmt (mit Verweis auf die Beispiel-Crew). */
  noCrewAcceptsNotes: string;
  /** Beschriftung der gespeicherten Id, die es nicht mehr gibt. */
  missing: (id: string) => string;
  /** Beschriftung einer gespeicherten Crew, die es gibt, die aber nicht (mehr) nutzbar ist. */
  unusable: (name: string) => string;
  /** Zeile unter der Auswahl; `scope` ist die Liste der Globs, leer für eine Crew ohne Schreibbereich. */
  writesOnlyIn: (scope: readonly string[]) => string;
  /** Zeile unter der Auswahl, wenn die gespeicherte Crew fehlt oder nicht nutzbar ist. */
  savedNotUsable: string;
}
export interface CrewPickerStringsOverride extends Partial<CrewPickerStrings> { lang?: "en" | "de" }

export const CREW_PICKER_STRINGS_EN: CrewPickerStrings = {
  name: "Hand over to crew",
  desc: "Notes created by this plugin are handed to this crew, which works on them without you. It can only write where its own file allows.",
  none: "None",
  noPlugin: "vault-crews is not installed or not switched on, so there is nothing to choose from.",
  pluginWaits: "vault-crews is turned on, but its settings file cannot be read, so there is nothing to choose from right now. Your choice stays saved.",
  chosen: (id) => `Chosen: ${id}`,
  noCrewAcceptsNotes: "No crew takes notes yet. Install the example crew for hand-overs in vault-crews, or give a crew a notes input.",
  missing: (id) => `${id} (missing)`,
  unusable: (name) => `${name} (not usable)`,
  writesOnlyIn: (scope) => (scope.length === 0 ? "Writes nowhere." : `Writes only in: ${scope.join(", ")}`),
  savedNotUsable: "The chosen crew cannot take notes right now, so nothing is handed over until you choose another one.",
};

export const CREW_PICKER_STRINGS_DE: CrewPickerStrings = {
  name: "An Crew übergeben",
  desc: "Notizen, die dieses Plugin anlegt, gehen an diese Crew, die ohne dich daran weiterarbeitet. Sie schreibt nur dort, wo ihre eigene Datei es erlaubt.",
  none: "Keine",
  noPlugin: "vault-crews ist nicht installiert oder nicht eingeschaltet, deshalb gibt es nichts zur Auswahl.",
  pluginWaits: "vault-crews ist eingeschaltet, seine Einstellungsdatei ist aber nicht lesbar, deshalb gibt es gerade nichts zur Auswahl. Deine Wahl bleibt gespeichert.",
  chosen: (id) => `Gewählt: ${id}`,
  noCrewAcceptsNotes: "Noch keine Crew nimmt Notizen an. Installiere in vault-crews die Beispiel-Crew für Übergaben oder gib einer Crew eine Notiz-Eingabe.",
  missing: (id) => `${id} (fehlt)`,
  unusable: (name) => `${name} (nicht nutzbar)`,
  writesOnlyIn: (scope) => (scope.length === 0 ? "Schreibt nirgends." : `Schreibt nur in: ${scope.join(", ")}`),
  savedNotUsable: "Die gewählte Crew kann gerade keine Notizen annehmen, deshalb wird nichts übergeben, bis du eine andere wählst.",
};

/** Default der Sprache (EN ohne Angabe), Feld für Feld von `override` überlagert; ein ausdrückliches `undefined` überschreibt nichts. */
export function resolveCrewPickerStrings(override?: CrewPickerStringsOverride): CrewPickerStrings {
  const base = override?.lang === "de" ? CREW_PICKER_STRINGS_DE : CREW_PICKER_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, ...fields } = override;
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<CrewPickerStrings>) };
}

export interface CrewPickerOptions {
  /** Die `App`; die API wird beim Bau der Zeile frisch gelesen. */
  app: unknown;
  /** Die gespeicherte Crew-Id, `null` oder leer für „keine“. */
  value: string | null | undefined;
  /** Der Nutzer hat gewählt: die neue Crew-Id, `null` für „keine“. Der Aufrufer speichert. */
  onChange: (crewId: string | null) => void | Promise<void>;
  strings?: CrewPickerStringsOverride;
}

export type CrewPickerModel =
  | { state: "no-plugin"; saved: string | null }
  | { state: "no-crew"; saved: string | null }
  | {
      state: "choose";
      /** Die Einträge; der erste ist immer „keine“ (`id: ""`). */
      options: { id: string; label: string }[];
      /** Die Id des gewählten Eintrags (`""` für „keine“). */
      selected: string;
      /** Die gespeicherte Crew gibt es nicht oder sie ist nicht nutzbar. */
      savedUsable: boolean;
      /** Der `write_scope` der gewählten, nutzbaren Crew; `null` ohne Wahl oder bei einer nicht nutzbaren. */
      scope: string[] | null;
    };

const usable = (c: CrewInfo): boolean => c.valid && c.acceptsNotes;

/** Der Zustand der Zeile aus der Crew-Liste (`null`: vault-crews nicht bereit) und der gespeicherten Id. Rein: kein `obsidian`, keine DOM-Arbeit. */
export function crewPickerModel(crews: readonly CrewInfo[] | null, value: string | null | undefined, strings: CrewPickerStrings): CrewPickerModel {
  const saved = typeof value === "string" && value.trim() !== "" ? value.trim() : null;
  if (crews === null) return { state: "no-plugin", saved };
  const offered = crews.filter(usable);
  if (offered.length === 0) return { state: "no-crew", saved };
  const options = [{ id: "", label: strings.none }, ...offered.map((c) => ({ id: c.id, label: c.name }))];
  if (saved === null) return { state: "choose", options, selected: "", savedUsable: true, scope: null };
  const hit = offered.find((c) => c.id === saved);
  if (hit) return { state: "choose", options, selected: saved, savedUsable: true, scope: [...hit.writeScope] };
  const known = crews.find((c) => c.id === saved);
  options.push({ id: saved, label: known ? strings.unusable(known.name) : strings.missing(saved) });
  return { state: "choose", options, selected: saved, savedUsable: false, scope: null };
}

function crewsOf(api: VaultCrewsApi | null): CrewInfo[] | null {
  if (api === null) return null;
  try {
    const list: unknown = api.list();
    return Array.isArray(list) ? (list as CrewInfo[]) : null;
  } catch {
    return null;
  }
}

function apply(setting: Setting, opts: CrewPickerOptions): Setting {
  const s = resolveCrewPickerStrings(opts.strings);
  const crews = crewsOf(readCrewsApi(opts.app));
  const model = crewPickerModel(crews, opts.value, s);
  setting.setName(s.name);
  if (model.state !== "choose") {
    const hint = model.state === "no-plugin" ? (pluginWaits(opts.app, VAULT_CREWS_PLUGIN_ID) ? s.pluginWaits : s.noPlugin) : s.noCrewAcceptsNotes;
    setting.setDesc(model.saved === null ? hint : `${hint} ${s.chosen(model.saved)}`);
    return setting;
  }
  setting.setDesc(s.desc);
  const scopeLine = setting.descEl.createDiv({ cls: "okit-crew-picker-scope" });
  const lines = (m: { savedUsable: boolean; scope: string[] | null }): string => (m.scope !== null ? s.writesOnlyIn(m.scope) : m.savedUsable ? "" : s.savedNotUsable);
  scopeLine.setText(lines(model));
  setting.addDropdown((d) => {
    for (const o of model.options) d.addOption(o.id, o.label);
    d.setValue(model.selected).onChange((v) => {
      const id = v === "" ? null : v;
      const known = crews?.find((c) => c.id === v);
      scopeLine.setText(known !== undefined && usable(known) ? s.writesOnlyIn(known.writeScope) : "");
      void opts.onChange(id);
    });
  });
  return setting;
}

/** Für Orte ohne deklarative Definitionen (Modal, Panel, alter Floor): die Zeile. Gibt sie zurück (für Tests und `setDisabled` im Plugin). */
export function buildCrewPickerSetting(containerEl: HTMLElement, opts: CrewPickerOptions): Setting {
  return apply(new Setting(containerEl), opts);
}

/** Dieselbe Zeile als deklarative Definition (Render-Hatch) für Tabs mit `getSettingDefinitions()`; Name und Beschreibung stehen auch an der Definition (Suche). */
export function crewPickerSettingDefinition(opts: CrewPickerOptions): SettingDefinitionRender {
  const s = resolveCrewPickerStrings(opts.strings);
  return { name: s.name, desc: s.desc, render: (setting) => { apply(setting, opts); } };
}
