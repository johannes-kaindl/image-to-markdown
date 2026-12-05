// vendored from code-kit@0.107.0, src/ts/pure/race-abort.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Wait for a piece of work, but return early with an `AbortError` when a signal aborts.
 *
 *  New in code-kit (Welle 38, divergence run 2026-11-25), shaped by three plugins with their own copy: audio-interface
 *  `src/obsidian/plugin-api.ts:70` (best specimen: listener removed in `finally`, a late failure of the abandoned run
 *  swallowed, an already aborted signal answered without starting the work), image-to-markdown `src/ocr_provider.ts:22`
 *  (same shape; also treats an abort that lands while the work settles as an abort), and the `abortError()` that
 *  protocol-droid `src/obsidian/asset-transport.ts:14`, `src/obsidian/engine-host.ts:41` and audio-interface
 *  `src/obsidian/asset-store.ts:47` each wrote character for character (`web/asset-store` and `pure/throttle-embedder` in this
 *  kit carry a private one as well).
 *
 *  Contract of {@link raceAbort}`(work, signal)`:
 *  - without a signal it is `work()`;
 *  - an already aborted signal rejects with {@link abortError} and `work` is NOT called (an unstoppable backend is never started);
 *  - an abort while the work runs rejects at once with an `AbortError`; the work keeps running (nothing here can stop it, pass
 *    the same signal into it if it can listen), and its late result is dropped and its late rejection is handled by the race, so it never
 *    surfaces as an unhandled rejection;
 *  - abort wins a tie: if the signal is aborted by the time the race settles, the result is the `AbortError` even when the work
 *    resolved in the same turn (image-to-markdown's rule; audio-interface returned the value, which is drift, not a reason);
 *  - a rejection of the work while the signal is not aborted passes through unchanged (also an `AbortError` the work threw
 *    itself); a rejection after the abort becomes the `AbortError`;
 *  - the abort listener is removed in every exit, so a long-lived signal (one per view, reused for many calls) does not
 *    collect listeners.
 *  The `AbortError` is a fresh {@link abortError}, never `signal.reason`: the carriers all reject with
 *  `DOMException("aborted", "AbortError")`, and `web/asset-store` tells an abort apart by `instanceof DOMException`. A caller
 *  that aborts with `AbortSignal.timeout` and needs `TimeoutError` reads `signal.reason` itself.
 *
 *  Not this module: `withTimeout` (`pure/timeout`, a deadline, resolves `{ timedOut: true }` instead of rejecting) and
 *  `createRunSlot` (`pure/run-slot`, one run at a time: it owns the controller and tells a stale run by `isCurrent`/`guard`,
 *  it does not race a promise; `raceAbort(work, run.signal)` combines the two).
 *  Pure: no I/O. `DOMException` is a global of browsers, Obsidian and Node 17+; where it is missing an `Error` named
 *  `AbortError` stands in. */

/** A fresh `AbortError` (`DOMException("aborted", "AbortError")`; an `Error` with that name where `DOMException` is missing). */
export function abortError(message = "aborted"): Error {
  if (typeof DOMException === "function") return new DOMException(message, "AbortError");
  const e = new Error(message);
  e.name = "AbortError";
  return e;
}

/** `true` for an error named `AbortError` (a `DOMException`, or an `Error` given that name). */
export function isAbortError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AbortError";
}

/** Runs `work` and settles with its result, or rejects with an `AbortError` as soon as `signal` aborts; the contract is in the module header. */
export async function raceAbort<T>(work: () => Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return work();
  if (signal.aborted) throw abortError();
  let onAbort = (): void => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(abortError());
  });
  // Handled here: when the work wins (or throws synchronously), nobody awaits this promise any more.
  aborted.catch(() => undefined);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    // `Promise.race` subscribes to the work, so its late rejection after an abort is already handled (no extra `catch`;
    // measured: the mutant with one stayed green, the carriers' `running.catch` is redundant).
    const value = await Promise.race([work(), aborted]);
    if (signal.aborted) throw abortError();
    return value;
  } catch (e) {
    if (signal.aborted && !isAbortError(e)) throw abortError();
    throw e;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
