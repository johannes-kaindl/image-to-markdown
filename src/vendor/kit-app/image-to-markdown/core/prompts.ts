// vendored from obsidian-kit@0.171.2, src/apps/image-to-markdown/core/prompts.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { t } from "../../../kit/i18n";
import { IMAGE_TO_MARKDOWN_STRINGS_DE, IMAGE_TO_MARKDOWN_STRINGS_EN } from "../strings";

/** Default-Vision-Prompt in der aktuellen Sprache (zur Aufrufzeit, nach setLang). */
export function defaultVisionPrompt(): string { return t("prompt.default"); }

/** Jeder je ausgelieferte Standardtext (beide Sprachen). Ein gespeicherter Wert, der einem davon gleicht, ist keine eigene Fassung: er gilt als leer und folgt späteren Updates. */
export const SHIPPED_VISION_PROMPTS: string[] = [IMAGE_TO_MARKDOWN_STRINGS_EN["prompt.default"], IMAGE_TO_MARKDOWN_STRINGS_DE["prompt.default"]].filter((text): text is string => text !== undefined);

/** Verfügbare Prompt-Presets. Reihenfolge = Dropdown-Reihenfolge; "default" zuerst.
 *  "default" nutzt den editierbaren settings.visionPrompt; die übrigen sind feste Built-ins. */
export const PROMPT_PRESETS = ["default", "tables", "handwriting", "math", "code", "mermaid"] as const;

export function isPromptPreset(id: string): boolean {
  return (PROMPT_PRESETS as readonly string[]).includes(id);
}

/** Migriert alte/unbekannte Presets (zB. entferntes "describe") nach "default".
 *  Bekannte Presets bleiben erhalten. */
export function normalizePreset(id: string): string {
  return isPromptPreset(id) ? id : "default";
}

/** Lokalisiertes Label fürs Dropdown; Fallback = id (unbekannt). */
export function promptPresetLabel(id: string): string {
  return isPromptPreset(id) ? t(`preset.label.${id}`) : id;
}

/** Lokalisierter Built-in-Prompt-Text. "" für "default" (nutzt den editierbaren Default-Text) und für
 *  unbekannte ids (verhindert, dass ein roher i18n-Key als Prompt durchsickert). */
export function builtinPromptText(id: string): string {
  if (id === "default" || !isPromptPreset(id)) return "";
  return t(`preset.prompt.${id}`);
}

/** Effektiver Prompt-Text: "default" (oder unbekannte id) → editierbarer customDefault
 *  (Fallback defaultVisionPrompt() bei leer); sonst der lokalisierte Built-in-Text. Reine Funktion. */
export function resolvePromptText(id: string, customDefault: string): string {
  if (id !== "default" && isPromptPreset(id)) return builtinPromptText(id);
  return customDefault.trim() ? customDefault : defaultVisionPrompt();
}

/** Hängt den freiwilligen Zusatz aus dem Auftragsfeld an den Prompt; leer ändert nichts. */
export function withHint(prompt: string, hint: string | undefined): string {
  const h = hint?.trim();
  return h ? `${prompt}\n\n${h}` : prompt;
}
