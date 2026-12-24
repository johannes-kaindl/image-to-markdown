// vendored from obsidian-kit@0.167.0, src/obsidian/prompt-images-types.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Typen der Naht zwischen `buildPromptPanel` und der Bildwahl (`prompt-images`). Eigene Datei, damit der Rahmen nur sie importiert: ein Träger ohne Bildwahl vendort weder deren Code noch deren CSS. */
import type { App } from "obsidian";

/** Was der Rahmen der Bildwahl gibt. */
export interface ImageInputEnv {
  app: App;
  lang: "en" | "de";
  /** Lauf oder Schreiben: die Knöpfe sind gesperrt. */
  busy(): boolean;
  onError(message: string): void;
}

/** Die Bildwahl eines Fensters, wie der Rahmen sie bedient. */
export interface ImageInputView {
  /** Zeichnet Vorschau und Sperre neu. */
  render(): void;
  hasImage(): boolean;
  clear(): void;
  destroy(): void;
}

export type ImageInputStep = (parent: HTMLElement, env: ImageInputEnv) => ImageInputView;
