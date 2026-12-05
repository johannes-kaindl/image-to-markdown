// vendored from obsidian-kit@0.131.0, src/apps/image-to-markdown/css.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Image to Markdown — das CSS des Plugins (Welle 42): die eigenen Regeln zwischen den Kit-Konstanten der Bausteine, die Seitenleiste und Einstellungs-Tab zeichnen. Das Kit injiziert kein CSS: das Plugin kopiert
// `IMAGE_TO_MARKDOWN_CSS` mit Kopf in seine `styles.css`; der Verdrahtungstest des Plugins vergleicht beide. Die Reihenfolge entspricht der bisherigen `styles.css` (Kaskade). Nur Theme-Variablen (UI-STANDARD §3).
import { CHANGE_REVIEW_CSS } from "../../kit-obsidian/change-review";
import { COLLAPSIBLE_CSS } from "../../kit-obsidian/collapsible";
import { ENDPOINT_LIST_CSS } from "../../kit-obsidian/endpoint-list";
import { MODEL_BAR_CSS } from "../../kit-obsidian/model-bar";
import { PROMPT_TEXT_CSS } from "../../kit-obsidian/prompt-text";
import { REDLINE_CSS } from "../../kit-obsidian/redline";
import { REQUEST_SECTION_CSS } from "../../kit-obsidian/request-section";
import { REVIEW_LIST_CSS } from "../../kit-obsidian/review-list";
import { SEGMENTED_CONTROL_CSS } from "../../kit-obsidian/segmented-control";
import { SNAPSHOT_BROWSER_CSS } from "../../kit-obsidian/snapshot-browser";
import { STATUS_INDICATOR_CSS } from "../../kit-obsidian/status-indicator";
import { THINKING_CONTROL_CSS } from "../../kit-obsidian/thinking-control";
import { VERSION_LIST_CSS } from "../../kit-obsidian/version-list";

const OWN_0 = `/* Image to Markdown — Sidebar-Styles */
.img2md-root { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
/* Statuszeile der Ansicht (die Kit-Regeln \`.okit-status*\` stehen weiter unten bei REQUEST_SECTION/STATUS_INDICATOR_CSS; mit \`.img2md-root\` gewinnt diese Regel unabhängig von der Reihenfolge): der Kit-Baustein zeichnet Form (circle-check / circle-x / loader) und Farbe, die Zeile ist zugleich der Knopf zum Neupruefen. */
.img2md-root .img2md-status { font-size: 11px; cursor: pointer; padding: 2px 0; margin-bottom: var(--size-4-2); flex: 0 0 auto; gap: 4px; }
/* Modus-Umschalter (Segmented-Control): Zustand über Form (gefüllter Hintergrund) + aria-pressed,
   nicht nur Farbe (WCAG 1.4.1). */
.img2md-mode-row { display: flex; flex: 0 0 auto; margin-bottom: var(--size-4-2); border: 1px solid var(--background-modifier-border); border-radius: var(--radius-s); overflow: hidden; }
.img2md-mode-btn { flex: 1 1 50%; font-size: 12px; padding: 4px 0; background: var(--background-secondary); color: var(--text-muted); border: none; border-radius: 0; box-shadow: none; }
.img2md-mode-btn:hover { color: var(--text-normal); }
.img2md-mode-btn.is-active { background: var(--interactive-accent); color: var(--text-on-accent); }
.img2md-mode-btn.is-active:hover { background: var(--interactive-accent-hover); }
.img2md-head { display: flex; gap: 6px; align-items: center; flex: 0 0 auto; margin-bottom: var(--size-4-2); }
.img2md-toggle { font-size: 12px; }
.img2md-list { display: flex; flex-direction: column; gap: 2px; flex: 0 0 auto; max-height: 30vh; overflow-y: auto; margin-bottom: var(--size-4-2); }
.img2md-item { display: flex; align-items: center; gap: 6px; font-size: 12px; }
.img2md-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; min-width: 0; }
.img2md-pdf-range { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.img2md-pdf-range input { width: 3em; text-align: center; padding: 1px 2px; }
.img2md-pdf-lbl { color: var(--text-muted); white-space: nowrap; font-size: 11px; }
.img2md-empty { color: var(--text-muted); font-size: 12px; padding: 4px 0; }
.img2md-cards { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; flex: 1 1 auto; min-height: 0; padding-right: 4px; }
.img2md-card { border: 1px solid var(--background-modifier-border); border-radius: 6px; padding: 6px 8px; }
.img2md-card-head { font-size: 11px; color: var(--text-muted); margin-bottom: 4px; }
.img2md-text { white-space: pre-wrap; font-size: 13px; }
.img2md-error { color: var(--text-error); font-size: 12px; display: flex; align-items: center; gap: 4px; }
.img2md-error-msg { flex: 1 1 auto; min-width: 0; }
.img2md-retry.clickable-icon { color: var(--text-error); padding: 2px 4px; height: auto; width: auto; flex: 0 0 auto; }
.img2md-retry.clickable-icon:hover { color: var(--text-normal); }
.img2md-retry.clickable-icon svg { width: 14px; height: 14px; }
/* Abschneide-Hinweis: Warnung, kein Fehler — der Teiltext bleibt gueltig und anlegbar.
   Geschwister von .img2md-error, deshalb dieselbe Zeilen-Grammatik mit --text-warning. */
.img2md-truncated { color: var(--text-warning); font-size: 12px; display: flex; align-items: center; gap: 4px; margin-top: 2px; }
.img2md-truncated-msg { flex: 1 1 auto; min-width: 0; }
.img2md-truncated-icon { display: inline-flex; align-items: center; flex: 0 0 auto; }
.img2md-truncated-icon svg { width: 14px; height: 14px; }
.img2md-written { color: var(--text-accent); font-size: 11px; cursor: pointer; margin-top: 4px; }
.img2md-reasoning { font-size: 12px; margin: 2px 0; }
.img2md-reasoning-sum { color: var(--text-muted); cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.img2md-reasoning-icon { display: inline-flex; align-items: center; }
.img2md-reasoning-icon svg { width: 14px; height: 14px; }
.img2md-reasoning-body { color: var(--text-faint); white-space: pre-wrap; font-style: italic; font-size: 12px; padding: 4px 0 4px 12px; border-left: 2px solid var(--background-modifier-border); }
.img2md-card-actions { display: flex; gap: 4px; margin-top: 4px; }
.img2md-copy.clickable-icon { color: var(--text-faint); padding: 2px 4px; height: auto; width: auto; }
.img2md-copy.clickable-icon:hover { color: var(--text-normal); }
.img2md-write { font-size: 12px; display: inline-flex; align-items: center; gap: 4px; }
.img2md-write-icon { display: inline-flex; align-items: center; }
.img2md-write-icon svg { width: 14px; height: 14px; }
.img2md-refine-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 6px; }
.img2md-refine-input { flex: 1 1 120px; min-width: 0; font-size: 12px; }
.img2md-refine-submit { font-size: 12px; }
.img2md-refine-error { flex-basis: 100%; font-size: 12px; color: var(--text-error); }
.img2md-refine-log { max-height: 50vh; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; margin: 8px 0; }
/* Jede Version (Original + Nachbesserung) eine abgegrenzte Karte im scrollbaren Verlauf. */
.img2md-refine-round { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--background-modifier-border); border-radius: 6px; background: var(--background-primary); }
.img2md-refine-round-head { font-size: 12px; font-weight: 600; color: var(--text-muted); }
.img2md-refine-version { white-space: pre-wrap; font-size: 13px; }
.img2md-write.is-hidden { display: none; }
/* Kategorie/Tags-Zeile (Beschreiben-Karte, editierbar vor dem Speichern). Kategorie ist ein
   Text-Input mit Taxonomie-Datalist (Vorschlag, keine Beschränkung) — Spec §2 "Dropdown der
   Taxonomie + freie Eingabe". */
.img2md-cat-row { display: flex; align-items: center; gap: 4px; margin-top: 4px; }
.img2md-category { font-size: 12px; flex: 1 1 40%; min-width: 0; background: var(--background-primary); color: var(--text-normal); border: 1px solid var(--background-modifier-border); border-radius: var(--radius-s); padding: 2px 6px; }
.img2md-tags { font-size: 12px; flex: 1 1 auto; min-width: 0; background: var(--background-primary); color: var(--text-normal); border: 1px solid var(--background-modifier-border); border-radius: var(--radius-s); padding: 2px 6px; }
.img2md-exists { color: var(--text-accent); font-size: 11px; margin-left: 4px; }
.img2md-exists-open { color: var(--text-accent); font-size: 11px; margin-left: 4px; cursor: pointer; text-decoration: underline; }
.img2md-linked { font-size: var(--font-ui-smaller); color: var(--text-muted); margin-left: 0.4em; }
.img2md-model-row { display: flex; align-items: flex-start; gap: 0.4em; margin-bottom: var(--size-4-1); }
.img2md-model-bar-host { flex: 1 1 auto; min-width: 0; }
.img2md-preset-row { display: flex; align-items: center; gap: 0.4em; margin-bottom: var(--size-4-2); }
.img2md-preset { font-size: 12px; }
.img2md-preset-row .img2md-preset { flex: 1; min-width: 0; }
.img2md-model-status { display: inline-flex; align-items: center; align-self: flex-start; min-height: var(--input-height); color: var(--text-faint); flex: 0 0 auto; }
.img2md-model-status.is-loaded { color: var(--text-success); }
/* Modellzeile: Kit-Baustein (MODEL_BAR_CSS, obsidian-kit 0.115.0, wortgleich kopiert — Kit-Vertrag). */`;

const OWN_1 = `/* Denk-Steuerung: Kit-Baustein (THINKING_CONTROL_CSS, obsidian-kit 0.89.0, wortgleich kopiert — Kit-Vertrag). */`;

const OWN_2 = `.img2md-foot { flex: 0 0 auto; margin-top: var(--size-4-2); display: flex; gap: 6px; align-items: center; }
.img2md-retry-all { font-size: 12px; }
.img2md-retry-all.is-hidden { display: none; }
.img2md-clear.is-hidden { display: none; }
/* „Anwenden" (CTA) rechts, „Ergebnisse verwerfen" bleibt links. */
.img2md-apply { margin-left: auto; font-size: 12px; }
.img2md-apply.is-hidden { display: none; }

/* Settings-QoL */
.img2md-prompt-textarea { width: 100%; min-height: 8rem; resize: vertical; }
/* Endpunkt-Zeilen-Editor — sichtbare Haelfte des Kit-Bausteins.
   uebernommen aus obsidian-kit#0.43.0, src/obsidian/endpoint-list.ts (ENDPOINT_LIST_CSS), 2026-09-26
   Das ist der Kit-VERTRAG, kein Notbehelf: der Modulkopf sagt „Consumer haengen sie in ihre
   styles.css (kein CSS-Import im Plugin-Bundle)". Die Konstante zur Laufzeit zu injizieren waere
   der Sonderweg. Nicht von Hand aendern — bei einem Re-Vendor mit der Konstante abgleichen
   (tools/ui_adoption_check.py im Dach misst genau diese Regelmenge).
   Die frueheren .img2md-ep-*-Regeln standen hier bis 2026-08-30; sie gehoerten zur eigenen
   Zeilen-UI, die der Baustein ersetzt hat. */`;

const OWN_3 = `.img2md-cap { display: inline-flex; align-items: center; gap: 4px; color: var(--text-muted); }
.img2md-cap .svg-icon { width: var(--icon-s); height: var(--icon-s); }
.img2md-cap.is-ok { color: var(--text-success); }
.img2md-cap.is-error { color: var(--text-error); }

/* Zeilen-Vergleich im Migrations-Dialog (nur Theme-Variablen, img2md-Präfix, kein !important) */
.img2md-diff {
  max-height: 50vh;
  overflow: auto;
  font-family: var(--font-monospace);
  font-size: var(--font-ui-small);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-s);
  padding: var(--size-4-2);
  margin: var(--size-4-2) 0;
}
.img2md-diff-line { display: flex; gap: var(--size-4-1); white-space: pre-wrap; }
.img2md-diff-marker { width: 1ch; flex: 0 0 auto; color: var(--text-faint); }
.img2md-diff-add { background: var(--background-modifier-success); color: var(--text-normal); }
.img2md-diff-del { background: var(--background-modifier-error); color: var(--text-normal); }
/* Marker auf add/del in Normaltext-Farbe + fett: farbunabhängiges +/-/-Signal, das nicht mit
   dem gleichfarbigen Hintergrund verschmilzt (a11y bei Rot-Grün-Schwäche). */
.img2md-diff-add .img2md-diff-marker,
.img2md-diff-del .img2md-diff-marker { color: var(--text-normal); font-weight: var(--font-bold); }
.img2md-diff-ctx { color: var(--text-muted); }
/* Migrations-Modal (Task 7) — reine Struktur-Klassen, Diff-Zeilen selbst nutzen die img2md-diff*-Regeln oben. */
.img2md-migration-modal { min-width: 32rem; }
.img2md-migration-summary { font-weight: var(--font-semibold); }
.img2md-migration-changes { margin: var(--size-4-1) 0; }
.img2md-migration-change { font-family: var(--font-monospace); font-size: var(--font-ui-small); color: var(--text-muted); }
.img2md-migration-conflicts { color: var(--text-error); font-weight: var(--font-semibold); }
.img2md-migration-conflict-path { font-family: var(--font-monospace); font-size: var(--font-ui-small); color: var(--text-error); }
.img2md-migration-body { max-height: 40vh; overflow-y: auto; margin: var(--size-4-2) 0; }
.img2md-migration-note { margin-bottom: var(--size-4-3); }
.img2md-migration-note-path { font-size: var(--font-ui-medium); margin: 0 0 var(--size-4-1); }
.img2md-migration-confirm-text { font-weight: var(--font-semibold); }

/* Abschnitt „Anfrage“ in den Settings — verbatim aus obsidian-kit uebernommen (Sampling-Plan Rezept 6):
   collapsibleSection() traegt ihn (.okit-collapsible-*), buildRequestSection() den Inhalt
   (.okit-request-*). Das Kit injiziert bewusst kein CSS selbst; der Consumer uebernimmt es. */
`;

const OWN_4 = `
`;

const OWN_5 = `
/* Modelltext (Transkript, Verfeinerung): ein vom Wächter gekappter Link (ohne \`href\`) sieht aus wie Text. Die zwei Regeln von
   STREAM_AREA_CSS (obsidian-kit 0.72.0, dort unter \`.okit-stream-body\`) mit eigenem Vorfahren; ein Link mit \`href\` bleibt unverändert. */
.img2md-text a:not([href]), .img2md-refine-version a:not([href]) { color: inherit; text-decoration: none; cursor: inherit; }
.img2md-text a.external-link:not([href]), .img2md-refine-version a.external-link:not([href]) { background-image: none; padding-right: 0; }

/* ── Status-Indikator (STATUS_INDICATOR_CSS aus obsidian-kit@0.76.1, src/obsidian/status-indicator.ts; vom Anfrage-Abschnitt mitgezogen) ── */`;

/** Die eigenen Regeln (ohne die Kit-Konstanten), für den Test. */
export const IMAGE_TO_MARKDOWN_OWN_CSS = [OWN_0, OWN_1, OWN_2, OWN_3, OWN_4, OWN_5].join("");

export const IMAGE_TO_MARKDOWN_CSS = [OWN_0, MODEL_BAR_CSS, OWN_1, THINKING_CONTROL_CSS, OWN_2, ENDPOINT_LIST_CSS, OWN_3, COLLAPSIBLE_CSS, OWN_4, REQUEST_SECTION_CSS, OWN_5, STATUS_INDICATOR_CSS,
  // „Änderungen prüfen“ (Dialog samt Kommentarfeld) und „Stände dieser Datei“.
  CHANGE_REVIEW_CSS, REVIEW_LIST_CSS, REDLINE_CSS, PROMPT_TEXT_CSS, SEGMENTED_CONTROL_CSS, SNAPSHOT_BROWSER_CSS, VERSION_LIST_CSS].join("");
