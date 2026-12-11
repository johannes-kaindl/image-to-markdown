// vendored from obsidian-kit@0.149.0, src/obsidian/redline.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Redline (Diff-Ansicht auf Wortebene): ein Text mit durchgestrichener Löschung und unterstrichener Einfügung in EINER Spalte, damit es
 * auf dem iPhone trägt. Gebaut für Diachronic (Prüfkarten und Vergleichsansicht), containerunabhängig: der Baustein füllt einen
 * Elternknoten, ein Modal, eine Karte oder eine Seitenleiste entscheiden selbst, wo er steht.
 *
 * ## Herkunft und Abgrenzung (Dach-AGENTS Kit-first, „Bibliothek ab Eins“)
 *
 * Vier Diff-Modale bauen eigene Zeilen-Darstellungen ohne gemeinsames Modul: image-to-markdown `src/diff_modal.ts`, koda-agent
 * `src/obsidian/confirm-write.ts:35`, json-editor `src/obsidian/RepairModal.ts:134-155` (Zwei-Spalten, `diff-view.ts:13` `sideBySide`),
 * wikijs-maintainer `src/obsidian/conflict-modal.ts`. Sie rechnen **Zeilen** (`code-kit` `diffLines`, Klassen `ctx`/`add`/`del`) und
 * färben die Zeile; dieses Modul zeigt **Segmente innerhalb des Textes**. Sie können darauf umsteigen, indem sie ihre Zeilen als
 * Segmente übergeben (`ctx` → `same`, `add` → `ins`, `del` → `del`, die Zeilenenden bleiben erhalten); das ist eine Folge-Task beim
 * Master, hier wird kein Konsument umgestellt. Die Darstellungsregel (alt durchgestrichen, neu hervorgehoben, Farbe nie allein)
 * stammt aus obsidian-transmute `styles.css:131-180`, dort mit Hintergrundfarben; hier trägt die **Form** die Art der Änderung
 * (Durchstreichen, Unterstreichen), die Farbe ist nur Zugabe (WCAG 1.4.1, Rot-Grün-Schwäche).
 *
 * ## Verhalten
 *
 * - **Eingabe sind Segmente**, nicht Texte: `{ kind: "same" | "del" | "ins", text, author? }`. `code-kit` `word-diff`
 *   (`wordDiffSegments`) liefert `DiffSegment` (`kind`, `text`) und passt ohne Umbau (`author` ist optional).
 * - **Aufbau:** `<div class="okit-redline">` mit `<span>` (gleich), `<del class="okit-redline-del">` und `<ins class="okit-redline-ins">`.
 *   Zeilenumbrüche im Text bleiben erhalten (`white-space: pre-wrap`).
 * - **`colorByAuthor`** (Default `false`): aus → alle Löschungen und alle Einfügungen tragen dieselbe Farbe nach Art (Einfügung
 *   `--color-blue`, Löschung `--color-orange`); an → `del`/`ins` bekommen `data-author="<Platz>"` und die Farbe des Platzes
 *   (`--color-blue`, `--color-orange`, `--color-purple`, `--color-cyan`, `--color-yellow`, `--color-pink`; kein Rot-Grün-Paar). Die Form bleibt in
 *   beiden Fällen dieselbe. Ein Segment ohne `author` (oder außerhalb 0–5) behält die Farbe nach Art.
 * - **`labels`** für Screenreader: `del`/`ins` bekommen `aria-label="<Beschriftung>: <Text>"`. Ohne `labels` kein `aria-label`
 *   (`<del>`/`<ins>` tragen ihre Rolle selbst, die Beschriftung kommt vom Aufrufer, nie vom Kit — kein `t()` im Kit).
 * - **`authorLabel`** (Welle 36, k9c): die zweite Spur neben der Farbe. Ein `del`/`ins` mit Namen trägt `title="Gelöscht von X"` bzw. `"Eingefügt von X"` (Texte aus `strings`, EN/DE) und **kein** `aria-label`:
 *   Chromium macht den `title` zur Beschreibung des Knotens (Rolle `deletion`/`insertion`, Inhalt bleibt Inhalt), die Zugänglichkeitsprüfung sieht den Satz einmal; mit `aria-label` zusätzlich stand er zweimal im Baum (Name und Beschreibung, gemessen 1.15.1).
 *   Das `aria-label` aus `labels` entfällt für dieses Segment, weil `title` dessen Aussage (die Art) mitbringt. Sichtbar ändert sich nichts. Ohne `authorLabel` (auch leer) bleibt alles wie bisher.
 * - **Das Modul zeichnet nicht neu:** wer die Segmente ändert, leert den Elternknoten und ruft `renderRedline` erneut.
 *
 * ## Unsichtbare und richtungsändernde Zeichen (Welle 45)
 *
 * Ein Vorschlag, der nur ein Nullbreiten-Zeichen einfügt, sah in der Prüfung leer aus, ein Bidi-Zeichen ordnete den Text ringsum um, und ein Wechsel zwischen NFC und NFD zeigte zweimal dasselbe Wort.
 * - **Richtungszeichen** (U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069) stehen in **jedem** Segment nicht als Zeichen im DOM, sondern als Marke `U+202E` (`.okit-redline-char`, gerahmt, Name im `title`).
 * - **Übrige unsichtbare Zeichen** (Steuerzeichen außer Tab und Zeilenende, `\p{Cf}`, U+2028, U+2029, Hangul-Füller, Variationsselektoren U+FE00–U+FE0F und U+E0100–U+E01EF, U+034F, der Etiketten-Block U+E0000–U+E007F) werden nur in
 *   **Löschungen und Einfügungen** zur Marke; unveränderter Text bleibt, wie er ist (persischer Text braucht U+200C). Immer stehen bleiben: ein Emoji-Verbinder zwischen zwei Bildzeichen, ein einzelnes U+FE0E oder U+FE0F hinter einem Emoji-Zeichen
 *   und die Etiketten einer Unterteilungsflagge in ihrer echten Form (höchstens fünf plus Ende-Etikett).
 * - **Nur die Unicode-Form anders:** folgt auf eine Löschung eine Einfügung, die nach NFC dasselbe ist, trägt die Einfügung die Marke `NFC≠NFD`.
 * - Jedes Segment ist per `unicode-bidi: isolate` abgeschottet: rechtsläufiger Text darin verschiebt die Nachbarn nicht.
 *
 * ## Fallen beim Übernehmen
 *
 * 1. **Das Kit injiziert kein CSS.** `REDLINE_CSS` gehört in die `styles.css` des Consumers.
 * 2. **Leere Segmente** (`text: ""`) werden übersprungen: ein leeres `<del>` wäre ein unsichtbares Element mit `aria-label`.
 */

import { resolveRedlineStrings, type RedlineStringsOverride } from "./redline-strings";

export interface RedlineSegment {
  kind: "same" | "del" | "ins";
  text: string;
  /** Autoren-Platz 0–5, nur mit `colorByAuthor` wirksam. */
  author?: number;
  /** Name des Autors, nur für `del`/`ins` (Welle 36, k9c): die zweite Spur neben der Farbe. Das Segment bekommt `title` („Gelöscht von X“ / „Eingefügt von X“ aus `strings`): Tooltip für Sehende und Beschreibung im Zugänglichkeitsbaum; sichtbar ändert sich nichts. Leer oder nur Leerraum zählt als fehlend; ohne ihn bleibt das Segment, wie es war. Der Name kommt vom Aufrufer (Datenwert, kein UI-Text). */
  authorLabel?: string;
}

export interface RedlineOptions {
  /** Weitere Klasse am Wurzelknoten. */
  cls?: string;
  colorByAuthor?: boolean;
  /** Screenreader-Beschriftung je Art; ohne sie kein `aria-label`. */
  labels?: { del: string; ins: string };
  /** Texte der zweiten Spur (`authorLabel`); Sprache `en` (Standard) oder `de`, einzelne Texte überschreibbar. */
  strings?: RedlineStringsOverride;
}

/** Anzahl der Autoren-Plätze in `REDLINE_CSS`. */
const AUTHOR_SLOTS = 6;

const BIDI = "\\u061C\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069";
/** Eine Unterteilungsflagge: schwarze Flagge, Länderkürzel aus zwei Buchstaben-Etiketten, ein bis drei Etiketten (Buchstabe oder Ziffer), Ende-Etikett. Länger ist keine echte (England, Schottland, Wales: fünf); alles andere hinter der Flagge ist versteckter Inhalt. */
const FLAG = "\\u{1F3F4}[\\u{E0061}-\\u{E007A}]{2}[\\u{E0030}-\\u{E0039}\\u{E0061}-\\u{E007A}]{1,3}\\u{E007F}";
/** Gruppe 1 bleibt stehen: ein Emoji-Verbinder samt dem Zeichen davor, eine `FLAG`, genau ein Darstellungswähler (U+FE0E, U+FE0F) hinter einem Emoji-Zeichen. Gruppe 2 ist ein einzelnes unsichtbares Zeichen, darunter die Variationsselektoren, U+034F und der ganze Etiketten-Block. Ohne Lookbehind: iOS vor 16.4 kennt ihn nicht. */
const HIDDEN = new RegExp(`((?:\\p{Extended_Pictographic}\\uFE0F?|\\p{Emoji_Modifier})\\u200D(?=\\p{Extended_Pictographic})|${FLAG}|\\p{Emoji}(?:\\uFE0E|\\uFE0F))|([\\p{Cf}\\p{Zl}\\p{Zp}\\u115F\\u1160\\u3164\\uFFA0\\u{E0000}-\\u{E007F}]|\\u034F|[\\uFE00-\\uFE0F]|[\\u{E0100}-\\u{E01EF}]|(?![\\t\\n\\r])\\p{Cc})`, "gu");
const DIRECTION = new RegExp(`^[${BIDI}]$`, "u");

const codeOf = (char: string): string => `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;

/** `text` in Stücke: gewöhnlicher Text als Zeichenkette, ein zu markierendes Zeichen als `{ code }`. `all`: auch die Zeichen, die nicht die Richtung ändern. */
function revealed(text: string, all: boolean): (string | { code: string })[] {
  const out: (string | { code: string })[] = [];
  let from = 0;
  for (const m of text.matchAll(HIDDEN)) {
    const char = m[2];
    if (char === undefined || (!all && !DIRECTION.test(char))) continue;
    if (m.index > from) out.push(text.slice(from, m.index));
    out.push({ code: codeOf(char) });
    from = m.index + char.length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

function addMark(parent: HTMLElement, label: string, title: string): void {
  parent.createSpan({ text: label, cls: "okit-redline-char" }).setAttribute("title", title);
}

/** Baut `<div class="okit-redline">` in `parent` und gibt ihn zurück. */
export function renderRedline(parent: HTMLElement, segments: readonly RedlineSegment[], opts: RedlineOptions = {}): HTMLElement {
  const root = parent.createDiv({ cls: opts.cls ? `okit-redline ${opts.cls}` : "okit-redline" });
  const strings = resolveRedlineStrings(opts.strings);
  const shown = segments.filter((seg) => seg.text !== "");
  for (const [i, seg] of shown.entries()) {
    const parts = revealed(seg.text, seg.kind !== "same");
    const plain = parts.every((p) => typeof p === "string");
    const fill = (target: HTMLElement): void => {
      for (const p of parts) {
        if (typeof p === "string") target.createSpan({ text: p });
        else addMark(target, p.code, strings.hiddenChar(p.code));
      }
    };
    if (seg.kind === "same") {
      if (plain) root.createSpan({ text: seg.text });
      else fill(root.createSpan());
      continue;
    }
    const isDel = seg.kind === "del";
    const el = root.createEl(isDel ? "del" : "ins", { ...(plain ? { text: seg.text } : {}), cls: isDel ? "okit-redline-del" : "okit-redline-ins" });
    if (!plain) fill(el);
    const before = shown[i - 1];
    if (!isDel && before?.kind === "del" && before.text !== seg.text && before.text.normalize("NFC") === seg.text.normalize("NFC")) addMark(el, "NFC≠NFD", strings.normalForm);
    if (opts.colorByAuthor && seg.author !== undefined && Number.isInteger(seg.author) && seg.author >= 0 && seg.author < AUTHOR_SLOTS) {
      el.setAttribute("data-author", String(seg.author));
    }
    const who = seg.authorLabel?.trim();
    if (who) {
      const said = isDel ? strings.deletedBy(who) : strings.insertedBy(who);
      el.setAttribute("title", said);   // bewusst ohne aria-label: Name und Beschreibung mit demselben Satz läse ein Screenreader doppelt (gemessen, pilot/redline-kontrast.ts); die Rollen insertion und deletion tragen keinen eigenen Namen
    } else if (opts.labels) el.setAttribute("aria-label", `${isDel ? opts.labels.del : opts.labels.ins}: ${parts.map((p) => (typeof p === "string" ? p : ` ${p.code} `)).join("")}`);
  }
  return root;
}

/** Gehört in die `styles.css` des Consumers — das Kit injiziert kein CSS. Nur Theme-Variablen; die Art trägt die Form, nicht die Farbe. */
export const REDLINE_CSS = `
.okit-redline {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: var(--line-height-normal);
}

.okit-redline > * {
  unicode-bidi: isolate;
}

/* Die Marke eines unsichtbaren Zeichens: gerahmt und in Schreibmaschinenschrift, damit niemand sie für Text hält. */
.okit-redline-char {
  display: inline-block;
  direction: ltr;
  unicode-bidi: isolate;
  margin: 0 1px;
  padding: 0 var(--size-2-1);
  border: 1px solid currentColor;
  border-radius: var(--radius-s);
  font-family: var(--font-monospace);
  font-size: var(--font-ui-smaller);
}

.okit-redline-del {
  text-decoration: line-through;
  color: var(--color-orange);
}

.okit-redline-ins {
  text-decoration: underline;
  color: var(--color-blue);
}

/* Kontrast 4,5 zu 1: die rohen Akzentfarben der Themes unterschreiten ihn (Orange hell, Blau dunkel, beide in Kuro hell); gegen den Text gemischt halten sie ihn in Standard, Field Report und Kuro, auf dem Grund des Editors und auf dem der Seitenleiste (dunkel Standard: Einfügung 75 Prozent, gemessen 2026-11-12 mit 4,41 bei 80). */
.theme-light .okit-redline-del { color: color-mix(in srgb, var(--color-orange) 60%, var(--text-normal)); }
.theme-light .okit-redline-ins { color: color-mix(in srgb, var(--color-blue) 60%, var(--text-normal)); }
.theme-dark .okit-redline-del { color: color-mix(in srgb, var(--color-orange) 80%, var(--text-normal)); }
.theme-dark .okit-redline-ins { color: color-mix(in srgb, var(--color-blue) 75%, var(--text-normal)); }

.okit-redline-del[data-author="0"],
.okit-redline-ins[data-author="0"] { color: var(--color-blue); }
.okit-redline-del[data-author="1"],
.okit-redline-ins[data-author="1"] { color: var(--color-orange); }
.okit-redline-del[data-author="2"],
.okit-redline-ins[data-author="2"] { color: var(--color-purple); }
.okit-redline-del[data-author="3"],
.okit-redline-ins[data-author="3"] { color: var(--color-cyan); }
.okit-redline-del[data-author="4"],
.okit-redline-ins[data-author="4"] { color: var(--color-yellow); }
.okit-redline-del[data-author="5"],
.okit-redline-ins[data-author="5"] { color: var(--color-pink); }

/* Autorenplätze gegen den Text gemischt, je Modus (Spezifität größer als die Moduszeilen oben, die Reihenfolge ist egal). Hell brauchen alle sechs Plätze den Anteil, dunkel nur Blau und Pink.
   Je größer der Anteil Text, desto näher rücken die Plätze zusammen: Kontrast und Unterscheidbarkeit gehen hier gegeneinander, die gemessenen Abstände stehen im CHANGELOG. */
.theme-light .okit-redline-del[data-author="0"], .theme-light .okit-redline-ins[data-author="0"] { color: color-mix(in srgb, var(--color-blue) 60%, var(--text-normal)); }
.theme-light .okit-redline-del[data-author="1"], .theme-light .okit-redline-ins[data-author="1"] { color: color-mix(in srgb, var(--color-orange) 60%, var(--text-normal)); }
.theme-light .okit-redline-del[data-author="2"], .theme-light .okit-redline-ins[data-author="2"] { color: color-mix(in srgb, var(--color-purple) 60%, var(--text-normal)); }
.theme-light .okit-redline-del[data-author="3"], .theme-light .okit-redline-ins[data-author="3"] { color: color-mix(in srgb, var(--color-cyan) 45%, var(--text-normal)); }
.theme-light .okit-redline-del[data-author="4"], .theme-light .okit-redline-ins[data-author="4"] { color: color-mix(in srgb, var(--color-yellow) 40%, var(--text-normal)); }
.theme-light .okit-redline-del[data-author="5"], .theme-light .okit-redline-ins[data-author="5"] { color: color-mix(in srgb, var(--color-pink) 50%, var(--text-normal)); }
.theme-dark .okit-redline-del[data-author="0"], .theme-dark .okit-redline-ins[data-author="0"] { color: color-mix(in srgb, var(--color-blue) 75%, var(--text-normal)); }
.theme-dark .okit-redline-del[data-author="5"], .theme-dark .okit-redline-ins[data-author="5"] { color: color-mix(in srgb, var(--color-pink) 90%, var(--text-normal)); }
`;
