// vendored from obsidian-kit@0.171.0, src/pure/quiet-code.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Fremder Text, der als Code in einer Notiz steht (Codeblock oder Backticks) und dort Text bleiben soll.
 *
 *  Ein Zaun hält Einbettungen, HTML und Block-Prozessoren ab. Es gibt aber Plugins, die jedes Code-Element lesen, wenn sein getrimmter Text mit `=` oder `$=`
 *  beginnt; die Sprache am Zaun ändert daran nichts. Ein unsichtbares U+2060 davor genügt: `trim()` nimmt es nicht weg.
 *
 *  Nur für Text, der Text ist. Ein Block, den ein Leser wieder zerlegt (`svg`, `mermaid`, JSON), bekommt es nicht: dort stünde ein Zeichen zu viel.
 *  Grenze: Ein selbst eingestellter anderer Anfang als `=` und `$=` ist nicht gedeckt. */

const HOLD = "\u2060";
/** `\s` und `trim()` meinen dieselben Zeichen (auch NBSP und BOM). U+0000 dazu: es kommt bis in den Codeblock, erst der HTML-Leser lässt es weg. */
const READ_AS_EXPRESSION = /^[\s\0]*(?:\$\0*)?=/;

/** Der Inhalt eines Codeblocks. Das Zeichen steht in einer eigenen Zeile darüber, der Text selbst bleibt Zeichen für Zeichen gleich. */
export function quietBlock(text: string): string {
  return READ_AS_EXPRESSION.test(text) ? `${HOLD}\n${text}` : text;
}

/** Der Inhalt zwischen Backticks. Das Zeichen steht direkt davor. */
export function quietSpan(text: string): string {
  return READ_AS_EXPRESSION.test(text) ? `${HOLD}${text}` : text;
}
