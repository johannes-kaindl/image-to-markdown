// vendored from obsidian-kit@0.167.0, src/apps/image-to-markdown/core/fm-migration.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { FrontmatterMap } from "./frontmatter-map";
import { locateFrontmatter, quoteScalar } from "../../../kit/frontmatter";
import { escapeRegExp } from "../../../kit/regexp-escape";

export type MappingChange = { field: keyof FrontmatterMap; from: string; to: string };

export function diffMappings(oldMap: FrontmatterMap, newMap: FrontmatterMap): MappingChange[] {
  const out: MappingChange[] = [];
  (Object.keys(oldMap) as (keyof FrontmatterMap)[]).forEach((field) => {
    if (oldMap[field] !== newMap[field]) out.push({ field, from: oldMap[field], to: newMap[field] });
  });
  return out;
}

function fmBlock(content: string): string | null {
  const span = locateFrontmatter(content);
  return span !== null ? span.raw : null;
}

const kEsc = escapeRegExp;

function hasKey(block: string, key: string): boolean {
  return new RegExp(`^${kEsc(key)}:`, "m").test(block);
}

/** Die „Art“-Werte stehen so in der Notiz, wie `quoteScalar` sie schreibt; Altnotizen tragen den Rohwert. */
const writtenAs = (line: string, value: string): boolean => line === value || line === quoteScalar(value);

function lineValue(block: string, key: string): string | null {
  const m = new RegExp(`^${kEsc(key)}:[ \\t]*(.*)$`, "m").exec(block);
  return m ? (m[1] ?? "").trim() : null;
}

export function isI2mNote(content: string, oldMap: FrontmatterMap): boolean {
  const block = fmBlock(content);
  if (block === null) return false;
  if (!hasKey(block, oldMap.sourceImage) && !hasKey(block, oldMap.sourcePdf)) return false;
  const kind = lineValue(block, oldMap.kindKey);
  if (kind === null) return true; // Pre-0.13-Notizen ohne kind-Zeile gehören uns
  return writtenAs(kind, oldMap.kindTranscript) || writtenAs(kind, oldMap.kindDescription);
}

export interface MigrationResult { changed: boolean; next: string; conflict: boolean }

export function migrateNoteFrontmatter(content: string, oldMap: FrontmatterMap, newMap: FrontmatterMap): MigrationResult {
  // Zaunregel von Obsidian (obsidian-kit locateFrontmatter): `close` reicht bis hinter die Zaunzeile, `full` ist der ganze Kopf.
  const span = locateFrontmatter(content);
  if (span === null) return { changed: false, next: content, conflict: false };
  const { open, raw: block, close } = span;
  const full = content.slice(0, span.bodyFrom);

  // Key-Umbenennungen (die zwei reinen Wert-Felder ausgenommen).
  const rename = new Map<string, string>();
  (Object.keys(oldMap) as (keyof FrontmatterMap)[]).forEach((f) => {
    if (f === "kindTranscript" || f === "kindDescription") return;
    if (oldMap[f] !== newMap[f]) rename.set(oldMap[f], newMap[f]);
  });

  const kindValueChanged = oldMap.kindTranscript !== newMap.kindTranscript || oldMap.kindDescription !== newMap.kindDescription;
  const keyOf = (bare: string): string | null => {
    const mm = /^([^\r\n:]+):/.exec(bare);
    return mm?.[1] ?? null;
  };

  // Ketten/Swap-Verweigerung (Idempotenz-Sicherung): benennt eine Zeile ihren Key in einen Key
  // um, der selbst Umbenennungs-Quelle ist (Ziel ∈ Domain), ist die Umschrift nicht idempotent
  // (Kette → Duplikat-Key beim Re-Run = Datenverlust; Swap → Rückkippen) → Notiz als conflict
  // überspringen. Präzise per Notiz: nur Notizen, deren Key tatsächlich in die Domain wandert.
  const domain = new Set(rename.keys());
  for (const line of block.split("\n")) {
    const k = keyOf(line.endsWith("\r") ? line.slice(0, -1) : line);
    if (k !== null && rename.has(k)) {
      const to = rename.get(k)!;
      if (to !== k && domain.has(to)) return { changed: false, next: content, conflict: true };
    }
  }

  // Kollisions-Schutz: Ziel-Key kollidiert mit bestehendem fremdem Key
  // oder zwei Umbenennungs-Quellen treffen auf denselben Ziel-Key.
  const existingKeys = new Set<string>();
  for (const line of block.split("\n")) {
    const k = keyOf(line.endsWith("\r") ? line.slice(0, -1) : line);
    if (k) existingKeys.add(k);
  }
  const targets = new Set<string>();
  for (const [from, to] of rename) {
    if (!existingKeys.has(from)) continue;   // Notiz hat diesen Key nicht → nichts umzubenennen, keine Kollision (load-bearing für idempotenten Re-Scan)
    if (existingKeys.has(to) && !rename.has(to)) return { changed: false, next: content, conflict: true };
    if (targets.has(to)) return { changed: false, next: content, conflict: true };
    targets.add(to);
  }

  const outLines = block.split("\n").map((line) => {
    const cr = line.endsWith("\r") ? "\r" : "";
    const bare = cr ? line.slice(0, -1) : line;
    const k = keyOf(bare);
    if (k === null) return line;
    const newKey = rename.get(k) ?? k;
    let rest = bare.slice(k.length); // ":" + Wert
    if (k === oldMap.kindKey && kindValueChanged) {
      const vm = /^:[ \t]*(.*)$/.exec(rest);
      if (vm) {
        const val = (vm[1] ?? "").trim();
        const nv = writtenAs(val, oldMap.kindTranscript) ? quoteScalar(newMap.kindTranscript)
                 : writtenAs(val, oldMap.kindDescription) ? quoteScalar(newMap.kindDescription)
                 : val;
        if (nv !== val) rest = `: ${nv}`;
      }
    }
    return newKey + rest + cr;
  });

  const next = open + outLines.join("\n") + close + content.slice(full.length);
  return { changed: next !== content, next, conflict: false };
}

export interface NotePlan { path: string; old: string; next: string }
export interface MigrationPlan { migrations: NotePlan[]; conflicts: string[] }

export function planMigration(
  files: { path: string; content: string }[],
  oldMap: FrontmatterMap,
  newMap: FrontmatterMap,
): MigrationPlan {
  const migrations: NotePlan[] = [];
  const conflicts: string[] = [];
  for (const f of files) {
    if (!isI2mNote(f.content, oldMap)) continue;
    const r = migrateNoteFrontmatter(f.content, oldMap, newMap);
    if (r.conflict) { conflicts.push(f.path); continue; }
    if (r.changed) migrations.push({ path: f.path, old: f.content, next: r.next });
  }
  return { migrations, conflicts };
}
