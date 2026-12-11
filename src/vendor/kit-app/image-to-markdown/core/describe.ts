// vendored from obsidian-kit@0.149.0, src/apps/image-to-markdown/core/describe.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { Lang } from "../../../kit/i18n";
import { splitList } from "../../../kit/split-list";

export interface ParsedDescription { category: string | null; tags: string[]; prose: string; }

/** Ausführlichkeit der Prosa; `normal` ist der Prompt der Seitenleiste (`concise`), die beiden anderen kommen nur über die Anbieter-API. */
export type DescribeProseLength = "short" | "normal" | "long";
const PROSE_ADJ: Record<DescribeProseLength, string> = { short: "one-sentence", normal: "concise", long: "detailed" };

/** Beschreiben-Prompt: fordert festes, sprach-unabhängiges Kopf-Format (literale Marker) + Prosa.
 *  Eine leere Taxonomie lässt die CATEGORY-Zeile weg (die Anbieter-API erlaubt `categories: []`). */
export function buildDescribePrompt(taxonomy: string[], lang: Lang, length: DescribeProseLength = "normal"): string {
  const list = taxonomy.join(", ");
  const proseLang = lang === "de" ? "auf Deutsch" : "in English";
  return [
    "Describe the image so it can be found later by semantic search.",
    `Respond in EXACTLY this format, replacing each instruction with your answer:`,
    ...(taxonomy.length > 0 ? [`CATEGORY: exactly one of these words: ${list}`] : []),
    `TAGS: 2-6 comma-separated free-form topic keywords`,
    `---`,
    `Here a ${PROSE_ADJ[length]} prose description ${proseLang}: what it shows, key elements, any visible text.`,
    "Output only that, without brackets around your answers. No extra commentary.",
  ].join("\n");
}

function splitHead(raw: string): { head: string[]; prose: string } {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const sep = lines.findIndex(l => l.trim() === "---");
  if (sep >= 0) return { head: lines.slice(0, sep), prose: lines.slice(sep + 1).join("\n") };
  let i = 0;
  while (i < lines.length && /^\s*(CATEGORY|TAGS)\s*:/i.test(lines[i] ?? "")) i++;
  return { head: lines.slice(0, i), prose: lines.slice(i).join("\n") };
}

/** Entfernt EIN Klammerpaar um die ganze Antwort (`<Ein Hund.>`): kleine Modelle übernehmen Vorlagen-Klammern, und
 *  Obsidian liest `<…>` in der Leseansicht als HTML. Beginnt der Inhalt wie ein HTML-Tag mit Gegenstück, bleibt er,
 *  Mit `keepAutolink` (nur im Fließtext) bleibt auch ein harmloser Autolink: http, https, mailto oder eine Mailadresse
 *  nach CommonMark. Andere Schemata (`javascript:` …) werden Text: der Bildinhalt kann das Modell lenken. */
function unwrapAngles(value: string, keepAutolink = false): string {
  const s = value.trim();
  if (!s.startsWith("<") || !s.endsWith(">")) return s;
  const inner = s.slice(1, -1);
  if (keepAutolink && (/^(?:https?|mailto):[^\s<>]+$/i.test(inner) || /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*$/i.test(inner))) return s;
  return /<\/?[a-z!]/i.test(inner) || /^\/?[a-z][a-z0-9]*>/i.test(inner) ? s : inner.trim();
}

export function parseDescription(raw: string, taxonomy: string[]): ParsedDescription {
  const { head, prose } = splitHead(raw);
  let candidate: string | null = null;
  let tags: string[] = [];
  for (const line of head) {
    const cat = /^\s*CATEGORY\s*:(.*)$/i.exec(line);
    if (cat) { candidate = unwrapAngles(cat[1] ?? "") || null; continue; }
    const tg = /^\s*TAGS\s*:(.*)$/i.exec(line);
    if (tg) tags = splitList(unwrapAngles(tg[1] ?? "")).map((x) => unwrapAngles(x));
  }
  let category: string | null = null;
  if (candidate) {
    const hit = taxonomy.find(x => x.toLowerCase() === candidate.toLowerCase().trim());
    if (hit) category = hit;
    else tags = [candidate, ...tags];
  }
  return { category, tags, prose: unwrapAngles(prose, true) };
}
