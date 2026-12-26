// vendored from obsidian-kit@0.171.2, src/pure/mermaid-verdict.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Prüfer für `askUntilValid` (code-kit `answer-retry`): ist die Antwort eines Modells ein Mermaid-Diagramm, das gezeichnet werden kann? Pure; das Lesen (`mermaid.parse`) wird hineingereicht
 *  (in Obsidian `createMermaidCheck` aus `obsidian/mermaid-check`). Der Satz in `problem` geht als Rückmeldung an das Modell. Zuschnitt: Welle 50, Task „Mermaid-Werkstatt“. */
import type { Verdict } from "./answer-retry";
import { errorMessage } from "./error-message";
import { listFences } from "./fences";
import { mermaidLoadsRemote } from "./safe-markdown";

/** Wirft bei einer Quelle, die Mermaid nicht lesen kann; der Wert des Versprechens wird nicht gelesen. */
export type MermaidParse = (source: string) => Promise<unknown>;

/** Mehr braucht das Modell von Mermaids Meldung nicht (sie zitiert die Quelle). */
const MAX_REASON = 600;

/** Die Quelle aus der Antwort: genau ein `mermaid`-Block (Text ringsum ist erlaubt) oder, ganz ohne Codeblock, die nackte Antwort. */
function sourceOf(answer: string): Verdict<string> {
  const fences = listFences(answer);
  const mermaid = fences.filter((f) => f.lang === "mermaid");
  if (mermaid.length > 1) return { ok: false, problem: "Answer with exactly one ```mermaid block, not several." };
  const [block] = mermaid;
  if (block === undefined && fences.length > 0) return { ok: false, problem: "Answer with one ```mermaid block; the code block in the answer is not marked as mermaid." };
  if (block !== undefined && !block.closed) return { ok: false, problem: "The ```mermaid block is not closed." };
  const source = (block === undefined ? answer : block.body).trim();
  return source === "" ? { ok: false, problem: "The answer holds no diagram." } : { ok: true, value: source };
}

/** `value` ist die Quelle ohne Zaun. Lehnt Quellen ab, die etwas von außen laden könnten (`mermaidLoadsRemote`), bevor Mermaid sie liest. Wirft nie. */
export async function mermaidVerdict(answer: string, parse: MermaidParse): Promise<Verdict<string>> {
  const source = sourceOf(answer);
  if (!source.ok) return source;
  if (mermaidLoadsRemote(source.value)) return { ok: false, problem: "The diagram must not load anything from outside: remove images and CSS url() references." };
  try {
    await parse(source.value);
  } catch (e) {
    return { ok: false, problem: `Mermaid cannot read the diagram: ${errorMessage(e).slice(0, MAX_REASON)}` };
  }
  return source;
}
