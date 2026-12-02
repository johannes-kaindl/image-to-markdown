// vendored from obsidian-kit@0.116.0, src/obsidian/sidebar-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** sidebar-view — die eigene Ansicht in einer Seitenleiste zeigen: finden oder anlegen, dann aufdecken (Welle 38, Divergenz-Lauf).
 *
 *  Vertrag: `openSidebarView(workspace, viewType, opts?) → Promise<WorkspaceLeaf | null>`.
 *  - Gibt es schon ein Blatt der Ansicht (in jeder Seitenleiste oder im Hauptbereich), bleibt es, wo es ist; die Ansicht wird **nicht** neu gesetzt (ein `setViewState` auf ein vorhandenes Blatt baut sie neu und verwirft ihren Zustand). Mit `single: true` werden weitere Blätter derselben Ansicht geschlossen, etwa die Doppel nach einem Layoutwechsel oder einem Sync des Arbeitsbereichs.
 *  - Sonst ein neues Blatt in der rechten (Standard) oder linken Seitenleiste (`getRightLeaf(false)`/`getLeftLeaf(false)`), am Telefon die Schublade. Liefert Obsidian dafür `null`, nimmt der Baustein einen neuen Tab im Hauptbereich (`fallback: "tab"`, Standard, wie finance-ledger `src/main.ts:257`); hat der Hauptbereich keine Tab-Gruppe, wirft Obsidian „No tab group found“, dann `null`. `fallback: "none"` gibt gleich `null` zurück.
 *  - Am neuen Blatt `setViewState({ type, active, state })`, danach immer `await workspace.revealLeaf(leaf)` (klappt die Seitenleiste auf und öffnet die Schublade; ohne das entsteht die Ansicht in einer eingeklappten Leiste mit 0 × 0 px, REGISTRY „Eine Sidebar-View oeffnen, die auch WIRKLICH sichtbar wird“). `reveal: false` legt nur an.
 *  - `null` heißt: kein Blatt zu bekommen. Ein Wurf von `setViewState` oder `revealLeaf` geht durch, er ist ein Fehler im Plugin (Ansicht nicht registriert), keiner des Arbeitsbereichs.
 *
 *  Grenzen: wählt den Ort nicht nach Gerät. Wer eine Ansicht am Mobilgerät als Tab statt in der Schublade will (die Chat-Ansichten), nimmt `openChatLeaf` (`chat-leaf.ts`), dessen Regel Johannes am 2026-11-02 entschieden hat. Der Rückgabewert ist das Blatt, nicht die Ansicht: die Prüfung `leaf.view instanceof MeineAnsicht` bleibt beim Plugin, das die Klasse kennt.
 *
 *  Herkunft: finance-ledger `src/main.ts:255` (Rückfall auf einen Tab, bestes Exemplar laut Divergenz-Lauf), diachronic `src/main.ts:171`, docs-mirror `src/obsidian/view.ts:177`, lingotuner `src/main.ts:315` und weitere zwölf Stellen mit demselben Ablauf; 3d-codeblocks `src/main.ts:364` (`rightSplit.expand()` statt `revealLeaf`), slide-deck `src/main.ts:218` und svg-studio `src/main.ts:246` (`setViewState` auch am vorhandenen Blatt). */
import type { Workspace, WorkspaceLeaf } from "obsidian";

export interface OpenSidebarViewOptions {
  /** Standard `"right"`. */
  side?: "right" | "left";
  /** Zustand der neuen Ansicht (`ViewState.state`); ein vorhandenes Blatt behält seinen. */
  state?: Record<string, unknown>;
  /** Standard `true`: das neue Blatt wird aktiv. */
  active?: boolean;
  /** Standard `true`: aufdecken (Seitenleiste aufklappen, Schublade öffnen). */
  reveal?: boolean;
  /** Was gilt, wenn Obsidian kein Seitenleisten-Blatt liefert: Standard `"tab"`. */
  fallback?: "tab" | "none";
  /** Standard `false`: weitere Blätter derselben Ansicht schließen. */
  single?: boolean;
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

/** Findet oder legt das Blatt der Ansicht `viewType` an und deckt es auf; `null`, wenn kein Blatt zu bekommen ist. */
export async function openSidebarView(workspace: Workspace, viewType: string, opts: OpenSidebarViewOptions = {}): Promise<WorkspaceLeaf | null> {
  const existing = workspace.getLeavesOfType(viewType);
  let leaf: WorkspaceLeaf | null = existing[0] ?? null;
  if (leaf !== null) {
    if (opts.single === true) for (const extra of existing.slice(1)) extra.detach();
  } else {
    leaf = sideLeaf(workspace, opts.side ?? "right");
    if (leaf === null && (opts.fallback ?? "tab") === "tab") leaf = tabLeaf(workspace);
    if (leaf === null) return null;
    await leaf.setViewState(opts.state ? { type: viewType, active: opts.active ?? true, state: opts.state } : { type: viewType, active: opts.active ?? true });
  }
  if (opts.reveal !== false) await workspace.revealLeaf(leaf);
  return leaf;
}
