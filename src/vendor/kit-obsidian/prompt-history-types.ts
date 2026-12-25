// vendored from obsidian-kit@0.171.0, src/obsidian/prompt-history-types.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Typen der Naht zwischen `buildPromptPanel` und dem Auftrags-Verlauf (`prompt-history`). Eigene Datei, damit der Rahmen nur sie importiert: ein Träger ohne Verlauf vendort weder dessen Code noch dessen CSS. */
import type { App } from "obsidian";
import type { PanelSession } from "../kit/panel-session";

/** Was der Rahmen dem Verlauf gibt. */
export interface PromptHistoryEnv {
  app: App;
  lang: "en" | "de";
  session(): PanelSession<unknown>;
  /** `false`: im Lauf oder beim Schreiben abgelehnt. */
  setSession(next: PanelSession<unknown>): boolean;
  setStatus(phase: "idle" | "ok" | "error", text: string): void;
  /** Stellt einen früheren Auftrag ins Feld; Getipptes geht dabei nicht verloren (er wird angehängt). */
  takeInstruction(text: string): void;
}

/** Der Verlauf eines Fensters, wie der Rahmen ihn bedient. */
export interface PromptHistoryView {
  /** Zeigt oder verbirgt den Knopf nach der Einstellung. */
  render(): void;
  /** Öffnet den Dialog; `false`, wenn der Verlauf aus ist. */
  open(): boolean;
}

export type PromptHistoryStep = (parent: HTMLElement, env: PromptHistoryEnv) => PromptHistoryView;
