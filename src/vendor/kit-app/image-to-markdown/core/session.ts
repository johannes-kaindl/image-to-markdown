// vendored from obsidian-kit@0.143.0, src/apps/image-to-markdown/core/session.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Sitzung des Auftrags-Fensters: eine Sitzung, mehrere Karten (Bild oder PDF-Seite), jedes Ergebnis eine Runde. Entscheidung E5 (Chat-Kanon): Karten laufen nacheinander, je Karte ein Lauf.
// Rein: kein Obsidian, kein DOM, kein I/O. Eine Karte hat keinen eigenen Statuswert; er folgt aus ihren Runden und dem, was zuletzt geschrieben wurde.
import { activeRound, EMPTY_ROUNDS, pushRound } from "../../../kit/rounds";
import type { PanelSession, Target } from "../../../kit/panel-session";
import type { ImgCard, ImgItem } from "./img-to-md-state";

export type ImgMode = "transcript" | "description";

/** Ein Ergebnis: das Original einer Karte (`basedOn` null) oder eine Nachbesserung (`basedOn` = Runde, auf der sie aufbaut). */
export interface ImgRound {
  cardId: number;
  text: string;
  reasoning: string;
  model: string;
  /** Die Antwort endete am Token-Limit; der Teiltext ist gültig. */
  truncated: boolean;
  feedback: string;
  basedOn: number | null;
}

export interface ImgCardState {
  id: number;
  /** Die Notiz, aus der die Karte entstand. Lauf und Schreiben gehen dorthin, nicht an das Sitzungsziel: endet ein Lauf ohne Runde, übernimmt der Halter ein vorgemerktes Ziel samt Karten. */
  source: string;
  item: ImgItem;
  page?: number;
  mode: ImgMode;
  /** Platz im Lauf, in dem die Karte entstand (1-basiert) und dessen Größe. */
  index: number;
  total: number;
  /** Die Runde, die ein Schreiben ohne ausdrückliche Wahl nimmt: die jüngste, nach einem Schreiben die geschriebene. */
  chosen?: number;
  /** Die geschriebene Runde; eine neue Runde löst die Markierung. */
  written?: number;
  writtenPath?: string;
  category?: string | null;
  tags?: string[];
}

export interface ImgSession extends PanelSession<ImgRound> {
  cards: ImgCardState[];
}

export interface ImgResult {
  text: string;
  reasoning: string;
  model: string;
  truncated: boolean;
  category?: string | null;
  tags?: string[];
}

/** `open`: ohne Ergebnis (wartet, läuft, gescheitert oder abgebrochen — das sagt die Warteschlange bzw. die Fehlerliste). */
export type CardStatus = "open" | "done" | "written";

export function emptySession(target: Target): ImgSession {
  return { target, rounds: EMPTY_ROUNDS, cards: [] };
}

/** Eine Einheit je Bild, bei PDF eine je Seite des gewählten Bereichs. */
export function cardUnits(items: ImgItem[]): { item: ImgItem; page?: number }[] {
  const units: { item: ImgItem; page?: number }[] = [];
  for (const item of items) {
    if (item.kind === "pdf" && item.range) {
      for (let p = item.range.from; p <= item.range.to; p++) units.push({ item, page: p });
    } else units.push({ item });
  }
  return units;
}

/** Neue Karten hinten an (kein Ergebnis wird still ersetzt). `firstId` vergibt der Aufrufer fortlaufend. */
export function addBatch(s: ImgSession, units: { item: ImgItem; page?: number }[], mode: ImgMode, firstId: number): { session: ImgSession; ids: number[] } {
  const source = s.target.kind === "file" ? s.target.path : "";
  const added: ImgCardState[] = units.map((u, k) => ({ id: firstId + k, source, item: u.item, ...(u.page === undefined ? {} : { page: u.page }), mode, index: k + 1, total: units.length }));
  return { session: { ...s, cards: [...s.cards, ...added] }, ids: added.map((c) => c.id) };
}

export function cardById(s: ImgSession, id: number): ImgCardState | undefined {
  return s.cards.find((c) => c.id === id);
}

function withCard(s: ImgSession, id: number, patch: (c: ImgCardState) => ImgCardState): ImgSession {
  return { ...s, cards: s.cards.map((c) => (c.id === id ? patch(c) : c)) };
}

/** Hängt das Ergebnis als Runde an, wählt sie und löst die „geschrieben“-Markierung der Karte (der Pfad bleibt, ein Folge-Schreiben trifft dieselbe Notiz). */
export function pushResult(s: ImgSession, cardId: number, r: ImgResult, o: { feedback?: string; basedOn?: number | null } = {}): ImgSession {
  const rounds = pushRound(s.rounds, { cardId, text: r.text, reasoning: r.reasoning, model: r.model, truncated: r.truncated, feedback: o.feedback ?? "", basedOn: o.basedOn ?? null });
  const index = rounds.rounds.length - 1;
  return withCard({ ...s, rounds }, cardId, (c) => {
    const { written: _gone, ...rest } = c;
    return { ...rest, chosen: index, ...(r.category === undefined ? {} : { category: r.category }), ...(r.tags === undefined ? {} : { tags: r.tags }) };
  });
}

/** Die Runde, die ein Schreiben der Karte nimmt: die aktive, wenn sie zu ihr gehört, sonst `chosen`. */
export function chosenRound(s: ImgSession, cardId: number): number | null {
  const active = activeRound(s.rounds);
  if (active !== null && active.cardId === cardId) return s.rounds.active;
  return cardById(s, cardId)?.chosen ?? null;
}

export function textForWrite(s: ImgSession, cardId: number): string {
  const i = chosenRound(s, cardId);
  return i === null ? "" : (s.rounds.rounds[i]?.text ?? "");
}

export function cardStatus(s: ImgSession, c: ImgCardState): CardStatus {
  if (c.chosen === undefined) return "open";
  return c.written !== undefined && c.written === chosenRound(s, c.id) ? "written" : "done";
}

/** Liegt noch ein Ergebnis bereit, das nicht geschrieben ist? */
export function hasUnwritten(s: ImgSession): boolean {
  return s.cards.some((c) => cardStatus(s, c) === "done");
}

export function markWritten(s: ImgSession, cardId: number, round: number, path: string): ImgSession {
  return withCard(s, cardId, (c) => ({ ...c, written: round, chosen: round, writtenPath: path }));
}

export function setCardMeta(s: ImgSession, cardId: number, meta: { category?: string | null; tags?: string[] }): ImgSession {
  return withCard(s, cardId, (c) => ({ ...c, ...meta }));
}

/** Nachbesserbar sind Transkript-Karten (nicht Beschreibungen). */
export function canRefineRound(s: ImgSession, index: number): boolean {
  const r = s.rounds.rounds[index];
  return r !== undefined && cardById(s, r.cardId)?.mode === "transcript";
}

/** Was ein Nachbessern an das Modell schickt: das Original und die Kette von der Runde zurück über `basedOn`. Eine übersprungene Runde gehört nicht dazu. */
export function refineChain(s: ImgSession, index: number): { base: string; steps: { feedback: string; text: string }[] } {
  const steps: { feedback: string; text: string }[] = [];
  let r = s.rounds.rounds[index];
  while (r !== undefined && r.basedOn !== null) {
    steps.unshift({ feedback: r.feedback, text: r.text });
    r = s.rounds.rounds[r.basedOn];
  }
  return { base: r?.text ?? "", steps };
}

/** Die Sicht der Karten, die die Schreib-Aufteilung (`partitionDoneCards`) erwartet. `waiting`: Karten, die noch laufen oder anstehen. */
export function toImgCards(s: ImgSession, errors: ReadonlyMap<number, string>, waiting: ReadonlySet<number> = new Set()): ImgCard[] {
  return s.cards.map((c) => {
    const i = chosenRound(s, c.id);
    const round = i === null ? undefined : s.rounds.rounds[i];
    const status = cardStatus(s, c);
    const error = errors.get(c.id);
    const card: ImgCard = {
      item: c.item,
      ...(c.page === undefined ? {} : { page: c.page }),
      index: c.index,
      total: c.total,
      text: round?.text ?? "",
      reasoning: round?.reasoning ?? "",
      model: round?.model ?? "",
      mode: c.mode,
      status: status === "open" ? (waiting.has(c.id) ? "streaming" : "error") : status,
      ...(error === undefined ? {} : { error }),
      ...(round?.truncated ? { truncated: true } : {}),
      ...(c.writtenPath === undefined ? {} : { writtenPath: c.writtenPath }),
      ...(c.category === undefined ? {} : { category: c.category }),
      ...(c.tags === undefined ? {} : { tags: c.tags }),
    };
    return card;
  });
}
