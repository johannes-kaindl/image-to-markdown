// vendored from obsidian-kit@0.171.0, src/obsidian/sidebar-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** sidebar-view — die eigene Ansicht in einer Seitenleiste zeigen: finden oder anlegen, dann aufdecken (Welle 38, Divergenz-Lauf).
 *
 *  Vertrag: `openSidebarView(workspace, viewType, opts?) → Promise<WorkspaceLeaf | null>`.
 *  - Gibt es schon ein Blatt der Ansicht (in jeder Seitenleiste oder im Hauptbereich), bleibt es, wo es ist; die Ansicht wird **nicht** neu gesetzt (ein `setViewState` auf ein vorhandenes Blatt baut sie neu und verwirft ihren Zustand). Mit `single: true` werden weitere Blätter derselben Ansicht geschlossen, etwa die Doppel nach einem Layoutwechsel oder einem Sync des Arbeitsbereichs.
 *  - Sonst ein neues Blatt in der rechten (Standard) oder linken Seitenleiste (`getRightLeaf(false)`/`getLeftLeaf(false)`), am Telefon die Schublade. Liefert Obsidian dafür `null`, nimmt der Baustein einen neuen Tab im Hauptbereich (`fallback: "tab"`, Standard, wie finance-ledger `src/main.ts:257`); hat der Hauptbereich keine Tab-Gruppe, wirft Obsidian „No tab group found“, dann `null`. `fallback: "none"` gibt gleich `null` zurück.
 *  - Am neuen Blatt `setViewState({ type, active, state })`, danach immer `await workspace.revealLeaf(leaf)` (klappt die Seitenleiste auf und öffnet die Schublade; ohne das entsteht die Ansicht in einer eingeklappten Leiste mit 0 × 0 px, REGISTRY „Eine Sidebar-View oeffnen, die auch WIRKLICH sichtbar wird“). `reveal: false` legt nur an.
 *  - `null` heißt: kein Blatt zu bekommen. Ein Wurf von `setViewState` oder `revealLeaf` geht durch, er ist ein Fehler im Plugin (Ansicht nicht registriert), keiner des Arbeitsbereichs.
 *
 *  **Im Hauptbereich** (Welle 47, B5): `openMainView(workspace, viewType, opts?) → Promise<WorkspaceLeaf | null>` — derselbe Ablauf (vorhandenes Blatt überall wiederverwenden, sonst neu, dann aufdecken), das neue Blatt ist ein Tab (`getLeaf("tab")`; `getLeaf(true)` ist in Obsidian 1.15.1 dasselbe). `null`, wenn der Hauptbereich keine Tab-Gruppe hat. Den Reiter der Ansicht wählt der Aufrufer am Rückgabewert. Eine eigene Funktion statt `side: "main"`, weil `side` und `fallback` dort nichts bedeuten.
 *  Träger: pseudonymizer `obsidian/app.ts:183` (bestes Exemplar), filename-sanitizer `obsidian/controller.ts:97`, health-vitals `obsidian/app.ts:219`, llm-lab `obsidian/app.ts:172` (deckte ein neues Blatt nicht auf, ohne Grund). wikijs-maintainer `obsidian/controller.ts:125` öffnet in der Seitenleiste und gehört auf `openSidebarView`.
 *
 *  Grenzen: wählt den Ort nicht nach Gerät. Wer eine Ansicht am Mobilgerät als Tab statt in der Schublade will (die Chat-Ansichten), nimmt `openChatLeaf` (`chat-leaf.ts`), dessen Regel Johannes am 2026-11-02 entschieden hat. Der Rückgabewert ist das Blatt, nicht die Ansicht: die Prüfung `leaf.view instanceof MeineAnsicht` bleibt beim Plugin, das die Klasse kennt.
 *
 *  **Beim Start öffnen** (Einstellungs-Angleichung Runde 1, D2): `openSidebarOnStartupSettingDefinition({ lang?, texts? })` ist die eine Einstellungszeile dafür, Schlüssel {@link OPEN_SIDEBAR_ON_STARTUP_KEY}, Vorgabe aus.
 *  Das Öffnen selbst bleibt beim Plugin (nach `onLayoutReady`, bei eingeschaltetem Wert `openSidebarView(…, { active: false })`). Wer den Wert bisher unter anderem Namen führt (`openOnStartup`, `openViewOnStartup`),
 *  übernimmt ihn beim Laden einmalig mit `adoptRenamedKey` (code-kit `pure/settings`) vor dem Mergen der Vorgaben und speichert, wenn es `true` meldet.
 *
 *  Herkunft: finance-ledger `src/main.ts:255` (Rückfall auf einen Tab, bestes Exemplar laut Divergenz-Lauf), diachronic `src/main.ts:171`, docs-mirror `src/obsidian/view.ts:177`, lingotuner `src/main.ts:315` und weitere zwölf Stellen mit demselben Ablauf; 3d-codeblocks `src/main.ts:364` (`rightSplit.expand()` statt `revealLeaf`), slide-deck `src/main.ts:218` und svg-studio `src/main.ts:246` (`setViewState` auch am vorhandenen Blatt). */
import type { Plugin, SettingDefinitionControl, Workspace, WorkspaceLeaf } from "obsidian";

export interface OpenMainViewOptions {
  /** Zustand der neuen Ansicht (`ViewState.state`); ein vorhandenes Blatt behält seinen. */
  state?: Record<string, unknown>;
  /** Standard `true`: das neue Blatt wird aktiv. */
  active?: boolean;
  /** Standard `true`: aufdecken (Seitenleiste aufklappen, Schublade öffnen). */
  reveal?: boolean;
  /** Standard `false`: weitere Blätter derselben Ansicht schließen. */
  single?: boolean;
}

export interface OpenSidebarViewOptions extends OpenMainViewOptions {
  /** Standard `"right"`. */
  side?: "right" | "left";
  /** Was gilt, wenn Obsidian kein Seitenleisten-Blatt liefert: Standard `"tab"`. */
  fallback?: "tab" | "none";
}

function sideLeaf(workspace: Workspace, side: "right" | "left"): WorkspaceLeaf | null {
  return side === "left" ? workspace.getLeftLeaf(false) : workspace.getRightLeaf(false);
}

function tabLeaf(workspace: Workspace): WorkspaceLeaf | null {
  try {
    return workspace.getLeaf("tab");
  } catch {
    return null;
  }
}

function existingLeaf(workspace: Workspace, viewType: string, single: boolean | undefined): WorkspaceLeaf | null {
  const existing = workspace.getLeavesOfType(viewType);
  if (single === true) for (const extra of existing.slice(1)) extra.detach();
  return existing[0] ?? null;
}

async function setView(leaf: WorkspaceLeaf, viewType: string, opts: OpenMainViewOptions): Promise<void> {
  const active = opts.active ?? true;
  await leaf.setViewState(opts.state ? { type: viewType, active, state: opts.state } : { type: viewType, active });
}

/** Findet oder legt einen Tab der Ansicht `viewType` im Hauptbereich an und deckt ihn auf; `null`, wenn kein Blatt zu bekommen ist. */
export async function openMainView(workspace: Workspace, viewType: string, opts: OpenMainViewOptions = {}): Promise<WorkspaceLeaf | null> {
  let leaf = existingLeaf(workspace, viewType, opts.single);
  if (leaf === null) {
    leaf = tabLeaf(workspace);
    if (leaf === null) return null;
    await setView(leaf, viewType, opts);
  }
  if (opts.reveal !== false) await workspace.revealLeaf(leaf);
  return leaf;
}

/** Findet oder legt das Blatt der Ansicht `viewType` an und deckt es auf; `null`, wenn kein Blatt zu bekommen ist. */
export async function openSidebarView(workspace: Workspace, viewType: string, opts: OpenSidebarViewOptions = {}): Promise<WorkspaceLeaf | null> {
  let leaf = existingLeaf(workspace, viewType, opts.single);
  if (leaf === null) {
    leaf = sideLeaf(workspace, opts.side ?? "right");
    if (leaf === null && (opts.fallback ?? "tab") === "tab") leaf = tabLeaf(workspace);
    if (leaf === null) return null;
    await setView(leaf, viewType, opts);
  }
  if (opts.reveal !== false) await workspace.revealLeaf(leaf);
  return leaf;
}

/** Der gemeinsame Name des Befehls, der die Seitenansicht öffnet (Johannes 2026-12-23: jedes Plugin mit Seitenansicht hat ihn). */
export const OPEN_SIDEBAR_COMMAND_NAME_EN = "Open sidebar";
export const OPEN_SIDEBAR_COMMAND_NAME_DE = "Seitenleiste öffnen";

export interface OpenSidebarCommandOptions {
  open: () => unknown;
  /** Standard `"open-sidebar"`. Ein Plugin mit Bestandsbefehl (`open`, `open-view`, `open-panel`) behält seine Kennung: eine neue löste die Tastenkürzel. */
  id?: string;
  lang?: "en" | "de";
}

/** Meldet den Befehl an; `open` ruft typischerweise {@link openSidebarView}. */
export function addOpenSidebarCommand(plugin: Pick<Plugin, "addCommand">, opts: OpenSidebarCommandOptions): void {
  plugin.addCommand({
    id: opts.id ?? "open-sidebar",
    name: opts.lang === "de" ? OPEN_SIDEBAR_COMMAND_NAME_DE : OPEN_SIDEBAR_COMMAND_NAME_EN,
    callback: () => { void opts.open(); },
  });
}

/** Der gemeinsame Einstellungsschlüssel „Seitenleiste beim Start öffnen“. */
export const OPEN_SIDEBAR_ON_STARTUP_KEY = "openSidebarOnStartup";

export interface OpenSidebarOnStartupTexts {
  name: string;
  desc: string;
}

export const OPEN_SIDEBAR_ON_STARTUP_TEXTS_EN: OpenSidebarOnStartupTexts = { name: "Open sidebar on startup", desc: "Show the view in the sidebar when Obsidian starts." };
export const OPEN_SIDEBAR_ON_STARTUP_TEXTS_DE: OpenSidebarOnStartupTexts = { name: "Seitenleiste beim Start öffnen", desc: "Die Ansicht beim Start von Obsidian in der Seitenleiste öffnen." };

/** Die Einstellungszeile zum Schlüssel {@link OPEN_SIDEBAR_ON_STARTUP_KEY}: ein Schalter, Vorgabe aus. */
export function openSidebarOnStartupSettingDefinition(opts: { lang?: "en" | "de"; texts?: Partial<OpenSidebarOnStartupTexts> } = {}): SettingDefinitionControl {
  const base = opts.lang === "de" ? OPEN_SIDEBAR_ON_STARTUP_TEXTS_DE : OPEN_SIDEBAR_ON_STARTUP_TEXTS_EN;
  return {
    name: opts.texts?.name ?? base.name,
    desc: opts.texts?.desc ?? base.desc,
    control: { type: "toggle", key: OPEN_SIDEBAR_ON_STARTUP_KEY, defaultValue: false },
  };
}
