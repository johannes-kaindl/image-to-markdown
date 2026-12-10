// vendored from code-kit@0.119.0, src/ts/pure/panel-host.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins `svg-studio/src/obsidian/panel/shell.ts` (svg-studio@0.1.4) — the state and the run of the panel shell: `session`, `offered`,
// `kept`, `noEndpoint`, `applying` (Z. 168-182), `run`/`runInner`/`stop`/`settle` (Z. 280-359), `apply` (Z. 361-390), `discard`/`startNew` (Z. 398-416)
// and the target rule of `setTarget` (Z. 580-595). The drawing (Z. 184-264 and 418-573) stays with the frame; this module is the part that has no DOM.
//
// What it is for: a panel that works on a target in rounds (`PanelSession`) has two lifetimes. The frame that draws it dies with the window; the run,
// the rounds and the half-typed instruction must outlive it (close the window during a run, open it again, find the text there and the run still going).
// The host holds exactly that, and tells whoever listens: a frame subscribes when it is built and unsubscribes when it dies; the host never knows what
// a frame looks like. Everything the frame needs to draw comes out of `session()` and `live()`.
//
// Distinct from `run-state`: that is a pure automaton for a long job (`idle | running | done | aborted | failed`) with progress and phases and NO session,
// no target, no rounds and no listeners; the caller keeps the instance. The host here owns one `PanelSession`, hands out one run at a time through
// `run-slot`, buffers what the run streams (answer, reasoning, status) and writes nothing on its own: the result of a run becomes a round of the
// session, and the file is only touched when the caller passes `write` to `accept`.
//
// Rules the host keeps (each is a test in `tests/panel-host.test.ts`):
// - One run at a time: `start` during `busy()` gives `false` and does not call `run`. The slot is used WITHOUT `supersede`.
// - Every effect after an `await` sits behind `Run.guard`: the late result of an aborted run, or of a run that ends after `destroy()`, changes neither the
//   session nor `live()` and calls no listener.
// - The host does not throw to the outside (apart from a programming error of the caller): a throw of `run` becomes status `error`, a throw of `write`
//   becomes `{ ok: false, message }` with the lock released, a throw of a listener is caught and swallowed (a broken frame must not stop the host).
// - The draft (the text of the instruction field) stays on error, abort and `no-endpoint` and is cleared only by a result that is a round, and then only
//   if it is still the sent instruction (since 0.91.0: text typed during the run stays, B11). A run that
//   `start` was given an `exec` for (a hint the panel offers, such as a repair) did not come from the field, so it neither takes over nor clears the draft.
// - After `accept` ok a fresh session begins on `offered ?? retarget ?? old target`, in that order: the offered target was chosen by the person, the
//   `retarget` only keeps the fingerprint of a block current.
// - A second `accept` without an `await` in between writes once (`applying` is set before the first suspension).
// - `destroy()` aborts, discards and silences: afterwards every call is without effect and no listener is called.
// - The queue (since 0.106.0, for "one session, several targets, one run per target"): `enqueue` runs the targets one after the other, each as its own run on the session the run before
//   left behind; "one run at a time" stays. There is no gap between two targets: `running()` stays true and nothing else can start, replace the session or write in between.
//   `abortCurrent` aborts only the running target (the next one starts), `abortAll` (and `abort`) also drops the waiting ones. A target whose run fails or answers aborted does not stop
//   the queue; `no-endpoint` does (every following target would meet the same state), the rest is marked aborted. The session target is not moved to the queued target: the run reads
//   `call.queued.target`. An offer made during the queue is held until it is drained. The finished queue stays readable until the next `enqueue` on an idle host, `start`, `discard`,
//   `startNew`, a successful `accept` or `destroy`. The draft: `enqueue` with `instruction` (and without `exec`) takes it over like `start`; it is cleared only when every target of
//   that batch is done and the draft is still the instruction, and stays on any failure or abort. Without `instruction` the draft is not touched.
//
// Purity: no `obsidian`, no DOM, no timer, no I/O; `write` and `run` are the caller's.

import { createRunSlot, type Run } from "./run-slot";
import { sameTarget, type PanelSession, type Target } from "./panel-session";

/** The phase of a status line (the same five as `StatusPhase` in obsidian-kit's `status-indicator`). */
export type HostStatusPhase = "idle" | "checking" | "ok" | "error" | "warning";

/** What a run reports while it streams. Every call is buffered in `PanelHost.live()` and passed on to the listeners; after the run was aborted or
 *  the host destroyed, a call has no effect. */
export interface HostRunIo {
  /** The run begins: buffers cleared, status "checking" with `strings.running(model)`. */
  start(): void;
  /** Clears the answer and the reasoning (a retry inside the run starts the text again). */
  clearAnswer(): void;
  onToken(text: string): void;
  onReasoning(text: string): void;
  /** What was streamed as the answer so far was thinking after all (a model that writes its thinking into the content without an opener): the answer is emptied, the reasoning stays. */
  onContentReset(): void;
  setStatus(phase: HostStatusPhase, text: string): void;
}

/** What `run` gets. `session` is the session at the start; the result carries the next one. `queued` is set for a run of the queue (since 0.106.0). */
export interface HostRunCall<S> {
  session: S;
  instruction: string;
  signal: AbortSignal;
  model: string;
  io: HostRunIo;
  queued?: HostQueueCall;
}

/** The queued target a run works on. `target` is the object that was passed to `enqueue` (same reference, so a caller can map it back to its card);
 *  `index` and `total` are the place in the queue when the run started (0-based). */
export interface HostQueueCall {
  id: number;
  target: Target;
  index: number;
  total: number;
}

/** The state of one target of the queue. */
export type HostQueueState = "waiting" | "running" | "done" | "aborted" | "error";

/** One target of the queue. `id` is unique per host. `message`: the result message of `done`, the error or the `no-endpoint` detail of `error`,
 *  `strings.aborted` of `aborted`, empty otherwise. */
export interface HostQueueEntry {
  id: number;
  target: Target;
  state: HostQueueState;
  message: string;
}

export interface HostEnqueueOptions<S> {
  /** The instruction every target of this batch gets (default empty). Given, it is taken over as the draft like with `start`; left out, the draft is not touched. */
  instruction?: string;
  /** Runs this instead of `options.run` for every target of the batch; the draft is not touched. */
  exec?: (call: HostRunCall<S>) => Promise<HostRunResult<S>>;
}

/** How a run ended. `ok` carries the session with the new round; the others change nothing but status (and `noEndpoint` for the third). */
export type HostRunResult<S> =
  | { ok: true; session: S; message: string }
  | { ok: false; kind: "aborted" }
  | { ok: false; kind: "no-endpoint"; detail: string }
  | { ok: false; kind: "error"; message: string };

/** What `write` of `accept` answers. Structurally the same as obsidian-kit's `AcceptOutcome`. `retarget`: the target the written result now is. */
export type HostAcceptOutcome = { ok: true; message: string; retarget?: Target } | { ok: false; message: string };

/** The buffer of the run (and the state a frame draws that is not the session). */
export interface HostLive {
  answer: string;
  reasoning: string;
  status: { phase: HostStatusPhase; text: string };
  model: string;
  /** The detail of a `no-endpoint` result, `null` when there is none (or the model line reported a reachable list: `clearNoEndpoint`). */
  noEndpoint: string | null;
  draft: string;
}

/** What changed: `session` (session object replaced), `target` (offered target, `kept`), `run` (a run began or ended), `live` (buffer, status,
 *  `noEndpoint`), `apply` (the write lock changed), `queue` (since 0.106.0: the queue or the state of one of its targets). One change can report
 *  several. `setDraft` reports nothing: the frame is its source. */
export type HostEvent = "session" | "target" | "run" | "live" | "apply" | "queue";

export interface PanelHostOptions<S> {
  /** A fresh session on a target (no rounds). */
  fresh(target: Target): S;
  /** The run. Standard for `start` without `exec`. Must pass `signal` on and write only through `io`; the result becomes the next session. */
  run(call: HostRunCall<S>): Promise<HostRunResult<S>>;
  /** The model name the run uses now (shown in the running status and in `live()`). */
  model(): string;
  strings: { running(model: string): string; aborted: string; noEndpoint: string };
}

export interface PanelHost<S extends PanelSession<unknown>> {
  session(): S;
  /** `false` and without effect during a run and while writing. */
  setSession(s: S): boolean;
  /** Station 1: a target is offered. Without rounds and without a run it applies at once; otherwise it is held (`kept`) and `discard` takes it. */
  offer(target: Target): void;
  offered(): Target | null;
  kept(): boolean;
  /** Fresh session on `offered ?? current target`; `false` and without effect when `busy()`. The confirmation is the frame's business. */
  discard(): boolean;
  /** Fresh session on `{ kind: "new" }`; `false` when `busy()`. */
  startNew(): boolean;
  /** Sets the status from outside (a slot's `ctx.setStatus`, the model line's error); reports `live`. */
  setStatus(phase: HostStatusPhase, text: string): void;
  /** The model line reports a reachable list: a `no-endpoint` from before no longer holds. Reports `live`. */
  clearNoEndpoint(): void;
  /** A run is going, or the queue is switching from one target to the next. */
  running(): boolean;
  applying(): boolean;
  /** `running() || applying()` */
  busy(): boolean;
  setDraft(text: string): void;
  /** Starts a run. `false` when `busy()`, the host is destroyed, or the target is of kind `other`. An empty instruction starts. With `exec` that function runs instead of `options.run`. */
  start(instruction: string, exec?: (call: HostRunCall<S>) => Promise<HostRunResult<S>>): boolean;
  /** Aborts everything: the run (signal fired, status idle with `strings.aborted`) and the waiting targets of the queue; without a run nothing happens. Same as `abortAll`. */
  abort(): void;
  /** Since 0.106.0: puts targets into the queue and starts the first one if the host is idle; during a queue they are appended. `false` and without effect when the list is empty,
   *  a target is of kind `other`, a plain run (`start`) or a write is going, or the host is destroyed. */
  enqueue(targets: readonly Target[], options?: HostEnqueueOptions<S>): boolean;
  /** Since 0.106.0: aborts only the running target of the queue (signal fired), the next waiting one starts; without a queue it is `abort`. Without a run nothing happens. */
  abortCurrent(): void;
  /** Since 0.106.0: drops the waiting targets and aborts the running one; without a queue it is `abort`. */
  abortAll(): void;
  /** Since 0.106.0: the targets of the queue in order, a copy; empty without a queue. */
  queue(): HostQueueEntry[];
  /** Since 0.106.0: one call per change of a target's state (waiting, running, done, aborted, error) with a copy of its entry. Returns the unsubscribe. */
  onTarget(listener: (entry: HostQueueEntry) => void): () => void;
  /** Writes through the caller's `write`. `null` when there is nothing to do: no round, a run, a write already going, or destroyed. */
  accept(write: (s: S) => Promise<HostAcceptOutcome>): Promise<HostAcceptOutcome | null>;
  /** A copy of the buffer; a change of it is not seen through the returned object. */
  live(): HostLive;
  subscribe(listener: (event: HostEvent) => void): () => void;
  listeners(): number;
  /** Resolves when no run and no write is going (also those that started while waiting, so also when the queue is drained). */
  settled(): Promise<void>;
  /** Aborts, discards the session and the buffers, silences. Afterwards every call is without effect. */
  destroy(): void;
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function createPanelHost<S extends PanelSession<unknown>>(o: PanelHostOptions<S>, initial?: S): PanelHost<S> {
  let session: S = initial ?? o.fresh({ kind: "new" });
  let offered: Target | null = null;
  let kept = false;
  let noEndpoint: string | null = null;
  let applying = false;
  let destroyed = false;
  let answer = "";
  let reasoning = "";
  let draft = "";
  let status: { phase: HostStatusPhase; text: string } = { phase: "idle", text: "" };
  let pending: Promise<void> = Promise.resolve();
  const slot = createRunSlot();
  const listeners = new Set<{ fn: (event: HostEvent) => void }>();
  const targetListeners = new Set<{ fn: (entry: HostQueueEntry) => void }>();
  /** One batch of `enqueue`: the draft rule is per batch. */
  interface Batch { instruction: string; ownsDraft: boolean; exec: ((call: HostRunCall<S>) => Promise<HostRunResult<S>>) | undefined }
  interface Item { entry: HostQueueEntry; batch: Batch }
  let items: Item[] = [];
  /** The item of the running run; `null` for a plain run (and without a run). */
  let current: Item | null = null;
  /** True while the host moves between two targets or announces a change of the queue: it counts as running, so that no listener can start or write into the gap. */
  let switching = false;
  let nextId = 1;

  function emit(...events: HostEvent[]): void {
    if (destroyed) return;
    for (const event of events) {
      for (const l of Array.from(listeners)) {
        try {
          l.fn(event);
        } catch {
          // A broken frame must not stop the host (nor the other frames).
        }
      }
    }
  }

  function emitTarget(item: Item): void {
    if (destroyed) return;
    for (const l of Array.from(targetListeners)) {
      try {
        l.fn({ ...item.entry });
      } catch {
        // A broken listener must not stop the host.
      }
    }
  }

  /** Runs `fn` with the host counting as running (see `switching`). */
  function locked(fn: () => void): void {
    const before = switching;
    switching = true;
    try { fn(); } finally { switching = before; }
  }

  const running = (): boolean => slot.running() || switching;
  const waitingItems = (): Item[] => items.filter((i) => i.entry.state === "waiting");
  function mark(item: Item, state: HostQueueState, message: string): void {
    item.entry.state = state;
    item.entry.message = message;
  }
  /** Clears a finished queue; returns whether there was one. */
  function dropQueue(): boolean {
    if (items.length === 0) return false;
    items = [];
    return true;
  }
  /** Marks every waiting target aborted and reports it. */
  function dropWaiting(): void {
    for (const item of waitingItems()) {
      if (item.entry.state !== "waiting") continue; // a listener of an earlier one already did it
      mark(item, "aborted", o.strings.aborted);
      emitTarget(item);
    }
  }
  /** The draft of a batch goes when every target of it is done and it is still what was sent. */
  function settleDraft(batch: Batch): void {
    if (batch.ownsDraft && draft === batch.instruction && items.every((i) => i.batch !== batch || i.entry.state === "done")) draft = "";
  }

  /** Starts the next waiting target if the slot is free. */
  function advance(): boolean {
    if (destroyed || applying || switching || slot.running()) return false;
    const item = waitingItems()[0];
    if (item === undefined) return false;
    const r = slot.begin();
    if (r === null) return false;
    begin(item.batch.instruction, item.batch.exec ?? ((call) => o.run(call)), false, r, item);
    return true;
  }

  const roundCount = (): number => session.rounds.rounds.length;
  const setStatusInner = (phase: HostStatusPhase, text: string): void => { status = { phase, text }; };

  /** A target held back during the run applies now if no round is open (shell.ts `settle`). Returns whether something changed. */
  function settle(): boolean {
    if (offered === null || roundCount() > 0) return false;
    session = { ...session, target: offered };
    offered = null;
    kept = false;
    return true;
  }

  function resetBuffers(): void {
    answer = "";
    reasoning = "";
  }

  function begin(instruction: string, exec: (call: HostRunCall<S>) => Promise<HostRunResult<S>>, ownsDraft: boolean, r: Run, item: Item | null): void {
    noEndpoint = null;
    resetBuffers();
    setStatusInner("checking", o.strings.running(o.model()));
    current = item;
    if (item !== null) mark(item, "running", "");
    const io: HostRunIo = {
      start: () => { r.guard(() => { resetBuffers(); setStatusInner("checking", o.strings.running(o.model())); emit("live"); }); },
      clearAnswer: () => { r.guard(() => { resetBuffers(); emit("live"); }); },
      onToken: (text) => { r.guard(() => { answer += text; emit("live"); }); },
      onReasoning: (text) => { r.guard(() => { reasoning += text; emit("live"); }); },
      onContentReset: () => { r.guard(() => { answer = ""; emit("live"); }); },
      setStatus: (phase, text) => { r.guard(() => { setStatusInner(phase, text); emit("live"); }); },
    };
    const queued: HostQueueCall | undefined = item === null ? undefined : { id: item.entry.id, target: item.entry.target, index: items.indexOf(item), total: items.length };
    // `pending` is set before anything is reported: a listener that aborts here starts the next run, whose `pending` must not be overwritten by this one.
    let done: () => void = () => undefined;
    pending = new Promise<void>((resolve) => { done = resolve; });
    if (item !== null) {
      emitTarget(item);
      emit("queue");
    }
    emit("run", "live");
    void (async () => {
      try {
        const res = await exec({ session, instruction, signal: r.signal, model: o.model(), io, ...(queued === undefined ? {} : { queued }) });
        r.guard(() => {
          if (item !== null) {
            if (res.ok) mark(item, "done", res.message);
            else if (res.kind === "aborted") mark(item, "aborted", o.strings.aborted);
            else if (res.kind === "no-endpoint") mark(item, "error", res.detail);
            else mark(item, "error", res.message);
            if (res.ok) settleDraft(item.batch);
          }
          if (res.ok) {
            session = res.session;
            answer = "";
            setStatusInner("ok", res.message);
            // Only the draft that was SENT is cleared: what the person typed into the field during the run stays (B11, lingotuner GUI smoke 2026-11-25:
            // the clear took text typed while the model ran). A draft typed back to exactly the sent text is what was sent, and goes.
            if (ownsDraft && draft === instruction) draft = "";
            emit("session", "live");
          } else if (res.kind === "aborted") {
            setStatusInner("idle", o.strings.aborted);
            emit("live");
          } else if (res.kind === "no-endpoint") {
            noEndpoint = res.detail;
            setStatusInner("error", o.strings.noEndpoint);
            emit("live");
          } else {
            setStatusInner("error", res.message);
            emit("live");
          }
          if (item !== null) {
            emitTarget(item);
            if (!res.ok && res.kind === "no-endpoint") dropWaiting();
          }
        });
      } catch (e) {
        // The panel never hangs: every throw becomes status.
        r.guard(() => {
          if (item !== null) mark(item, "error", messageOf(e));
          setStatusInner("error", messageOf(e));
          emit("live");
          if (item !== null) emitTarget(item);
        });
      } finally {
        // Only a run that was still the current one ends the run for the listeners; an aborted or superseded run, or one that ends after `destroy`, is silent.
        const wasCurrent = r.isCurrent();
        r.finish();
        if (wasCurrent && !destroyed) {
          current = null;
          // The next target starts before anything is reported, so nothing can step in between.
          if (!advance()) {
            const moved = settle();
            emit(...(item === null ? [] : (["queue"] as const)), "run", ...(moved ? (["target", "session"] as const) : []));
          }
        }
        done();
      }
    })();
  }

  const host: PanelHost<S> = {
    session: () => session,
    setSession(s) {
      if (destroyed || running() || applying) return false;
      session = s;
      emit("session");
      return true;
    },
    offer(target) {
      if (destroyed) return;
      let moved = false;
      // Without rounds (and without a run) the offered target applies at once; with rounds or during a run the old one stays.
      if (!running() && roundCount() === 0 && session.target !== target) {
        session = { ...session, target };
        moved = true;
      }
      kept = !sameTarget(session.target, target);
      offered = kept ? target : null;
      emit("target", ...(moved ? (["session"] as const) : []));
    },
    offered: () => offered,
    kept: () => kept,
    discard() {
      if (destroyed || running() || applying) return false;
      session = o.fresh(offered ?? session.target);
      kept = false;
      offered = null;
      resetBuffers();
      setStatusInner("idle", "");
      emit(...(dropQueue() ? (["queue"] as const) : []), "session", "target", "live");
      return true;
    },
    startNew() {
      if (destroyed || running() || applying) return false;
      session = o.fresh({ kind: "new" });
      kept = false;
      offered = null;
      resetBuffers();
      setStatusInner("idle", "");
      emit(...(dropQueue() ? (["queue"] as const) : []), "session", "target", "live");
      return true;
    },
    setStatus(phase, text) {
      if (destroyed) return;
      setStatusInner(phase, text);
      emit("live");
    },
    clearNoEndpoint() {
      if (destroyed) return;
      noEndpoint = null;
      emit("live");
    },
    running,
    applying: () => applying,
    busy: () => running() || applying,
    setDraft(text) {
      if (destroyed) return;
      draft = text;
    },
    start(instruction, exec) {
      // `noEndpoint` does NOT block: the state is judged anew before every start, otherwise the empty state would be a dead end.
      if (destroyed || applying || switching || session.target.kind === "other") return false;
      // One run: `begin()` without `supersede` gives `null` during a run, and that is the only place the rule lives.
      const r = slot.begin();
      if (r === null) return false;
      if (exec === undefined) draft = instruction;
      const cleared = dropQueue();
      begin(instruction, exec ?? ((call) => o.run(call)), exec === undefined, r, null);
      // After `begin`: a listener that aborts on this event then meets the run as it stands.
      if (cleared) emit("queue");
      return true;
    },
    abort() {
      host.abortAll();
    },
    enqueue(targets, options) {
      if (destroyed || applying || targets.length === 0 || targets.some((t) => t.kind === "other")) return false;
      // A plain run is going: the queue does not wait behind it.
      if (slot.running() && current === null) return false;
      const instruction = options?.instruction ?? "";
      const ownsDraft = options?.instruction !== undefined && options.exec === undefined;
      const batch: Batch = { instruction, ownsDraft, exec: options?.exec };
      const idle = !running() && waitingItems().length === 0;
      locked(() => {
        if (idle) items = [];
        if (ownsDraft) draft = instruction;
        const added = targets.map((target): Item => ({ entry: { id: nextId++, target, state: "waiting", message: "" }, batch }));
        items = [...items, ...added];
        for (const item of added) if (item.entry.state === "waiting") emitTarget(item);
        emit("queue");
      });
      advance();
      return true;
    },
    abortCurrent() {
      if (destroyed || !slot.running()) return;
      const item = current;
      if (item === null) {
        host.abortAll();
        return;
      }
      // The result of this target is already in: the run is only wrapping up.
      if (item.entry.state !== "running") return;
      locked(() => {
        slot.abort();
        current = null;
        resetBuffers();
        mark(item, "aborted", o.strings.aborted);
        emitTarget(item);
      });
      if (advance()) return;
      setStatusInner("idle", o.strings.aborted);
      const moved = settle();
      emit("queue", "run", "live", ...(moved ? (["target", "session"] as const) : []));
    },
    abortAll() {
      if (destroyed) return;
      // A run whose result is already in is not aborted any more (it is only wrapping up).
      const live = slot.running() && (current === null || current.entry.state === "running");
      const waiting = waitingItems().length > 0;
      if (!live && !waiting) return;
      const item = current;
      locked(() => {
        if (live) {
          slot.abort();
          current = null;
          if (item !== null) {
            mark(item, "aborted", o.strings.aborted);
            emitTarget(item);
          }
        }
        dropWaiting();
      });
      if (!live) {
        emit("queue");
        return;
      }
      setStatusInner("idle", o.strings.aborted);
      const moved = settle();
      emit(...(items.length > 0 ? (["queue"] as const) : []), "run", "live", ...(moved ? (["target", "session"] as const) : []));
    },
    queue: () => items.map((i) => ({ ...i.entry })),
    onTarget(listener) {
      if (destroyed) return () => undefined;
      const entry = { fn: listener };
      targetListeners.add(entry);
      return () => { targetListeners.delete(entry); };
    },
    async accept(write) {
      if (destroyed || roundCount() === 0 || applying || running()) return null;
      applying = true;
      emit("apply");
      const work = (async (): Promise<HostAcceptOutcome> => {
        let outcome: HostAcceptOutcome;
        try {
          outcome = await write(session);
        } catch (e) {
          outcome = { ok: false, message: messageOf(e) };
        }
        if (destroyed) return outcome;
        try {
          if (outcome.ok) {
            // The written target carries the new text: without `retarget` the fingerprint of a block would be stale. During the write target and rounds
            // are locked; an offer that came meanwhile was chosen by the person and goes first.
            session = o.fresh(offered ?? outcome.retarget ?? session.target);
            kept = false;
            offered = null;
            resetBuffers();
            setStatusInner("ok", outcome.message);
            emit(...(dropQueue() ? (["queue"] as const) : []), "session", "target", "live");
          } else {
            setStatusInner("error", outcome.message);
            emit("live");
          }
        } finally {
          applying = false;
          emit("apply");
        }
        return outcome;
      })();
      pending = work.then(() => undefined);
      return work;
    },
    live: () => ({ answer, reasoning, status: { ...status }, model: o.model(), noEndpoint, draft }),
    subscribe(listener) {
      if (destroyed) return () => undefined;
      const entry = { fn: listener };
      listeners.add(entry);
      return () => { listeners.delete(entry); };
    },
    listeners: () => listeners.size,
    async settled() {
      let p: Promise<void>;
      do {
        p = pending;
        await p;
      } while (p !== pending);
    },
    destroy() {
      if (destroyed) return;
      slot.abort();
      session = o.fresh({ kind: "new" });
      offered = null;
      kept = false;
      noEndpoint = null;
      resetBuffers();
      draft = "";
      applying = false;
      destroyed = true;
      items = [];
      current = null;
      listeners.clear();
      targetListeners.clear();
    },
  };
  return host;
}
