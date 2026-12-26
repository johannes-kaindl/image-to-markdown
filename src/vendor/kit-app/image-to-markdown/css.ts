// vendored from obsidian-kit@0.171.2, src/apps/image-to-markdown/css.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Image to Markdown — das CSS des Plugins (Welle 42): die eigenen Regeln zwischen den Kit-Konstanten der Bausteine, die Seitenleiste und Einstellungs-Tab zeichnen. Das Kit injiziert kein CSS: das Plugin kopiert
// `IMAGE_TO_MARKDOWN_CSS` mit Kopf in seine `styles.css`; der Verdrahtungstest des Plugins vergleicht beide. Die Reihenfolge entspricht der bisherigen `styles.css` (Kaskade). Nur Theme-Variablen (UI-STANDARD §3).
import { MODAL_TITLE_CSS } from "../../kit-obsidian/confirm";
import { CHANGE_REVIEW_CSS } from "../../kit-obsidian/change-review";
import { CHAT_HOST_CSS } from "../../kit-obsidian/chat-host";
import { COLLAPSIBLE_CSS } from "../../kit-obsidian/collapsible";
import { COPY_BUTTON_CSS } from "../../kit-obsidian/copy-button";
import { ENDPOINT_LIST_CSS } from "../../kit-obsidian/endpoint-list";
import { FIELD_MAPPING_SETTINGS_CSS } from "../../kit-obsidian/field-mapping-settings";
import { MODEL_BAR_CSS } from "../../kit-obsidian/model-bar";
import { NAMED_LIST_SETTINGS_CSS } from "../../kit-obsidian/named-list-settings";
import { PROMPT_PANEL_CSS } from "../../kit-obsidian/prompt-panel";
import { PROMPT_HISTORY_CSS } from "../../kit-obsidian/prompt-history";
import { CHAT_ARCHIVE_CSS } from "../../kit-obsidian/chat-archive-css";
import { PROMPT_TEXT_CSS } from "../../kit-obsidian/prompt-text";
import { REDLINE_CSS } from "../../kit-obsidian/redline";
import { REQUEST_SECTION_CSS } from "../../kit-obsidian/request-section";
import { REVIEW_LIST_CSS } from "../../kit-obsidian/review-list";
import { SEGMENTED_CONTROL_CSS } from "../../kit-obsidian/segmented-control";
import { SETTINGS_OVERVIEW_CSS } from "../../kit-obsidian/settings-overview";
import { SNAPSHOT_BROWSER_CSS } from "../../kit-obsidian/snapshot-browser";
import { STATUS_INDICATOR_CSS } from "../../kit-obsidian/status-indicator";
import { STREAM_AREA_CSS } from "../../kit-obsidian/stream-area";
import { THINKING_CONTROL_CSS } from "../../kit-obsidian/thinking-control";
import { VERSION_LIST_CSS } from "../../kit-obsidian/version-list";
import { SETTING_BODY_HOST_CSS } from "../../kit-obsidian/setting-body-host";
import { SETTING_STATUS_CSS } from "../../kit-obsidian/setting-status";
import { SYSTEM_PROMPT_SETTING_CSS } from "../../kit-obsidian/system-prompt-setting";
import { DROPDOWN_MEASURE_CSS } from "../../kit-obsidian/dropdown-measure";

const OWN_0 = `/* Image to Markdown — Sidebar-Styles */
/* Den Rahmen, die Abstaende zwischen den Stationen und das Rollen traegt PROMPT_PANEL_CSS; die Ansicht rollt als Ganzes (view-content). */
/* Statuszeile der Ansicht (die Kit-Regeln \`.okit-status*\` stehen weiter unten bei REQUEST_SECTION/STATUS_INDICATOR_CSS; mit \`.img2md-root\` gewinnt diese Regel unabhängig von der Reihenfolge): der Kit-Baustein zeichnet Form (circle-check / circle-x / loader) und Farbe, die Zeile ist zugleich der Knopf zum Neupruefen. */
.img2md-status-row { display: flex; align-items: center; gap: var(--size-4-2); margin-bottom: var(--size-4-2); flex: 0 0 auto; }
.img2md-root .img2md-status { font-size: 11px; cursor: pointer; padding: 2px 0; flex: 1 1 auto; min-width: 0; gap: 4px; }
/* Ist das gewaehlte Modell geladen: Form (circle-check / circle-slash) traegt die Aussage, die Farbe ist der zweite Kanal. */
.img2md-model-status { display: inline-flex; align-items: center; flex: 0 0 auto; color: var(--text-faint); }
.img2md-model-status svg { width: var(--icon-s); height: var(--icon-s); }
.img2md-model-status.is-loaded { color: var(--text-success); }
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
.img2md-card { border: 1px solid var(--background-modifier-border); border-radius: 6px; padding: 6px 8px; }
.img2md-card-head { font-size: 11px; color: var(--text-muted); margin-bottom: 4px; }
.img2md-text { font-size: 13px; }
/* pre-wrap nur für den Rohtext-Rückfall: im gerenderten Markdown würden die Zeilenumbrüche zwischen den Blöcken zu Leerzeilen. */
.img2md-text.is-raw { white-space: pre-wrap; }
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
/* „angelegt: Pfad“ unter dem Ergebnis ist ein Knopf (Tastatur), sieht aber wie ein Verweis aus; zwei Klassen mit Element schlagen Obsidians Knopfregeln. */
.img2md-card button.img2md-written { color: var(--text-accent); font-size: var(--font-ui-smaller); cursor: pointer; margin-top: var(--size-4-1); padding: 0; height: auto; background: transparent; box-shadow: none; white-space: normal; overflow-wrap: anywhere; text-align: start; justify-content: flex-start; max-width: 100%; }
/* Kategorie/Tags-Zeile (Beschreiben-Karte, editierbar vor dem Speichern). Kategorie ist ein
   Text-Input mit Taxonomie-Datalist (Vorschlag, keine Beschränkung) — Spec §2 "Dropdown der
   Taxonomie + freie Eingabe". */
.img2md-cat-row { display: flex; align-items: center; gap: 4px; margin-top: 4px; }
.img2md-category { font-size: 12px; flex: 1 1 40%; min-width: 0; background: var(--background-primary); color: var(--text-normal); border: 1px solid var(--background-modifier-border); border-radius: var(--radius-s); padding: 2px 6px; }
.img2md-tags { font-size: 12px; flex: 1 1 auto; min-width: 0; background: var(--background-primary); color: var(--text-normal); border: 1px solid var(--background-modifier-border); border-radius: var(--radius-s); padding: 2px 6px; }
.img2md-exists { color: var(--text-accent); font-size: 11px; margin-left: 4px; }
.img2md-exists-open { color: var(--text-accent); font-size: 11px; margin-left: 4px; cursor: pointer; text-decoration: underline; }
.img2md-linked { font-size: var(--font-ui-smaller); color: var(--text-muted); margin-left: 0.4em; }
.img2md-preset-row { display: flex; align-items: center; gap: 0.4em; margin-bottom: var(--size-4-2); }
.img2md-preset { font-size: 12px; }
.img2md-preset-row .img2md-preset { flex: 1; min-width: 0; }
/* Modellzeile: Kit-Baustein (MODEL_BAR_CSS, obsidian-kit 0.115.0, wortgleich kopiert — Kit-Vertrag). */
.img2md-exists-open:focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }`;

const OWN_1 = `/* Denk-Steuerung: Kit-Baustein (THINKING_CONTROL_CSS, obsidian-kit 0.89.0, wortgleich kopiert — Kit-Vertrag). */`;

const OWN_2 = `/* Bild-Liste: „Auswahl transkribieren“ (neuer Lauf, waehrend ein Ergebnis gewaehlt ist), gescheiterte Karten und der Stand je Karte im Lauf. */
.img2md-batch, .img2md-retry-all { font-size: var(--font-ui-smaller); }
.img2md-failed { display: flex; flex-direction: column; gap: var(--size-2-1); align-items: flex-start; }
.img2md-failed .img2md-error { align-self: stretch; }
.img2md-queue { display: flex; flex-direction: column; gap: var(--size-2-1); font-size: var(--font-ui-smaller); }
.img2md-queue-item { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-1); }
.img2md-queue-icon { display: inline-flex; align-items: center; flex: 0 0 auto; }
.img2md-queue-icon svg { width: var(--icon-s); height: var(--icon-s); }
.img2md-queue-label { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.img2md-queue-state { color: var(--text-muted); flex: 0 0 auto; }
.img2md-queue-item.is-done .img2md-queue-icon { color: var(--text-success); }
.img2md-queue-item.is-error .img2md-queue-icon, .img2md-queue-item.is-error .img2md-queue-state { color: var(--text-error); }
.img2md-queue-item .img2md-error-msg { flex-basis: 100%; color: var(--text-error); overflow-wrap: anywhere; }
/* Tippflaechen am Telefon mindestens 44 px (gleiches Mass wie die Kit-Mobilregeln). */
.is-mobile .img2md-failed button.img2md-retry { min-width: calc(var(--size-4-10) + var(--size-4-1)); min-height: calc(var(--size-4-10) + var(--size-4-1)); }
.is-mobile .img2md-head button.img2md-toggle, .is-mobile .img2md-head button.img2md-batch, .is-mobile .img2md-failed button.img2md-retry-all, .is-mobile .img2md-card button.img2md-written { min-height: calc(var(--size-4-10) + var(--size-4-1)); }

/* Settings-QoL */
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
/* Modelltext (Transkript): ein vom Wächter gekappter Link (ohne \`href\`) sieht aus wie Text. Die zwei Regeln von
   STREAM_AREA_CSS (obsidian-kit 0.72.0, dort unter \`.okit-stream-body\`) mit eigenem Vorfahren; ein Link mit \`href\` bleibt unverändert. */
.img2md-text a:not([href]) { color: inherit; text-decoration: none; cursor: inherit; }
.img2md-text a.external-link:not([href]) { background-image: none; padding-right: 0; }

/* ── Status-Indikator (STATUS_INDICATOR_CSS aus obsidian-kit@0.76.1, src/obsidian/status-indicator.ts; vom Anfrage-Abschnitt mitgezogen) ── */`;

/** Die eigenen Regeln (ohne die Kit-Konstanten), für den Test. */
export const IMAGE_TO_MARKDOWN_OWN_CSS = [DROPDOWN_MEASURE_CSS, OWN_0, OWN_1, OWN_2, OWN_3, OWN_4, OWN_5].join("");

export const IMAGE_TO_MARKDOWN_CSS = [DROPDOWN_MEASURE_CSS, MODAL_TITLE_CSS, CHAT_HOST_CSS, PROMPT_PANEL_CSS, COPY_BUTTON_CSS, STREAM_AREA_CSS, OWN_0, MODEL_BAR_CSS, OWN_1, THINKING_CONTROL_CSS, OWN_2, ENDPOINT_LIST_CSS, OWN_3, COLLAPSIBLE_CSS, OWN_4, REQUEST_SECTION_CSS, OWN_5, STATUS_INDICATOR_CSS,
  // „Änderungen prüfen“ (Dialog samt Kommentarfeld) und „Stände dieser Datei“.
  CHAT_ARCHIVE_CSS, PROMPT_HISTORY_CSS, CHANGE_REVIEW_CSS, REVIEW_LIST_CSS, REDLINE_CSS, PROMPT_TEXT_CSS, SEGMENTED_CONTROL_CSS, SNAPSHOT_BROWSER_CSS, VERSION_LIST_CSS,
  // Einstellungsseite: Übersicht (Warnzeile), Kategorien-Liste, Feld-Zuordnung (Statusform kommt mit STATUS_INDICATOR_CSS oben).
  SETTING_BODY_HOST_CSS, SETTINGS_OVERVIEW_CSS, SETTING_STATUS_CSS, NAMED_LIST_SETTINGS_CSS, FIELD_MAPPING_SETTINGS_CSS, SYSTEM_PROMPT_SETTING_CSS].join("");
