// vendored from code-kit@0.123.0, src/ts/pure/run-manifest.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: new in code-kit (Welle 39, kw39c; divergence run 2026-11-25, task "Schnappschuss je Lauf mit Manifest und Rückholen"). Three plugins wrote the
// same run snapshot, each with its own manifest on the users' disks:
// - obsidian-transmute `src/core/vault/snapshot.ts` (`SnapshotManifest`, `restoreDecision`) and `src/obsidian/snapshot-io.ts:21` (`writeSnapshot`), the best copy:
//   two-phase manifest, `afterHash: null` until the run is through, restore only over an unchanged file;
// - settings-assistant `src/core/snapshot.ts` and `src/obsidian/snapshots.ts:34` (a copy of transmute plus `version`, `origin` and `existed`: a file the run
//   created is deleted on restore);
// - vault-crews `src/core/ports.ts:130` (`SnapshotManifest`) and `src/core/undo-plan.ts` (`buildUndoPlan`): moves (`movedFrom`), pre-images as blobs.
// The obsidian side (folders, writing, applying) is obsidian-kit `obsidian/run-snapshot`; this module is the part without I/O.
//
// ── The format (version 2) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `{ version: 2, at, origin, meta?, entries: [{ path, movedFrom?, existed, saved, afterHash, afterAbsent? }] }`
// - `path`: where the file is after the run; `movedFrom`: where it was before, if the run moved it.
// - `existed`: the file existed before the run (at `movedFrom ?? path`). `false` means the run created it, and restoring deletes it.
// - `saved`: where the pre-image lies, relative to the run's folder (`files/<path>` in the kit layout); `null` when there is none (a created file).
// - `afterHash`: hash of what the run left, written in phase 2; `null` while the run is running or after a crash. `afterAbsent: true`: the run deleted it.
// Every path is input (the manifest is a file on disk): relative, no empty segment, no `.` or `..`, no backslash, never absolute, no segment over
// 255 characters, and never starting with `file:` (see `isSafeRunPath`). A manifest with one bad path is rejected whole (`null`), never half read.
//
// ── Old formats, read in place, never rewritten ───────────────────────────────────────────────────────────────────────────────────────────────────
// `readLegacyRunManifest(format, value)` maps the three formats that lie on users' disks today (all three plugins are in the store) onto version 2:
// "transmute" (`{at, rule, files:[{path, hits, afterHash}]}`, since 0.5.0), "settings-assistant" (`{version: 1, at, origin, files:[{path, existed,
// afterHash}]}`), "vault-crews" (`{runId, teamId, createdAt, entries:[{path, movedFrom?, existedBefore, preHash, postHash, blob}]}`). What each
// format carries beyond version 2 goes to `meta` (`rule`, `runId`, `teamId`).
//
// ── Hash: the stored form decides ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `fnv1a32Hex` (code-kit `fnv1a`). transmute and settings-assistant store it with the length in front (`"1f-0a3c…"`), vault-crews without (8 hex
// digits). `matchesStoredHash` computes the form of the stored value (a `-` means with length), so an old manifest is never read as "changed".
// New manifests store the form with length (`runTextHash`): the length makes a collision on a real edit practically impossible, which is the
// whole job of this hash.
//
// ── Restore plan ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `planRunRestore` decides per entry, from the current contents; it never writes. Decisions:
// - `restore`: the file holds exactly what the run left (or the run deleted it and it is still absent): safe.
// - `changed`: something else changed it since. `unverified`: no `afterHash` (crash before phase 2). `gone`: the run left a file that is no longer
//   there. These three are restored only when the caller releases the path (`force`), e.g. after its own dialog (vault-crews) or never (transmute).
// - `taken`: a move back would land on a path that is occupied. Never, not even with `force`: never overwrite a file there. Named limit: the
//   occupant may be the run's own (a run moved X to Y and then created a new X, or swapped two files); that is `taken` too, while the created X
//   is deleted on its own. Carrying it would make one step depend on another having run; none of the three carriers carries it either.
// - `missing`: the entry needs a pre-image it does not have. Never.
// Duplicate `path`s or `movedFrom`s make a manifest broken (`null`): two steps for one file could undo each other.
// - `done`: the file is already as before the run (a partial restore, or a created file that is gone). Nothing to do.
// The actions of a step run in this order: moves, writes, deletes (`restoreActions`).
//
// Not covered: pruning runs is `selectGfsRetention` (`rotation`) directly; folder names and the time of a run are the obsidian side's.

import { fnv1a32Hex } from "./fnv1a";
import { isRecord } from "./is-record";

export const RUN_MANIFEST_VERSION = 2;

export interface RunEntry {
  /** Where the file is after the run. */
  path: string;
  /** Where it was before, if the run moved it. */
  movedFrom?: string;
  /** It existed before the run (at `movedFrom ?? path`). `false`: the run created it. */
  existed: boolean;
  /** The pre-image, relative to the run's folder; `null` without one. */
  saved: string | null;
  /** Hash of what the run left (`runTextHash` or an old stored form); `null` until phase 2. */
  afterHash: string | null;
  /** The run deleted the file (phase 2 saw it absent). */
  afterAbsent?: true;
}

export interface RunManifest {
  version: typeof RUN_MANIFEST_VERSION;
  /** ISO time of the run. */
  at: string;
  /** Who ran it, free text (`"rule:…"`, `"vault-crews:<team>"`). */
  origin: string;
  /** Carrier data, kept as read. */
  meta?: Record<string, unknown>;
  entries: RunEntry[];
}

export type LegacyRunFormat = "transmute" | "settings-assistant" | "vault-crews";

export type RunRestoreDecision = "restore" | "changed" | "unverified" | "gone" | "taken" | "missing" | "done";

export type RunRestoreAction =
  | { op: "move"; from: string; to: string }
  | { op: "write"; path: string; saved: string }
  | { op: "delete"; path: string };

export interface RunRestoreStep {
  /** `entry.path`, the key for `force`. */
  path: string;
  decision: RunRestoreDecision;
  /** What restoring this entry does; empty for `taken`, `missing` and `done`. */
  actions: RunRestoreAction[];
}

/** The hash new manifests store: FNV-1a 32 with the length in front. */
export function runTextHash(text: string): string {
  return fnv1a32Hex(text, { withLength: true });
}

/** Does `text` match `stored`, in the stored form (with length if it has a `-`, else 8 hex digits)? */
export function matchesStoredHash(stored: string, text: string): boolean {
  return fnv1a32Hex(text, { withLength: stored.includes("-") }) === stored;
}

// `file:` at the start leaves the vault: Obsidian's desktop adapter (1.15.1, `getFullPath`) returns `path.substring(5)` for it, so `file:/abs/path` is
// written as the absolute path (review 2026-12-05). Refused exactly as the adapter checks it, lower case. Every other colon stays allowed: on macOS and
// Linux a note may be called `12:30.md`, `Q:A.md` or `File: report.md` (Obsidian only refuses to create one); this predicate also guards `capture` and
// reading a manifest, where refusing a name would stop a whole run or hide an older one. Drive and NTFS stream forms are the restoring side's to refuse,
// entry by entry (obsidian-kit `pure/vault-write-guard`).
const ADAPTER_ABSOLUTE = "file:";
/** Longest segment a file system holds, in UTF-16 units. */
const MAX_SEGMENT = 255;

/** A relative path without empty, `.`, `..` or over-long segments, without backslash, not absolute and not starting with `file:`. */
export function isSafeRunPath(path: unknown): path is string {
  if (typeof path !== "string" || path === "" || path.startsWith("/") || path.includes("\\") || path.startsWith(ADAPTER_ABSOLUTE)) return false;
  return path.split("/").every((seg) => seg !== "" && seg !== "." && seg !== ".." && seg.length <= MAX_SEGMENT);
}

const isHash = (v: unknown): v is string | null => v === null || (typeof v === "string" && v !== "");
const isTime = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));

function checkEntry(e: unknown): RunEntry | null {
  if (!isRecord(e) || !isSafeRunPath(e.path) || typeof e.existed !== "boolean" || !isHash(e.afterHash)) return null;
  if (e.movedFrom !== undefined && (!isSafeRunPath(e.movedFrom) || e.movedFrom === e.path)) return null;
  if (e.saved !== null && !isSafeRunPath(e.saved)) return null;
  if (e.afterAbsent !== undefined && (e.afterAbsent !== true || e.afterHash !== null)) return null;
  const out: RunEntry = { path: e.path, existed: e.existed, saved: e.saved, afterHash: e.afterHash };
  if (e.movedFrom !== undefined) out.movedFrom = e.movedFrom;
  if (e.afterAbsent === true) out.afterAbsent = true;
  return out;
}

/** Every entry checked; two entries with the same `path` or the same `movedFrom` make the manifest broken (two steps for one file). */
function checkEntries(list: unknown[]): RunEntry[] | null {
  const out: RunEntry[] = [];
  const paths = new Set<string>();
  const origins = new Set<string>();
  for (const e of list) {
    const c = checkEntry(e);
    if (c === null || paths.has(c.path) || (c.movedFrom !== undefined && origins.has(c.movedFrom))) return null;
    paths.add(c.path);
    if (c.movedFrom !== undefined) origins.add(c.movedFrom);
    out.push(c);
  }
  return out;
}

/** A version-2 manifest from parsed JSON, checked; `null` if anything is off (whole, never half). */
export function checkRunManifest(value: unknown): RunManifest | null {
  if (!isRecord(value) || value.version !== RUN_MANIFEST_VERSION || !isTime(value.at) || typeof value.origin !== "string") return null;
  if (!Array.isArray(value.entries) || (value.meta !== undefined && !isRecord(value.meta))) return null;
  const entries = checkEntries(value.entries);
  if (entries === null) return null;
  const out: RunManifest = { version: RUN_MANIFEST_VERSION, at: value.at, origin: value.origin, entries };
  if (value.meta !== undefined) out.meta = value.meta;
  return out;
}

/** `JSON.parse` plus `checkRunManifest`; `null` for broken JSON too. */
export function parseRunManifest(raw: string): RunManifest | null {
  try { return checkRunManifest(JSON.parse(raw)); } catch { return null; }
}

export function serializeRunManifest(manifest: RunManifest): string {
  return JSON.stringify(manifest, null, 2);
}

/** One of the three old formats (parsed JSON) as version 2; `null` if it is not that format or a path is unsafe. */
export function readLegacyRunManifest(format: LegacyRunFormat, value: unknown): RunManifest | null {
  if (!isRecord(value)) return null;
  if (format === "transmute") {
    if (!isTime(value.at) || !Array.isArray(value.files)) return null;
    const entries = checkEntries(value.files.map((f) => isRecord(f)
      // transmute saves every file before it writes (a file it cannot read stops the run), so every entry existed.
      ? { path: f.path, existed: true, saved: isSafeRunPath(f.path) ? `files/${f.path}` : null, afterHash: f.afterHash ?? null }
      : null));
    return entries && { version: RUN_MANIFEST_VERSION, at: value.at, origin: "transmute", meta: { rule: value.rule }, entries };
  }
  if (format === "settings-assistant") {
    if (value.version !== 1 || !isTime(value.at) || typeof value.origin !== "string" || !Array.isArray(value.files)) return null;
    const entries = checkEntries(value.files.map((f) => isRecord(f)
      ? { path: f.path, existed: f.existed, saved: f.existed === true && isSafeRunPath(f.path) ? `files/${f.path}` : null, afterHash: f.afterHash }
      : null));
    return entries && { version: RUN_MANIFEST_VERSION, at: value.at, origin: value.origin, entries };
  }
  // A finite number can still lie outside the Date range (`1e20`), and `toISOString` would throw: checked here, the contract is `null`.
  const created = typeof value.createdAt === "number" ? new Date(value.createdAt) : null;
  if (created === null || !Number.isFinite(created.getTime()) || !Array.isArray(value.entries)) return null;
  const entries = checkEntries(value.entries.map((e) => {
    if (!isRecord(e)) return null;
    const out: Record<string, unknown> = {
      path: e.path, existed: e.existedBefore, afterHash: e.postHash,
      saved: e.blob === null ? null : typeof e.blob === "string" && isSafeRunPath(e.blob) ? `blobs/${e.blob}` : "",
    };
    if (e.movedFrom !== undefined) out.movedFrom = e.movedFrom;
    return out;
  }));
  return entries && {
    version: RUN_MANIFEST_VERSION, at: created.toISOString(), origin: `vault-crews:${String(value.teamId)}`,
    meta: { runId: value.runId, teamId: value.teamId }, entries,
  };
}

/** Phase 2: the hash of what the run left, per path (`null`: the file is absent now). Paths not given keep `afterHash: null`. */
export function finishRunManifest(manifest: RunManifest, after: ReadonlyMap<string, string | null>): RunManifest {
  return {
    ...manifest,
    entries: manifest.entries.map((e) => {
      if (!after.has(e.path)) return e;
      const text = after.get(e.path) ?? null;
      const { afterAbsent: _drop, ...rest } = e;
      return text === null ? { ...rest, afterHash: null, afterAbsent: true } : { ...rest, afterHash: runTextHash(text) };
    }),
  };
}

/**
 * Record a move from `from` to `to` in a run, before the move happens (write-ahead). An entry that already sits at `from` moves along and keeps
 * its pre-image and its first `movedFrom`; otherwise a new entry with the pre-image `saved` (the caller saves it first, so that a later edit in the
 * same run is restorable too; vault-crews recorded a bare move without one). Moving back onto its origin removes the `movedFrom`.
 * Throws when `to` already has an entry (a file the run captured there): two entries for one path would be a broken manifest. Obsidian's rename
 * refuses an occupied target anyway; a run that deletes a file and then moves another onto its path is not covered.
 */
export function recordRunMove(manifest: RunManifest, from: string, to: string, saved: string | null): RunManifest {
  if (manifest.entries.some((e) => e.path === to)) throw new Error(`a run entry already sits at ${JSON.stringify(to)}; moving onto it is not recorded`);
  const at = manifest.entries.findIndex((e) => e.path === from);
  if (at < 0) return { ...manifest, entries: [...manifest.entries, { path: to, movedFrom: from, existed: true, saved, afterHash: null }] };
  const entries = manifest.entries.slice();
  const prior = entries[at];
  if (prior === undefined) return manifest;
  const origin = prior.movedFrom ?? (prior.existed ? from : undefined);
  const { movedFrom: _m, ...rest } = prior;
  entries[at] = origin === undefined || origin === to ? { ...rest, path: to } : { ...rest, path: to, movedFrom: origin };
  return { ...manifest, entries };
}

/**
 * The restore plan, one step per entry, in manifest order.
 * @param current path → current text (`null` or missing: no file there). Needs `path` and `movedFrom` of every entry.
 * @param saved   `saved` ref → pre-image text, for `done` (already restored); a missing ref only means "not known to be done".
 */
export function planRunRestore(
  manifest: RunManifest,
  current: Readonly<Record<string, string | null>>,
  saved: Readonly<Record<string, string>> = {},
): RunRestoreStep[] {
  const at = (p: string): string | null => (Object.prototype.hasOwnProperty.call(current, p) ? current[p] ?? null : null);
  const isSaved = (e: RunEntry, text: string | null): boolean =>
    e.saved !== null && text !== null && Object.prototype.hasOwnProperty.call(saved, e.saved) && saved[e.saved] === text;
  const byHash = (e: RunEntry, text: string): RunRestoreDecision =>
    e.afterHash === null ? "unverified" : matchesStoredHash(e.afterHash, text) ? "restore" : "changed";

  return manifest.entries.map((e): RunRestoreStep => {
    const step = (decision: RunRestoreDecision, actions: RunRestoreAction[] = []): RunRestoreStep => ({ path: e.path, decision, actions });
    const cur = at(e.path);
    const write = (path: string): RunRestoreAction[] => (e.saved === null ? [] : [{ op: "write", path, saved: e.saved }]);

    if (e.movedFrom !== undefined) {
      const old = at(e.movedFrom);
      if (cur === null && old !== null) {
        // The file is back at its origin already (a failed rename, or a partial restore): only the content is left to do.
        if (isSaved(e, old) || (e.saved === null && e.afterHash !== null && matchesStoredHash(e.afterHash, old))) return step("done");
        if (e.saved !== null && (e.afterHash === null || matchesStoredHash(e.afterHash, old))) return step(e.afterHash === null ? "unverified" : "restore", write(e.movedFrom));
        return step("taken");
      }
      if (old !== null) return step("taken");
      if (cur === null) return e.saved === null ? step("missing") : step("gone", write(e.movedFrom));
      return step(byHash(e, cur), [{ op: "move", from: e.path, to: e.movedFrom }, ...write(e.movedFrom)]);
    }

    if (!e.existed) {
      if (cur === null) return step("done");
      // the run created it and deleted it again (`afterAbsent`): what stands there now is not the run's, so nothing of it is ours to delete
      if (e.afterAbsent === true) return step("changed");
      return step(byHash(e, cur), [{ op: "delete", path: e.path }]);
    }
    if (e.saved === null) return step("missing");
    if (isSaved(e, cur)) return step("done");
    if (e.afterAbsent === true) return step(cur === null ? "restore" : "changed", write(e.path));
    if (cur === null) return step("gone", write(e.path));
    return step(byHash(e, cur), write(e.path));
  });
}

/** May this step run? `restore` always; `changed`, `unverified` and `gone` only when the caller released the path; the rest never. */
export function isRestorable(step: RunRestoreStep, force: ReadonlySet<string> = new Set()): boolean {
  if (step.actions.length === 0) return false;
  if (step.decision === "restore") return true;
  return (step.decision === "changed" || step.decision === "unverified" || step.decision === "gone") && force.has(step.path);
}

/** The actions of the restorable steps, in the order they have to run: moves, then writes, then deletes. */
export function restoreActions(steps: readonly RunRestoreStep[], force: ReadonlySet<string> = new Set()): RunRestoreAction[] {
  const all = steps.filter((s) => isRestorable(s, force)).flatMap((s) => s.actions);
  const rank = { move: 0, write: 1, delete: 2 } as const;
  return all.map((a, i) => ({ a, i })).sort((x, y) => rank[x.a.op] - rank[y.a.op] || x.i - y.i).map(({ a }) => a);
}
