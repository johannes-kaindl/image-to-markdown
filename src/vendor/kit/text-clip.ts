// vendored from code-kit@0.123.0, src/ts/pure/text-clip.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Cut a text to a budget and say so with a marker. Pure: no I/O.
 *
 *  Origin: transmute `core/llm/prompt.ts` `sampleForPrompt` (obsidian-kit `src/apps/transmute`, Welle 42; the reviewer of the
 *  Bibliothek-Gate refused the app-local copy: the same three lines stood in a dozen places).
 *
 *  Neighbours with another promise: `clip-context` cuts around a hit on both sides; `filename-template` `clipText` trims the cut and sets no
 *  marker; `chat-archive` `chatTitle` counts code points and keeps the marker inside the limit. */

/** `text` unchanged when it has at most `maxChars` UTF-16 code units, else its first `maxChars` units followed by `marker`.
 *  The marker comes ON TOP of the budget: the result may be `maxChars + marker.length` long. A budget below zero counts as zero.
 *  The cut is at code units and can split a surrogate pair. A budget of `NaN` is no budget: the text comes back.
 *  @example capText("abcdef", 3)          // → "abc…"
 *  @example capText("abcdef", 3, "\n…")   // → "abc\n…" */
export function capText(text: string, maxChars: number, marker = "…"): string {
  // Written this way round so that `NaN`, which compares false with everything, cuts nothing.
  if (!(text.length > maxChars)) return text;
  return `${text.slice(0, Math.max(0, maxChars))}${marker}`;
}
