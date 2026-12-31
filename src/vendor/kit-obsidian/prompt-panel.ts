// vendored from obsidian-kit@0.174.0, src/obsidian/prompt-panel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Rahmen der Auftrags-Fenster (K9, Welle 36): zeichnet die acht Stationen eines Fensters, das einen Auftrag an ein Modell gibt, das Ergebnis zeigt und es auf Knopfdruck schreibt.
// Herkunft: svg-studio@0.1.4 `src/obsidian/panel/shell.ts` (`buildPanelShell`, 628 Zeilen), verschoben und auf den Halter umgebaut; die Tests stammen aus `tests/obsidian/panel-shell.test.ts`
// (17 Tests, von happy-dom auf das Fake-DOM des Kits umgeschrieben). Spec: Cockpit `_SDD/2026-11-15-auftrags-fenster-rahmen-design`, Plan `…-plan-etappe-1-3`.
//
// ## Zwei Lebensdauern
//
// Der Rahmen lebt, solange das Fenster offen ist. Lauf, Sitzung, Puffer des Laufs und der halb getippte Auftrag leben im Halter (`PanelHost`, code-kit `panel-host`) und überstehen das Schließen.
// Der Rahmen hält keinen eigenen Zustand der Sitzung: er meldet sich beim Bauen als Zuhörer am Halter an und zeichnet aus `host.session()` und `host.live()`. `destroy()` meldet nur ab, es bricht
// nichts ab; ein neuer Rahmen am selben Halter zeigt den bisherigen Text sofort und läuft weiter mit. Zwei Rahmen am selben Halter (geteiltes Fenster) führen nie zu zwei Läufen.
//
// ## Die acht Stationen (Reihenfolge von oben nach unten, zugleich der Tastaturweg)
//
// 1 Ziel und „Neu“ · 2 Modellzeile (Kit `buildModelBar`, gesperrt im Lauf und beim Schreiben) · 3 Platz für die eigenen Bedienteile, Auftragsfeld, Senden/Abbrechen (bei einer Warteschlange dazu
// „Alle abbrechen“ und der Slot `renderQueue`) · 4 Antwortbereich mit Statuszeile (`aria-live="polite"`) und darunter der Kopier-Knopf der Antwort · 5 Editor-Slot (`renderEditor`), Vorschau und Änderungen · 6 Runden · 7 Übernehmen (ein Knopf je Schreibweg, der erste ist der Hauptknopf), Verwerfen · 8 Schließen (`requestClose`).
//
// ## Was der Rahmen nicht zeigt (Vertrag geändert 2026-12-11, Welle 46)
//
// Anlass (Johannes, Seitenleiste „Neues Modell“ von 3d-codeblocks): die Warnzeile „Für dieses Modell nicht gemessen; das kleine Modell … schaffte 4 von 10 …“ nahm fünf Zeilen ein und trug nichts bei, der
// Kasten „Noch nichts erzeugt“ mit Beispiel-Knöpfen wiederholte den Platzhalter des Eingabefelds. Deshalb: die Messzeile (Slot `quality`) steht nur bei `measured: true`; einen Beispiel-Kasten gibt es nicht
// mehr (Texte `emptyText` und `examples` entfallen), das Beispiel steht in `placeholderCreate`. Der Hinweis nach einem Fehlschlag (`failureHint` im Status) und der Leerzustand ohne Endpunkt bleiben.
//
// ## Was der Rahmen garantiert, nicht das Plugin
//
// - **Stände dieser Datei** (Welle 42, F3): bei einem Ziel mit Pfad (Datei, Block, Markierung) steht in der Fußzeile der Knopf aus `snapshot-browser`, auch ohne Runde (dann allein und nicht klebend). Die `styles.css` des Plugins braucht dafür zusätzlich `SNAPSHOT_BROWSER_CSS`, `VERSION_LIST_CSS` und `REDLINE_CSS`. Den Befehl dazu meldet das Plugin selbst an (`addSnapshotBrowserCommand`).
// - **Übernehmen** läuft immer über `host.accept` und `acceptPanel`. Den Haken `beforeWrite` setzt der Rahmen selbst (`snapshotBeforeWrite` mit `deps.pluginId`); ein `beforeWrite` in `way.spec`
//   wird überschrieben, und es gibt keinen Parameter, der den Schnappschuss abschaltet. Wirft `way.prepare`, wird nichts geschrieben. Ein Doppelklick schreibt einmal (Sperre im Halter).
//   Ausgenommen ist allein ein Weg mit eigenem `apply`, der nichts im Vault überschreibt (Welle 42, unten).
// - **Änderungen prüfen (Welle 42, K-B):** mit `deps.changeReview` prüft der Nutzer jeden Vorschlag, bevor er überschreibt (`acceptPanel`, `spec.review`). Abgelehntes und Kommentare stehen danach als
//   Block im Auftragsfeld, hinter dem eigenen Text (nur ein unverändert am Ende stehender früherer Block wird ersetzt); abgeschickt wird nichts von selbst.
// - **Eingaben gehen nie verloren.** Das Auftragsfeld wird aus `live().draft` nur beim Aufbau gefüllt. Nach einem Ergebnis, das eine Runde ist, bleibt der abgeschickte Auftrag markiert stehen (Tippen ersetzt ihn);
//   „Neu“ leert ihn. Was während des Laufs getippt wurde, bleibt unmarkiert stehen. Bei Fehler und Abbruch bleibt der Text im Feld.
// - **Prüfliste und Felder werden am Ende jedes Laufs und jedes Schreibens neu gezeichnet** (Übergang von `busy()` wahr nach falsch, über `run` und `apply`; Erfolg, Abbruch, Fehler, fehlgeschlagenes Übernehmen),
//   damit ihre Slots den Zustand selbst bestimmen: Sperren, die ein Slot setzt, bleiben seine Sache. Der Rahmen selbst sperrt beide im Lauf nur zu, nie auf (`renderControls`), und das Ereignis `session` kommt noch im
//   Lauf, zeichnet sie also gesperrt. Ohne das Neuzeichnen blieben nach jedem Verfeinern der Ablehnen-Knopf und die Zahlenfelder gesperrt (gemessen von svg-studio am Rahmen 0.96.0). Die Vorschau wird dabei nicht
//   neu gezeichnet (teuer, und ein neues Ticket verwürfe ein laufendes Zeichnen); die Felder bekommen den Text, den die Vorschau zeigt, Runde oder Bestand.
// - **Ids sind je Rahmen eindeutig** (Zähler im Modul): die Hinweise an gesperrten Schreibwegen tragen `okit-prompt-panel-<n>-…`.
// - **Eine asynchrone Vorschau, die nach einem neueren Zeichnen fertig wird, schreibt nicht mehr in den Platz:** jedes Zeichnen bekommt ein eigenes Wurzelelement, das beim nächsten Zeichnen
//   mit dem alten Inhalt abgehängt wird; dazu sagt `ctx.current()` dem Slot, ob sein Zeichnen noch gilt.
// - **Antworttext aus dem Modell und der Linkschutz (Station 4 und 5):** der Antwortbereich zeigt den laufenden Text über `StreamArea.setTail`, und das setzt reinen Text (`tailEl.setText`, `stream-area.ts`),
//   es rendert kein Markdown. Ein gestreamtes `![](https://…)` wird deshalb nie ein `img` (Test `rendert keinen Markdown`). Was ein Plugin in der Vorschau (`renderPreview`) selbst rendert, ist seine Sache
//   und läuft für Modelltext über `neutralizeModelMarkdown` (`.claude/rules/fernquellen.md`).
//
// ## Kopieren und Warteschlange (Welle 42, Runde B: E3, E5, E6)
//
// - **Kopieren** (`createCopyButton`): unter dem Antwortbereich, sichtbar ab der ersten fertigen Runde und nicht im Lauf; kopiert den Rohtext der **aktiven** Runde (`slots.roundText`), zur Klickzeit gelesen.
// - **Warteschlange** (Halter `enqueue`, code-kit `panel-host` seit 0.106.0): „Abbrechen“ ruft `host.abortCurrent()` (ohne Warteschlange dasselbe wie `abort()`): es trifft nur das laufende Ziel, das nächste startet.
//   „Alle abbrechen“ (`host.abortAll()`) steht nur, wenn die Warteschlange mehr als ein Ziel hat, und bleibt während der ganzen Warteschlange stehen (auch beim letzten Ziel, sonst rückte der Knopf unter dem Zeiger weg).
//   Den Zustand je Ziel zeichnet der Slot `renderQueue` unter den Knöpfen; er wird nur bei geändertem Stand der Warteschlange oder der Sperre neu gezeichnet. Mit `queueTargets` legt Senden die Warteschlange an.
//
// ## Wege ohne Schreiben, Editor-Slot, Senden-Beschriftung (Welle 42, Bestellung transmute)
//
// - **Ein Weg mit eigenem `apply`** (`PromptPanelOwnWay`, Spec § 7.4: nur für Wege, die nichts Vorhandenes im Vault überschreiben, etwa die Zwischenablage). Die Garantien des Schreibens oben (Schnappschuss,
//   Prüfung, Sperre im Halter, Runden leer) gelten für ihn nicht: er ändert die Sitzung nicht. Die Typen schließen aus, dass ein Weg beides hat (`spec` und `apply`).
// - **Editor-Slot** (`renderEditor` + `editorKey`): jedes `setSession` ruft `renderAll`; Bedienteile, Prüfliste, Felder und Vorschau zeichnen dann neu, ein Eingabefeld darin verlöre beim Tippen Fokus
//   und Undo. Der Editor-Slot bleibt stehen, solange sein Schlüssel gleich ist und die Sitzung die selbst gesetzte ist; jede fremde Änderung zeichnet ihn aus der Sitzung neu (Opus-Review: sonst
//   überschrieb ein zweites Fenster am Halter Getipptes, und nach Verwerfen stand die alte Regel im Feld). Im Lauf und beim Schreiben ist der Platz `inert`, seine Bedienelemente sind `disabled`.
// - **Senden-Beschriftung** (`sendLabel`): ohne Slot unverändert `strings.create` beziehungsweise `strings.refine`.
// - **`toggleThinking()`** macht das Fenster zum Ziel von `registerThinkingCommand` (seit 0.130.0, aus der App yijing-oracle).
// - **Gemessen** (Treiber `pilot/prompt-panel-luecken.ts`, Obsidian 1.15.1, macOS, Zweitinstanz, 7 von 7 grün): Tippen im Regel-Feld behält Element, Fokus und Schreibmarke; der Editor-Befehl `undo` wirkt im Feld;
//   ein anderer Schlüssel ersetzt es; im Lauf gesperrt, nach Abbrechen frei; eigener Weg mit echter Maus; Senden-Beschriftung; dasselbe Tippen und der eigene Weg bei emuliertem Telefon. Nicht gemessen: iOS, iPadOS, Windows, Linux,
//   `toggleThinking` am echten Befehl. Rückfallprobe `pilot/prompt-panel.ts` am selben Stand: 11 von 11.
//
// ## Abweichungen von `shell.ts`, mit Grund
//
// - **`requestClose()` liefert `void`, nicht `boolean`** (shell.ts: „schließen ja/nein“). Grund: Obsidian wartet in `onClose` nicht auf einen Dialog, die Ansicht ist beim Antworten schon weg. Der Dialog läuft deshalb nach
//   `destroy()` weiter und erreicht den **Halter**, nicht den Rahmen: „Verwerfen“ ruft `host.discard()`, jeder andere Ausgang lässt die Sitzung beim Halter (Test „Schließen: der Dialog läuft nach destroy weiter“). Wer
//   `onClose` baut (Etappe 3), ruft `void panel.requestClose()` und danach `panel.destroy()`; ein Rückgabewert, der über das Schließen entschiede, gäbe es nicht mehr zu entscheiden.
// - **Jedes Zeichnen der Vorschau bekommt ein eigenes Wurzelelement.** Grund: `ctx.current()` schützt nur einen Slot, der es nach dem `await` fragt; das Element schützt auch einen, der es vergisst (Spec § 11: eine späte
//   Vorschau schreibt nicht mehr in den Platz).
// - **Schreibwege von außen** (`ways()`, `accept(id)`, Welle 41): ein Träger registriert je Weg einen Befehl mit `checkCallback` auf `ways()` und `accept(id)` im Lauf. `accept` ist kein zweiter Schreibweg: es drückt
//   den Knopf (gleiche Sperre `wayState`, gleicher Pfad `acceptVia`). Ist das Fenster zu, gibt es keinen Rahmen und damit keinen Befehl (der Träger meldet ihn als nicht verfügbar).
// - **Die Schreibweg-Knöpfe bleiben stabil** (`renderWays`): bei gleicher Form der Wegliste (Anzahl, Beschriftungen, Reihenfolge) behält `refreshAccept()` und jedes andere Neuzeichnen die Knopf-Elemente und setzt nur das Weg-Objekt
//   neu; der Klick liest den Weg zur Klickzeit. shell.ts baute sie bei jedem Aufruf neu. Grund: der `mousedown` auf einen Knopf aktiviert das Blatt des Fensters, das Plugin ruft dabei `refreshAccept()`, und ein ersetzter
//   Knopf bekommt das `mouseup` ohne `mousedown` (kein `click`): Übernehmen verpuffte ohne Meldung (gemessen von svg-studio im echten Obsidian, Rahmen 0.98.0). Gleiche Falle an anderen Stellen, mit Urteil: **Hinweise (`notices`)** sind Knöpfe des Plugins, und `host.offer` meldet `target` (ohne Runde und Lauf auch `session`, mit neuem Sitzungsobjekt) bei jedem Angebot, auch bei einem
//   Blattwechsel ohne Zieländerung; `renderNotices` zeichnet sie deshalb nur neu, wenn sich ihr Schlüssel ändert (Ziel nach `sameTarget` mit Zeilen und Blockinhalt, `kept`, `offered`, die übrigen Sitzungsfelder per Referenz), in
//   jedem Weg, der sie zeichnet (`target`, `session`, `renderAll`); der Kopf ersetzt keine Elemente (`setText`) und braucht den Schlüssel nicht, er folgt Modell und Güte. shell.ts baute die Hinweise bei jedem Ereignis neu (svg-studio: Reparatur-Knopf
//   verpuffte). Ein Slot, der von etwas außerhalb der Sitzung abhängt, zeichnet sich selbst neu (`setSession` mit neuem Feld oder eigener Aufruf).
//   Urteil je Slot (Teil 0e; die frühere Annahme „kein Blattwechsel“ stimmte nicht: ohne Runde ersetzt `offer` die Sitzung bei jedem Angebot und meldet `session`): **Bedienteile** (`renderControls`), **Prüfliste** (`renderChanges`) und **Felder**
//   (`renderFields`) tragen Knöpfe und Eingabefelder des Plugins und gelten für denselben Schlüssel samt `busy` (sie werden beim Zeichnen gesperrt), die Felder zusätzlich mit dem Text, den sie bekamen; erzwungen zeichnen sie am Ende eines
//   Laufs und Schreibens (`run`, `apply`, `releaseAfterBusy`). Die **Rundenliste** hängt nur an `session.rounds` und zeichnet bei einer anderen Referenz darauf. Die **Vorschau** zeichnet weiter bei jedem Angebot: sie ist der Weg, auf dem eine
//   auf der Platte geänderte Datei sichtbar wird (der Schlüssel kennt die Platte nicht), und sie trägt keine Bedienung des Rahmens. **Neu**, **Verwerfen**, **Senden** und **Abbrechen** feste Knöpfe.
// - **`refreshControls()` zeichnet die Bedienteile auf Zuruf neu (Welle 38, Teil D, Bestellung lingotuner).** Mit offenen Runden meldet der Halter einen Zielwechsel nur als `target`, und `target` zeichnet Station 3 nicht:
//   lingotuners Quellen-Chips und das Textfeld blieben auf dem alten Stand (Smoke ML1 bis ML7). Bewusst die Methode und kein Neuzeichnen bei jedem `target`: nur das Plugin weiß, wann sein Slot veraltet ist, und ein Neuzeichnen
//   bei jedem Angebot nähme allen Trägern den Fokus aus einem aktiven Feld (lingotuner Smoke B10). Im Lauf und beim Schreiben zeichnet sie nicht (Ergebnis `"busy"`): das Ende des Laufs zeichnet den Slot ohnehin neu
//   (`run`, `apply`). Fokus: steht er in einem Textfeld des Slots (`textarea`, `input` mit Texteingabe, `contenteditable`), wird das Neuzeichnen aufgeschoben (`"deferred"`) und geschieht einmal, sobald der Fokus den
//   Slot verlässt; auf einem anderen Element des Slots (Chip, Regler) zeichnet sie gleich und gibt den Fokus dem Element an derselben Stelle (Index unter den fokussierbaren Elementen des Slots) zurück, sonst niemandem.
// - **Keine Abweichung mehr beim Entsperren:** `shell.ts` zeichnete nach jedem Laufende alles neu (`runInner` `finally`, `stop()`: `settle(); renderAll()`); der erste Stand dieses Rahmens zeichnete nur die Bedienteile
//   (ein Fehler, keine gewollte Abweichung). Seit dem Fix zeichnet er Prüfliste und Felder neu und die Vorschau nicht; das ist der einzige Unterschied zum Neuzeichnen von allem, und er hat den Grund oben (die Vorschau ist teuer).
// - **Die Rundenliste erscheint ab zwei Runden** (`minItems` des Bausteins `buildVersionList`, Standard 2) wie in svg-studio, dem besten Exemplar; bei einer Runde zeigt die Vorschau sie ohnehin.
//
// ## Gemessen im echten Obsidian
//
// Pilot `pilot/prompt-panel.ts` (Gast `pilot/prompt-panel-view.ts`: Ansicht mit diesem Rahmen, Halter `createPromptPanelHost`, Lauf über Zeitgeber ohne Endpunkt), Lauf vom 2026-11-18 am Commit 7692339:
// **Obsidian 1.15.1** (`apiVersion`; die Programmhülle meldet im User-Agent 1.12.4), **macOS (MacIntel), Desktop**, Zweitinstanz mit frischem Profil, Live Preview. **10 von 10 grün**, nichts übersprungen, nichts ungemessen.
// Rohzeilen: `prompt-panel-rohzeilen.txt` im Planungsordner der Welle 36 (Kit-Linie). Ein erster Lauf am Commit 14ffbe6 galt nicht (ein fremder Lauf tauschte das Pilot-Plugin im Staging-Vault, Exit 6;
// dazu war Q8 durch einen Treiberfehler rot, nicht durch den Rahmen).
//
// - **Q1 grün** Senden mit Strg+Enter startet genau einen Lauf; der Antworttext wächst (35 → 78 Zeichen in 0,9 s), das Denken ist sichtbar; Abbrechen löst das `AbortSignal` aus, die Statuszeile sagt „Stopped.“,
//   der Auftragstext steht noch im Feld und im Entwurf.
// - **Q2 grün** Ansicht schließen im Lauf: der Lauf läuft weiter (Signal nicht ausgelöst), die Statusleiste zeigt „Pilot panel: running“; Wiederöffnen zeigt den bisherigen Text (35 → 134 → 174 Zeichen), den Auftrag im
//   Feld und den Abbrechen-Knopf, der Eintrag der Statusleiste ist weg.
// - **Q3 grün** Lauf endet bei geschlossener Ansicht: Meldung „… the result is ready …“, Eintrag „result waiting“, eine Runde in der Sitzung; beim Öffnen steht die Vorschau, der Eintrag ist weg.
// - **Q4 grün** Block ersetzen in einer Markdown-Notiz: genau ein neuer Schnappschuss unter `.obsidian/plugins/okit-pilot/snapshots/by-file/…`, mit dem ganzen alten Notiztext; Strg+Z (echte Taste) stellt die Notiz her.
//   Zwischen der letzten Änderung im Editor und Übernehmen lagen mehrere Sekunden (nicht gemessen, aber weit über den 600 ms aus Pilot `note-edit`, P9); der kurze Abstand von 100 ms ist hier nicht geprüft.
// - **Q5 grün** Einfügen an der Schreibmarke und „Save as file“ legen keinen Schnappschuss an (Anzahl 1 → 1 → 1).
// - **Q6 grün** Block von Hand geändert, dann Übernehmen: nichts geschrieben, Grund „Block changed: …“, die Runde bleibt, kein Schnappschuss.
// - **Q7 grün** Zwei Ansichten im geteilten Fenster am selben Halter: vier Ids `okit-prompt-panel-<n>-hint-<i>`, alle verschieden; ein Senden im zweiten Rahmen startet keinen zweiten Lauf; beide zeigen denselben Text.
// - **Q8 grün** Tab-Weg: Neu → Modellzeile (Auswahl, Neu laden) → Auftragsfeld → Senden → Gedankenblock/Kopierknopf → Rundenliste → Übernehmen → Verwerfen, in der Reihenfolge der Stationen. Der gesperrte Weg trägt
//   `aria-describedby`; der Zugänglichkeitsbaum (CDP `Accessibility.getPartialAXTree`) liefert als Beschreibung den Grund („Insert at cursor: Open a note first“), `disabled` ist gesetzt. Ein gesperrter Knopf nimmt keinen
//   Tab-Fokus: gelesen wird der Grund über den Zugänglichkeitsbaum, nicht über die Tab-Reihe.
// - **Q9 grün** Ansicht schließen mit einer Runde: der Dialog „1 unapplied round(s) …“ mit „Keep“ und „Discard“ erscheint nach dem Schließen; Escape behält (Runde bleibt, beim Wiederöffnen steht sie da); „Discard“ verwirft.
//
// Layout und Bedienung am echten Fenster (Welle 36, k9u; Treiber `pilot/prompt-panel-layout.ts`, Obsidian 1.15.1, macOS, Zweitinstanz, Bilder hell und dunkel):
// - **L1 grün** 300 × 420 px, Deutsch, Sperrgrund mit vier Zeilen: der Hinweis der Fußzeile steht auf einer Zeile (voller Text im DOM, `aria-describedby` und `title`), Verwerfen steht mit den Wegen in einem Umbruch-Behälter
//   (zwei statt drei Zeilen); Fußzeile 106 von 382 px (28 %), Eingabe und Senden bei scrollTop 0 an allen vier Ecken sichtbar, jedes Bedienelement nach PP24-Probe erreichbar. Am Stand 0.104.0 rot (Fußzeile 195 px, 51 %, Senden 0 von 3).
// - **L2 grün** 320 px Breite: alle Knöpfe erreichbar, nichts ragt nach rechts; Verwerfen bricht gewollt um, solange es nicht neben „Als Datei speichern“ passt.
// - **L3 grün** leeres Fenster: der Antwortbereich trägt `is-idle` (1 px, unsichtbar, ohne Platz, im Baum für `aria-live`), kein leerer Kreis; im Lauf 143 px, mit Ergebnis 90 px (Mindesthöhe 6em). Am Stand 0.104.0 rot (90 px, Kreis).
// - **L4 grün** der gekürzte Sperrgrund ist ein Umschalter (`button`, `aria-expanded`): Tab erreicht ihn in drei Schritten ab Senden, Enter zeigt den vollen Text (60 px, im Bild), Leertaste klappt zu. Rot am Stand vor Teil 1c (kein Knopf).
// - **K1 grün** Klick mit echter Maus auf einen Schreibweg, nachdem der Editor aktiv war, mit Angebot und `active-leaf-change` im `mousedown`: der Knopf bleibt im Dokument, der Block wird ersetzt. Rot an 0.99.0 und 0.97.0 (Knopf ersetzt, Notiz unverändert).
// - **K2 grün** Prüfliste mit zwei Karten: im Lauf 8 von 8 Knöpfen gesperrt (Gegenprobe), nach dem Lauf 0 von 8, ein Klick auf „Annehmen“ kommt an. Rot an 0.97.0 (nach dem Lauf 8 von 8 gesperrt).
//
// Ungemessen: iOS und iPadOS, Windows, Linux, der Kompaktmodus der Seitenleiste, Layout mit mehr als zwei Wegen und anderen Sprachen als Deutsch und Englisch, ein echter Endpunkt (der Lauf ist ein Zeitgeber).

import { normalizePath, TFile, type App } from "obsidian";
import { sameTarget, taskKind, type PanelSession, type Target } from "../kit/panel-session";
import { selectRound } from "../kit/rounds";
import { errorMessage } from "../kit/error-message";
import type { HostAcceptOutcome, HostEvent, HostQueueEntry, HostRunCall, HostRunResult, HostStatusPhase, PanelHost } from "../kit/panel-host";
import { roundModel, withModelName } from "../kit/round-model";
import { markChatHost } from "./chat-host";
import { confirmAction } from "./confirm";
import { createCopyButton } from "./copy-button";
import type { LlmConnection } from "./llm-connection";
import { buildModelBar, type ModelBar, type ModelBarThinkingResult } from "./model-bar";
import { acceptPanel, isNotUtf8, snapshotBeforeWrite, type AcceptEnv, type AcceptOutcome, type AcceptSpec } from "./panel-accept";
import type { PromptHistoryStep } from "./prompt-history-types";
import type { ImageInputStep } from "./prompt-images-types";
import { resolvePromptPanelStrings, type PromptPanelStrings } from "./prompt-panel-strings";
import { buildSnapshotBrowserButton, type SnapshotBrowserOptions, type SnapshotTarget } from "./snapshot-browser";
import type { ChangeReviewStep } from "./change-review";
import { buildStatus, paintStatus } from "./status-indicator";
import { buildStreamArea, type StreamArea } from "./stream-area";
import { thinkingLevelTexts, thinkingOffTexts, type ThinkingControlOptions } from "./thinking-control";
import { buildVersionList } from "./version-list";

/** Ein Schreibweg des Fensters: ein eigener, sichtbarer Knopf. Der Rahmen schreibt über `acceptPanel`; das Plugin beschreibt nur. */
export interface PromptPanelWay<S> {
  /** Stabile Kennung (Test, Smoke). */
  id: string;
  /** Beschriftung des Knopfes. */
  label: string;
  /** Der Grund, aus dem dieser Weg jetzt nicht geht (Knopf gesperrt, Grund sichtbar daneben und über `aria-describedby` gelesen), sonst `null`. Wird bei jedem Zeichnen und bei `refreshAccept()` neu bewertet. */
  blockedReason?(s: S): string | null;
  /** Was geschrieben wird. Den Haken `beforeWrite` setzt der Rahmen selbst; ein mitgebrachter wird überschrieben. */
  spec: Omit<AcceptSpec, "beforeWrite">;
  kind(s: S): "create" | "refine";
  /** Nur für das Ziel `new`: Block am Cursor, Datei als Anhang mit Verweis, oder (seit 0.111.0) neue Notiz ohne Verweis (`spec.newNote`). */
  where?: "block" | "file" | "note";
  /** Seit 0.111.0: das Ziel dieses Wegs, wenn es nicht das der Sitzung ist. Standard: `s.target`. Ein Weg mit einem anderen Ziel (und jeder Weg mit `where: "note"`, der ohnehin immer neu
   *  anlegt) hängt die Sitzung nach dem Schreiben nicht um: sie bleibt auf ihrem Ziel (der Halter bekommt kein `retarget`), die Runden werden wie nach jedem Erfolg geleert. */
  target?(s: S): Target;
  /** Eigene Puffer vor dem Schreiben sichern (3d-codeblocks: offene `.shapes`-Ansichten speichern). Wirft es, wird nichts geschrieben; die Meldung kommt über `deps.accept.strings.notApplied`. */
  prepare?(s: S): Promise<void>;
  /** Ein Weg mit `spec` schreibt über den Rahmen; ein eigenes `apply` hat nur `PromptPanelOwnWay`. */
  apply?: never;
}

/** Was `apply` eines eigenen Wegs melden darf: `ok` mit Meldung (Erfolg) oder Fehlertext. Ohne Rückgabe meldet der Rahmen nichts (der Weg hat selbst gemeldet, etwa die Zwischenablage). */
export interface PromptPanelApplyResult {
  ok: boolean;
  message: string;
}

/** Seit Welle 42: ein Weg, der nichts Vorhandenes im Vault überschreibt (Zwischenablage, „Muster kopieren“; Spec § 7.4). Er hat statt `spec` ein eigenes `apply`. **Ein Weg, der in den Vault
 *  überschreibt, gehört nicht hierher:** der Rahmen legt keinen Schnappschuss an, fragt „Änderungen prüfen“ nicht und sperrt den Halter nicht. Sitzung, Runden und Auftragsfeld bleiben stehen;
 *  wer sie verwerfen will, tut es selbst über den Halter. Solange `apply` läuft, ist sein Knopf gesperrt (ein zweiter Klick startet nichts). Gesperrt wie jeder Weg ohne Runde, im Lauf, beim
 *  Schreiben und mit `blockedReason`. Wirft `apply`, steht `deps.accept.strings.notApplied` im Status. */
export interface PromptPanelOwnWay<S> {
  /** Stabile Kennung (Test, Smoke). */
  id: string;
  /** Beschriftung des Knopfes. */
  label: string;
  /** Wie bei `PromptPanelWay.blockedReason`. */
  blockedReason?(s: S): string | null;
  /** Läuft beim Klick (und bei `accept(id)`) mit der Sitzung zur Klickzeit. */
  apply(s: S): PromptPanelApplyResult | void | Promise<PromptPanelApplyResult | void>;
  spec?: never;
}

/** Ein Knopf der Fußzeile: schreibt über den Rahmen (`PromptPanelWay`) oder hat ein eigenes `apply` (`PromptPanelOwnWay`). */
export type PromptPanelAnyWay<S> = PromptPanelWay<S> | PromptPanelOwnWay<S>;

/** Der Zustand eines Schreibwegs, wie ihn sein Knopf zeigt (seit Welle 41, für Befehle und Hotkeys). */
export interface PromptPanelWayState {
  id: string;
  label: string;
  /** Der Knopf ist jetzt drückbar: mindestens eine Runde, weder Lauf noch Übernehmen, kein Sperrgrund. */
  open: boolean;
  /** Der Sperrgrund des Wegs (`blockedReason`), sonst `null`. Ohne Runde oder im Lauf ist `open` auch bei `null` falsch. */
  blocked: string | null;
}

/** Was ein Zeichnen der Vorschau fragen darf. */
export interface PreviewCtx {
  /** Gilt dieses Zeichnen noch? Nach einem `await` prüfen, bevor der Slot schreibt. */
  current(): boolean;
}

/** Was ein Hinweis am Fenster tun darf. */
export interface NoticeCtx<S> {
  /** Gilt dieses Zeichnen noch? Nach `await` prüfen, bevor der Host beschrieben wird. */
  current(): boolean;
  /** Läuft gerade ein Lauf oder Übernehmen? Dann sind Knöpfe gesperrt. */
  busy(): boolean;
  session(): S;
  /** Die Sitzung ersetzen (eine lokale Regelrunde) und neu zeichnen; im Lauf und beim Übernehmen wirkungslos. */
  setSession(s: S): void;
  /** Einen Lauf mit eigener Anfrage starten (gleiche Sperre, gleicher Abbruch wie das Senden). */
  run(instruction: string, exec: (call: HostRunCall<S>) => Promise<HostRunResult<S>>): void;
  setStatus(phase: HostStatusPhase, text: string): void;
}

/** Was die Änderungen am Fenster tun dürfen: den Zustand lesen und eine Entscheidung (neue Sitzung) zurückgeben. */
export type ChangesCtx<S> = Pick<NoticeCtx<S>, "busy" | "session" | "setSession" | "setStatus">;

/** Die formatgebundenen Teile; `R` ist die Runde des Formats, `S` seine Sitzung. `fresh` und `run` stehen nicht hier, sondern in den Optionen des Halters (der Lauf überlebt das Fenster). */
export interface PromptPanelSlots<R, S extends PanelSession<R>> {
  /** Die Vorschau der Runde (mit `round === null` der Stand des Ziels, mit `text === null` der Leerzustand). Darf asynchron sein. */
  renderPreview(host: HTMLElement, round: R | null, text: string | null, ctx: PreviewCtx): void | Promise<void>;
  /** Darf der Text des Ziels ohne Runde als Vorschau stehen? Fehlt der Slot, zeigt das Fenster ohne Runde keine Vorschau. */
  canPreviewBase?(text: string): boolean;
  /** Die Änderungen der aktiven Runde (die Prüfliste). Wird auch am Ende jedes Laufs und Schreibens neu gezeichnet (nicht nur bei einem neuen Ergebnis); `ctx.busy()` sagt, ob gesperrt zu zeichnen ist. */
  renderChanges(host: HTMLElement, round: R | null, session: S, ctx: ChangesCtx<S>): void;
  roundLabel(round: R, index: number): string;
  roundMeta(round: R): string;
  /** Der Text nach dieser Runde (Vorschau). */
  roundText(round: R): string;
  /** Die Messzeile unter der Modellzeile. **Nur bei `measured: true` sichtbar** (Zahlen dieses Modells); bei `false` (nicht gemessen, mit oder ohne Verweis auf ein anderes Modell) bleibt sie verborgen und `text` ungenutzt. */
  quality(model: string, task: "create" | "refine"): { measured: boolean; text: string };
  /** Die Schreibwege; der erste ist der Hauptknopf. Ein Weg ohne Schreiben in den Vault darf ein eigenes `apply` haben (`PromptPanelOwnWay`). */
  acceptWays(session: S): PromptPanelAnyWay<S>[];
  /** Seit Welle 42: die Beschriftung des Senden-Knopfs für diese Sitzung (etwa „Vorschau“ auf einem Datei-Ziel ohne Runde). `undefined` oder leer: die Vorgabe (`strings.create` bei `task === "create"`,
   *  sonst `strings.refine`). Neu gelesen bei jeder neuen Sitzung, jedem Zielwechsel und `refreshModelBar()`; ein Slot, der von etwas anderem abhängt, ruft das Letzte. */
  sendLabel?(session: S, task: "create" | "refine"): string | undefined;
  /** Seit Welle 42: ein Platz für Eingabefelder, die beim Tippen stehen bleiben (die Regel-Felder eines Ersetzers), am Anfang von Station 5, vor der Vorschau. `renderControls`, Prüfliste, Felder und Vorschau
   *  zeichnen bei jeder neuen Sitzung neu, ein Feld dort verlöre beim Tippen Fokus und Undo. Dieser Slot wird nur neu gezeichnet, wenn sich `editorKey(session)` ändert (beim Aufbau immer); beim
   *  Tippen setzt er die Sitzung über `ctx.setSession`, und weil der Schlüssel gleich bleibt, bleibt das Element. **Handler lesen die Sitzung über `ctx.session()`, nie die beim Zeichnen gefangene.**
   *  Im Lauf und beim Schreiben ist der ganze Platz `inert` (auch `contenteditable`), dazu setzt der Rahmen seine `input`, `button`, `select` und `textarea` auf `disabled` und gibt danach frei, was er
   *  selbst gesperrt hat; der Slot sperrt nie nach `ctx.busy()` (er würde nicht neu gezeichnet). */
  renderEditor?(host: HTMLElement, round: R | null, session: S, ctx: ChangesCtx<S>): void;
  /** Der Schlüssel zu `renderEditor`. Der Slot bleibt nur stehen, wenn der Schlüssel gleich ist **und** die Sitzung die ist, die er selbst über das `ctx` dieses Zeichnens gesetzt hat. Jede andere
   *  Änderung zeichnet neu, auch bei gleichem Schlüssel (zweites Fenster am Halter, Verwerfen, Übernehmen, Neu, ein `setSession` aus einem anderen Slot). **Auch verzögerte Nacharbeit eines Tippens
   *  (entprelltes Rechnen, das die Sitzung ergänzt) geht deshalb über das `ctx` von `renderEditor`,** sonst verliert das Feld mitten im Tippen den Fokus. Das `ctx` eines früheren Zeichnens schreibt
   *  nichts mehr: was beim Neuzeichnen noch aussteht, verfällt. Fehlt der Sitzung beim Zeichnen etwas Abgeleitetes, stößt der Slot das Rechnen deshalb selbst neu an (verzögert, über das neue `ctx`).
   *  Der getippte Stand gehört nicht in den Schlüssel. Fehlt er, zeichnet der Slot wie die Prüfliste
   *  bei jeder geänderten Sitzung neu. */
  editorKey?(session: S): string;
  /** Die eigenen Bedienteile in Station 3 (Stil, Sprache, Folienzahl). Der Rahmen sperrt ihre Knöpfe und Felder im Lauf und beim Schreiben und zeichnet sie nach jedem Wechsel dieses Zustands neu. */
  renderControls?(host: HTMLElement, ctx: ChangesCtx<S>): void;
  /** Der Lauf startet auch mit leerem Feld; das Feld trägt den Hinweistext „Zusätzlicher Hinweis (optional)“. */
  instructionOptional?: boolean;
  /** Die Ziele, die Senden als Warteschlange abarbeitet (je Ziel ein Lauf, `call.queued`). Ohne Slot oder bei leerer Liste startet Senden wie bisher einen Lauf. Die Regel für den leeren Auftrag bleibt. */
  queueTargets?(session: S): readonly Target[];
  /** Station 3, unter den Knöpfen: der Zustand je Ziel der Warteschlange (wartet, läuft, fertig, abgebrochen, Fehler). Nur mit Zielen gerufen, neu bei geändertem Stand oder geänderter Sperre.
   *  Der Rahmen sperrt hier nichts; `ctx.busy()` sagt, ob ein Lauf geht. */
  renderQueue?(host: HTMLElement, items: readonly HostQueueEntry[], ctx: ChangesCtx<S>): void;
  /** Hinweise zum Text, auf dem die Sitzung steht, mit Knöpfen, die über `ctx` eine Regelrunde setzen oder einen Lauf starten. Wird bei jedem Zeichnen mit leerem `host` gerufen. */
  notices?(host: HTMLElement, ctx: NoticeCtx<S>): void;
  /** Die Felder unter der Vorschau für den Text, den die Vorschau zeigt. Wird wie `renderChanges` am Ende jedes Laufs und Schreibens neu gezeichnet, ohne dass die Vorschau neu gezeichnet wird. */
  renderFields?(host: HTMLElement, text: string | null, session: S, ctx: ChangesCtx<S>): void;
  dispose?(): void;
}

export interface PromptPanelDeps {
  app: App;
  lang: "en" | "de";
  llm: LlmConnection;
  /** Zustand und Schalter der Denk-Steuerung in der Modellzeile (ohne Texte). */
  thinking: Pick<ThinkingControlOptions, "family" | "backend" | "current" | "onLevel" | "setLevel" | "levelPicker">;
  /** Aktueller Text des Ziels; `null`: das Ziel ist weg (oder es gibt keinen, beim neuen Ziel). */
  readTargetText(t: Target): Promise<string | null>;
  openSettings(): void;
  /** Kennung des Plugins für den Schnappschuss (`file-snapshot`) und für „Stände dieser Datei“ in der Fußzeile. */
  pluginId: string;
  /** Zusätze für „Stände dieser Datei“ (`snapshot-browser`): etwa ein alter Lauf-Ordner (`legacy`) oder eigene Texte; die Sprache folgt `lang`. */
  snapshots?: Omit<SnapshotBrowserOptions, "pluginId" | "path" | "onRestored"> & {
    /** Welche Datei „Stände dieser Datei“ zum Ziel zeigt (etwa die geschriebene `name.edit.*` statt des Originals), samt `pluginId` und `binary`; `null`: keine, der Knopf fehlt. Fehlt die Option, gilt die Datei des Ziels. */
    target?: (t: Target) => SnapshotTarget | null;
  };
  /** Seit Welle 45: das Ziel neu bestimmen, nachdem „Stände dieser Datei“ etwas zurückgeholt hat. Ein Block- oder Markierungs-Ziel trägt den Text von davor als Fingerabdruck, das nächste Übernehmen
   *  meldete sonst „Block geändert“. Der Plugin-Code nimmt denselben Weg wie beim Öffnen. Liefert er ein Ziel in DERSELBEN Datei (gleicher normalisierter Pfad), setzt der Rahmen es in die Sitzung, die Runden bleiben.
   *  Nennt es eine andere Datei (etwa weil der Weg die aktive Notiz liest und inzwischen eine andere vorn ist), bleibt das alte Ziel, die Statuszeile sagt es und Übernehmen darauf bricht ab, bis die Runden weg sind. Bei `null` und ohne Rückruf bleibt
   *  das Ziel (der Rahmen schreibt es nie selbst um). Wirft er, steht der Grund in der Statuszeile. Die Antwort verfällt, wenn die Sitzung inzwischen ein anderes Ziel hat oder ein Lauf geht. */
  retarget?(session: PanelSession<unknown>): Target | null | Promise<Target | null>;
  accept: Omit<AcceptEnv, "settings" | "choose">;
  strings?: Partial<PromptPanelStrings>;
  /** Standard: `confirmAction` des Kits. */
  confirm?: (message: string, labels: { confirm: string; cancel: string }) => Promise<boolean>;
  /** Welle 42 (K-B): „Änderungen prüfen“ vor dem Überschreiben (`change-review`); `mode` liest die gespeicherte Einstellung, die Sprache folgt `lang`. Fehlt die Option, schreibt der Knopf wie bisher.
   *  Gebaut mit `changeReviewStep(...)` aus `change-review`: so zieht nur ein Träger, der prüfen lässt, die Prüf-Module in sein Bundle. */
  changeReview?: ChangeReviewStep;
  /** Die Bildwahl unter dem Auftragsfeld (DrawPad-Brücke 6): `createPromptImages(...).step` aus `prompt-images`. Fehlt die Option, gibt es keine. Mit Bild darf der Auftrag leer sein, „Neu“ leert es. */
  images?: ImageInputStep;
  /** Der Auftrags-Verlauf (Welle 50): `createPromptHistory(...).step` aus `prompt-history`; der Knopf „Verlauf“ steht neben „Neu“. Fehlt die Option, gibt es keinen. */
  history?: PromptHistoryStep;
}

export interface PromptPanel {
  /** Öffnet den Auftrags-Verlauf (für einen Befehl). `false`: kein Verlauf, ausgeschaltet oder Rahmen zerstört. */
  openHistory(): boolean;
  /** Station 8: Läuft ein Lauf, geschieht nichts (Lauf und Sitzung bleiben beim Halter). Sonst, bei offenen Runden, die Rückfrage Verwerfen oder Behalten; nur „Verwerfen“ verwirft, jeder andere Ausgang behält. */
  requestClose(): Promise<void>;
  /** Zeichnet die Modellzeile samt Denk-Steuerung aus dem Zustand neu (ohne Abruf). */
  refreshModelBar(): void;
  /** Wertet die Schreibwege und ihre Sperrgründe neu aus (die zuletzt aktive Notiz hat gewechselt). */
  refreshAccept(): void;
  /** Seit Welle 41: die Schreibwege der Sitzung mit ihrem Zustand, jetzt bewertet, ohne etwas zu zeichnen (für `checkCallback` eines Befehls). Nach `destroy()` leer. */
  ways(): PromptPanelWayState[];
  /** Seit Welle 41: drückt den Knopf des Wegs `id` von außen (Befehl, Hotkey). Wertet die Wege vorher neu aus wie `refreshAccept()`; ist der Knopf dann gesperrt, geschieht nichts. Sonst derselbe Pfad wie beim
   *  Klick (`prepare`, Schnappschuss, Meldung im Fenster). `false`: nichts geschah (unbekannte id, gesperrt, ohne Runde, Lauf oder Übernehmen, Rahmen zerstört). `true`: der Weg lief; ob er geschrieben hat,
   *  sagt wie beim Klick die Meldung. */
  accept(id: string): Promise<boolean>;
  /** Seit Welle 38: zeichnet die Bedienteile (Slot `renderControls`, Station 3) neu, wenn ihr Stand außerhalb der Sitzung gewechselt hat (etwa die Quelle mit offenen Runden). `"drawn"`: neu gezeichnet;
   *  `"busy"`: im Lauf oder beim Schreiben nicht (das Ende zeichnet ohnehin neu); `"deferred"`: ein Textfeld des Slots hat den Fokus, gezeichnet wird einmal, wenn er den Slot verlässt. Fokus siehe Kopf. */
  refreshControls(): "drawn" | "busy" | "deferred";
  /** Lädt die Modell-Liste der Zeile neu. */
  reloadModels(): void;
  /** Kippt die Denk-Steuerung der Modellzeile (Welle 42): damit ist das Fenster Ziel von `registerThinkingCommand(plugin, () => view?.panel)`. Im Lauf `busy`, nach `destroy()` `gone`. */
  toggleThinking(): Promise<ModelBarThinkingResult>;
  /** Testnaht: wartet auf Lauf, Schreiben, eine laufende Vorschau und ein laufendes `apply` eines eigenen Wegs. */
  settled(): Promise<void>;
  /** Meldet den Rahmen ab und baut ihn ab. Bricht den Lauf nicht ab. */
  destroy(): void;
}

/** Zähler für Ids: zwei Rahmen im selben Dokument haben nie dieselbe id. */
let frameSeq = 0;

/** Was die klebende Fußzeile (Station 7) vom Blatt übernimmt, auf dem das Fenster wirklich liegt (Welle 38, Teil A). Alle Längen in px.
 *  - `background`: die Hintergrundfarbe des nächsten deckenden Vorfahren (Schublade am Telefon, Seitenleiste, Tab), `null` ohne deckenden Vorfahren (dann gilt die Vorgabe `--background-primary`).
 *  - `left`, `right`: der Abstand des Fensters zum Innenrand des rollenden Bereichs; die Fußzeile reicht um so viel nach außen (kein Inhalt scheint links und rechts vorbei).
 *  - `bottom`: der untere Innenabstand des rollenden Bereichs ohne die Tastaturhöhe; um so viel rückt die klebende Fußzeile nach unten bis an seinen Rand (kein Inhalt scheint darunter durch).
 *  - `padBottom`: was am unteren Rand verdeckt ist (Home-Leiste und schwebende Navigationsleiste am Telefon, Statusleiste am Desktop), als Innenabstand der Fußzeile, damit ihre Knöpfe darüber stehen.
 *  - `stick`: am Telefon `false`, wenn die Fußzeile mehr als ein Fünftel des rollenden Bereichs nähme; dann steht sie am Ende des Inhalts statt zu kleben. */
export interface EndFit { background: string | null; left: number; right: number; bottom: number; padBottom: number; stick: boolean }

/** Was `measureEndFit` von der Umgebung liest (im Rahmen: `getComputedStyle`, `elementFromPoint`, Fensterhöhe, `is-phone` am `body`; Tests geben eigene Werte). */
export interface EndFitEnv {
  style(el: Element): Pick<CSSStyleDeclaration, "backgroundColor" | "overflowY" | "paddingBottom" | "getPropertyValue">;
  /** Das oberste Element an einem Punkt des Fensters (`document.elementFromPoint`). */
  hit(x: number, y: number): Element | null;
  viewportHeight: number;
  /** Am Telefon (`is-phone`): nur dort gilt die Fünftel-Regel. Die Suche nach einer Überdeckung am unteren Rand gilt seit 0.112.1 an beiden Geräten. */
  phone: boolean;
  /** Obsidians Variablen am `body`: `--keyboard-height` und `--safe-area-inset-bottom` (beide in px). */
  rootVar(name: string): string;
}

/** Anteil am rollenden Bereich, ab dem die Fußzeile am Telefon nicht mehr klebt. */
export const END_STICK_MAX_SHARE = 0.2;

const px = (v: string): number => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

/** Deckend heißt: eine Farbe mit Deckkraft über null (`transparent`, `rgba(…, 0)` und `… / 0)` zählen nicht). Ein halb durchsichtiger Vorfahr zählt als deckend (benannte Grenze: seine Farbe ist dann
 *  nicht genau, was man sieht; gemessen sind nur deckende Themes). */
function opaque(color: string): boolean {
  const c = color.trim();
  if (c === "" || c === "transparent") return false;
  return !/(,|\/)\s*0(\.0+)?\s*\)$/.test(c);
}

/** Wie tief `measureEndFit` über dem unteren Rand des rollenden Bereichs nach einer Überdeckung sucht (px). */
const END_SCAN_DEPTH = 160;

/** Die x-Werte, an denen `measureEndFit` den unteren Rand abtastet: beide Innenränder (2 px eingerückt) und dazwischen gleich verteilt, höchstens 48 px auseinander. */
function endScanColumns(left: number, right: number): number[] {
  const a = left + 2;
  const b = right - 2;
  if (b <= a) return [(left + right) / 2];
  const n = Math.max(2, Math.ceil((b - a) / 48) + 1);
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

/** Misst, was die klebende Fußzeile `endEl` des Fensters `panelEl` braucht (siehe `EndFit`). Ohne rollenden Vorfahren klebt nichts: die Ränder bleiben 0. Nur der Rahmen ruft das, bei jedem Zeichnen, bei
 *  geänderter Größe und bei einem Themenwechsel; exportiert für die Tests. */
export function measureEndFit(panelEl: HTMLElement, endEl: HTMLElement, env: EndFitEnv): EndFit {
  let background: string | null = null;
  let scroller: HTMLElement | null = null;
  for (let a = panelEl.parentElement; a !== null; a = a.parentElement) {
    const cs = env.style(a);
    if (scroller === null && /^(auto|scroll|overlay)$/.test(cs.overflowY)) scroller = a;
    if (background === null && opaque(cs.backgroundColor)) background = cs.backgroundColor;
    if (background !== null && scroller !== null) break;
  }
  if (scroller === null) return { background, left: 0, right: 0, bottom: 0, padBottom: 0, stick: true };
  const s = scroller.getBoundingClientRect();
  const p = panelEl.getBoundingClientRect();
  const innerLeft = s.left + scroller.clientLeft;
  const innerRight = innerLeft + scroller.clientWidth;
  const innerBottom = s.top + scroller.clientTop + scroller.clientHeight;
  const keyboard = px(env.rootVar("--keyboard-height"));
  const left = Math.max(0, Math.round(p.left - innerLeft));
  const right = Math.max(0, Math.round(innerRight - p.right));
  const bottom = Math.max(0, Math.round(px(env.style(scroller).paddingBottom) - keyboard));
  // Die Fünftel-Regel misst die Fußzeile ohne den Innenabstand, den die letzte Messung gesetzt hat: sonst schaltete sie hin und her (kleben → Abstand wächst → nicht kleben → Abstand fällt → kleben).
  const base = endEl.getBoundingClientRect().height - px(env.style(endEl).getPropertyValue("--okit-prompt-panel-end-pad-bottom"));
  const stick = !env.phone || base <= END_STICK_MAX_SHARE * scroller.clientHeight;
  let padBottom = 0;
  if (stick && keyboard === 0) {
    // Home-Leiste: nur wenn der rollende Bereich bis an den unteren Rand des Fensters reicht (Obsidian setzt die Variable bei offener Tastatur auf deren Höhe, darum nur ohne Tastatur; am Desktop ist sie 0).
    if (innerBottom >= env.viewportHeight - 1) padBottom = px(env.rootVar("--safe-area-inset-bottom"));
    // Was über dem unteren Rand liegt und nicht zum rollenden Bereich gehört, an beiden Geräten nach derselben Regel (Welle 38, Teil 0): am Telefon die schwebende Navigationsleiste im Hauptbereich, am
    // Desktop die Statusleiste über der rechten Seitenleiste (sie liegt im unteren Innenabstand des Bereichs, in den `bottom` die Fußzeile rückt; gemessen 1280 x 800: Leiste 1182..1280 x 773..800,
    // „Discard“ lag darunter). Abgetastet werden die untersten 160 px in Spalten über die ganze Breite des Bereichs, beide Ränder eingeschlossen (die Statusleiste ist schmal und sitzt rechts); der höchste
    // verdeckte Punkt zählt. Nicht am ersten freien Punkt aufhören: die Navigationsleiste schwebt, unter ihr liegt ein Streifen des Bereichs selbst (gemessen 390 x 844: Leiste 760 bis 812, Bereich bis 844).
    // Es zählt nur, was im abgetasteten Streifen beginnt (Oberkante unter innerBottom - 160): der Griff zum Ändern der Breite einer Seitenleiste liegt über die volle Höhe am Rand des Bereichs und
    // gehört nicht zu ihm (gemessen 1280 x 800, erster Lauf des Fixes: 161 px Innenabstand auch ohne Statusleiste); was von weiter oben herabreicht, ist keine Leiste am unteren Rand.
    // Benannte Grenze: eine Überdeckung, schmaler als der Spaltenabstand (höchstens 48 px) und nicht am Rand, kann zwischen zwei Spalten fallen.
    const xs = endScanColumns(innerLeft, innerRight);
    const band = innerBottom - END_SCAN_DEPTH;
    const unten = new Map<Element, boolean>();
    const amRand = (el: Element): boolean => {
      let v = unten.get(el);
      if (v === undefined) { v = !scroller.contains(el) && el.getBoundingClientRect().top > band; unten.set(el, v); }
      return v;
    };
    for (let d = 1; d <= END_SCAN_DEPTH; d += 4) {
      for (const x of xs) {
        const el = env.hit(x, innerBottom - d);
        if (el !== null && amRand(el)) { padBottom = Math.max(padBottom, d + 4); break; }
      }
    }
  }
  return { background, left, right, bottom, padBottom: Math.round(padBottom), stick };
}

export function buildPromptPanel<R, S extends PanelSession<R>>(root: HTMLElement, host: PanelHost<S> & { unloading?(): boolean }, deps: PromptPanelDeps, slots: PromptPanelSlots<R, S>): PromptPanel {
  const uid = ++frameSeq;
  const st = resolvePromptPanelStrings({ lang: deps.lang, ...deps.strings });
  // Ein Haken je Fenster: er merkt sich die Entscheidungen eines nicht geschriebenen Vorschlags.
  const review = deps.changeReview?.(deps.app, deps.lang);
  /** Der zuletzt ins Auftragsfeld gestellte Rückmeldeblock (er wird ersetzt, solange er unverändert am Ende steht). */
  let placedFeedback = "";
  /** Das Ziel, dessen Nachzug nach einem Zurückholen eine andere Datei nannte, samt Meldung (`retargetAfterRestore`). */
  let refused: { target: Target; message: string } | null = null;
  /** Der Grund, aus dem der letzte Klick auf einen Weg nichts geschrieben hat. Er steht neben den Knöpfen: die Statuszeile liegt über Vorschau und Prüfliste und ist beim Lesen der Karten weggescrollt
   *  (HTML Composer, Obsidian 1.16.2, 2026-12-25). Er gilt für genau diesen Stand der Sitzung. */
  let denial: { text: string; target: Target; rounds: S["rounds"] } | null = null;
  /** Das zuletzt geprüfte Ziel (`checkTarget`) und, wenn seine Datei nicht in UTF-8 gespeichert ist, der Hinweis dazu: ihr Übernehmen lehnte ab. */
  let checked: Target | null = null;
  let foreign: string | null = null;
  const confirm = deps.confirm ?? ((message, labels) => confirmAction(deps.app, { message, confirmLabel: labels.confirm, cancelLabel: labels.cancel, warning: true }));
  let destroyed = false;
  /** Ohne Runde: der Text des Ziels, den die Vorschau zeigt (nur wenn `canPreviewBase` ihn zulässt); sonst `null`. */
  let baseShown: string | null = null;
  let previewTicket = 0;
  const previewWork = new Set<Promise<void>>();
  let wasRunning = host.running();
  /** `busy()` beim letzten Zeichnen: der Übergang wahr nach falsch entsperrt Prüfliste und Felder (`releaseAfterBusy`). */
  let wasBusy = host.busy();

  root.addClass("okit-prompt-panel-host");
  const panelEl = root.createDiv({ cls: "okit-prompt-panel" });
  const offChatHost = markChatHost(root);

  // ---- Station 1: Ziel ----------------------------------------------------------------------
  const top = panelEl.createDiv({ cls: "okit-prompt-panel-top" });
  const targetEl = top.createDiv({ cls: "okit-prompt-panel-target" });
  const newBtn = top.createEl("button", { cls: "okit-prompt-panel-new", text: st.newButton, attr: { type: "button" } });
  const hintEl = panelEl.createDiv({ cls: "okit-prompt-panel-hint" });
  const history = deps.history?.(top, {
    app: deps.app,
    lang: deps.lang,
    session: () => host.session(),
    setSession: (next) => host.setSession(next as S),
    setStatus: (phase, text) => { host.setStatus(phase, text); },
    takeInstruction: (text) => { takeInstruction(text); },
  });

  // ---- Station 2: Modell --------------------------------------------------------------------
  const modelBar: ModelBar = buildModelBar({
    app: deps.app,
    containerEl: panelEl,
    llm: deps.llm,
    label: st.modelLabel,
    strings: { lang: deps.lang },
    // Während einer Anfrage und während Übernehmen läuft ein Modellwechsel ins Leere.
    disabled: () => host.busy(),
    // Auch die Bedienteile des Plugins hängen am Modell (Kontext-Grenze); ein fokussiertes Textfeld schiebt das auf (`refreshControlsNow`).
    onChange: () => { renderHeader(); refreshControlsNow(); },
    // Ein früher gemeldetes „kein Endpunkt“ gilt nicht für immer: eine erreichbare Liste nimmt es zurück.
    onRefreshed: (r) => { if (r.reachable) host.clearNoEndpoint(); renderHeader(); },
    onError: (e) => { if (!host.running()) host.setStatus("error", errorMessage(e)); },
    thinking: {
      ...deps.thinking,
      strings: {
        button: (level) => (level === "off" ? st.thinkingOff : st.thinkingOn(thinkingLevelTexts(deps.lang).level(level))),
        offNotPossible: thinkingOffTexts(deps.lang),
        ...thinkingLevelTexts(deps.lang),
        pickerLabel: st.thinkingPicker,
      },
    },
  });

  const quality = buildStatus(panelEl, "okit-prompt-panel-quality", { idleIcon: null });
  const noticesHost = panelEl.createDiv({ cls: "okit-prompt-panel-notices" });

  // Kein Eingabefeld-Ersatz ohne Endpunkt: der Leerzustand steht daneben, das Feld bleibt.
  const noEndpointEl = panelEl.createDiv({ cls: "okit-prompt-panel-empty-endpoint is-hidden" });
  noEndpointEl.createDiv({ text: st.noEndpoint });
  const noEndpointDetail = noEndpointEl.createDiv({ cls: "okit-prompt-panel-empty-detail" });
  noEndpointEl.createEl("button", { text: st.openSettings, attr: { type: "button" } }).addEventListener("click", () => { deps.openSettings(); });

  // ---- Station 3: Auftrag -------------------------------------------------------------------
  const controlsHost = panelEl.createDiv({ cls: "okit-prompt-panel-controls" });
  const input = panelEl.createEl("textarea", { cls: "okit-prompt-panel-input", attr: { rows: "4", "aria-label": st.promptLabel } });
  input.value = host.live().draft;
  input.addEventListener("input", () => { host.setDraft(input.value); });
  input.addEventListener("keydown", (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      send();
    }
  });

  const images = deps.images?.(panelEl, { app: deps.app, lang: deps.lang, busy: () => host.busy(), onError: (message) => { host.setStatus("error", message); } });

  const actions = panelEl.createDiv({ cls: "okit-prompt-panel-actions" });
  const sendBtn = actions.createEl("button", { cls: "mod-cta okit-prompt-panel-send", attr: { type: "button" } });
  sendBtn.addEventListener("click", () => { send(); });
  // ---- Station 4: Lauf ----------------------------------------------------------------------
  const stopBtn = actions.createEl("button", { cls: "okit-prompt-panel-stop is-hidden", text: st.stop, attr: { type: "button" } });
  stopBtn.addEventListener("click", () => { host.abortCurrent(); });
  const stopAllBtn = actions.createEl("button", { cls: "okit-prompt-panel-stop-all is-hidden", text: st.stopAll, attr: { type: "button" } });
  stopAllBtn.addEventListener("click", () => { host.abortAll(); });
  const queueHost = panelEl.createDiv({ cls: "okit-prompt-panel-queue" });

  const area: StreamArea = buildStreamArea(panelEl, { strings: { reasoning: st.reasoning, copyReasoning: st.copyReasoning }, cls: "okit-prompt-panel-stream" });
  area.statusEl.setAttribute("aria-live", "polite");
  const status = buildStatus(area.statusEl, "okit-prompt-panel-status");
  const answerRow = panelEl.createDiv({ cls: "okit-prompt-panel-answer-actions is-hidden" });
  const copyAnswer = createCopyButton(answerRow, { label: st.copyAnswer, cls: "okit-prompt-panel-copy", text: () => answerText() });

  // ---- Station 5 und 6: Ergebnis, Runden ----------------------------------------------------
  const editorHost = panelEl.createDiv({ cls: "okit-prompt-panel-editor" });
  const previewWrap = panelEl.createDiv({ cls: "okit-prompt-panel-preview is-hidden" });
  const previewCaption = previewWrap.createDiv({ cls: "okit-prompt-panel-preview-caption" });
  const previewHost = previewWrap.createDiv({ cls: "okit-prompt-panel-preview-host" });
  const fieldsHost = previewWrap.createDiv({ cls: "okit-prompt-panel-fields-host" });
  const changesHost = panelEl.createDiv({ cls: "okit-prompt-panel-changes" });
  const roundsEl = panelEl.createDiv({ cls: "okit-prompt-panel-rounds" });

  // ---- Station 7: Übernehmen ----------------------------------------------------------------
  const end = panelEl.createDiv({ cls: "okit-prompt-panel-end" });
  // Kein `aria-live`: angesagt wird der Grund schon von der Statuszeile.
  const denialEl = end.createDiv({ cls: "okit-prompt-panel-refusal is-hidden" });
  const hintsEl = end.createDiv({ cls: "okit-prompt-panel-accept-hints" });
  const endActions = end.createDiv({ cls: "okit-prompt-panel-actions" });
  // Wege und Verwerfen stehen in EINEM Umbruch-Behälter: im schmalen Blatt teilen sie sich die Zeilen (300 px: zwei statt drei, Welle 36, k9u). Verwerfen bleibt der letzte Knopf und wird nie umgehängt;
  // die Wege werden davor eingefügt (`renderWays`).
  const waysEl = endActions.createDiv({ cls: "okit-prompt-panel-ways" });
  const discardBtn = waysEl.createEl("button", { cls: "okit-prompt-panel-discard", text: st.discard, attr: { type: "button" } });
  discardBtn.addEventListener("click", () => { void discard(); });
  // „Stände dieser Datei“ (F3): nur bei einem Ziel mit Pfad im Behälter, immer direkt vor „Verwerfen“; ohne Runde ist es der einzige Knopf der Fußzeile, denn nach dem Schreiben holt man zurück.
  /** Die Datei eines Ziels; `null` beim neuen und beim fremden. */
  const pathOf = (t: Target): string | null => (t.kind === "file" || t.kind === "block" || t.kind === "selection" ? t.path : null);
  const standsPath = (): string | SnapshotTarget | null => {
    const t = host.session().target;
    return deps.snapshots?.target ? deps.snapshots.target(t) : pathOf(t);
  };
  /** Die Datei, deren Stände der Dialog zuletzt geöffnet hat. */
  let opened: string | null = null;
  const standsBtn = buildSnapshotBrowserButton(waysEl, deps.app, {
    ...deps.snapshots,
    pluginId: deps.pluginId,
    strings: { lang: deps.lang, ...deps.snapshots?.strings },
    path: () => {
      const target = standsPath();
      opened = typeof target === "string" || target === null ? target : target.path;
      return target;
    },
    onRestored: (_run, restored) => {
      if (destroyed) return;
      renderNotices();
      renderPreview();
      renderControls();
      // Ein einzelner Stand nennt keine Pfade: es ist die Datei, für die der Dialog geöffnet wurde.
      void retargetAfterRestore(restored ?? (opened === null ? [] : [opened]));
    },
  });
  standsBtn.addClass("okit-prompt-panel-stands");
  waysEl.removeChild(standsBtn);
  /** Das Element, vor das ein Schreibweg gehört. */
  const afterWays = (): HTMLElement => (standsBtn.parentElement === waysEl ? standsBtn : discardBtn);
  newBtn.addEventListener("click", () => { void startNew(); });

  /** Die Fußzeile übernimmt Hintergrund, Ränder und unteren Abstand des Blatts (`measureEndFit`); ohne Fenster-API (Tests im Fake-DOM, nicht im Dokument) bleibt sie bei den Vorgaben der CSS.
   *  Gemessen wird bei jedem Zeichnen, bei geänderter Größe von Fenster oder rollendem Bereich (auch die Tastatur ändert dessen Innenabstand) und bei einem Themenwechsel (`css-change`). */
  function fitEnd(): void {
    if (destroyed || end.hidden || typeof getComputedStyle !== "function" || !panelEl.isConnected) return;
    const doc = panelEl.ownerDocument;
    const fit = measureEndFit(panelEl, end, {
      style: (el) => getComputedStyle(el),
      hit: (x, y) => doc.elementFromPoint(x, y),
      viewportHeight: doc.documentElement.clientHeight,
      phone: doc.body.hasClass("is-phone"),
      rootVar: (name) => getComputedStyle(doc.body).getPropertyValue(name),
    });
    end.toggleClass("is-static", !fit.stick);
    // Custom Properties: eslint-plugin-obsidianmd 0.5.0 lässt in `setCssProps` nur `--name` zu; die Regel `.okit-prompt-panel-end` liest sie. Leer entfernt die Eigenschaft (dann gilt die Vorgabe der Regel).
    end.setCssProps({
      "--okit-prompt-panel-end-bg": fit.background ?? "",
      "--okit-prompt-panel-end-left": `${String(fit.left)}px`,
      "--okit-prompt-panel-end-right": `${String(fit.right)}px`,
      "--okit-prompt-panel-end-bottom": `${String(fit.bottom)}px`,
      "--okit-prompt-panel-end-pad-bottom": `${String(fit.padBottom)}px`,
    });
  }
  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => { fitEnd(); });
    resizeObserver.observe(panelEl);
    resizeObserver.observe(root);
  }
  const workspace = (deps.app as Partial<App>).workspace;
  const cssRef = workspace?.on("css-change", () => { fitEnd(); }) ?? null;

  interface WayView { way: PromptPanelAnyWay<S>; btn: HTMLButtonElement; hint: HTMLButtonElement; hintId: string }
  let wayViews: WayView[] = [];

  // ---- Zustand ------------------------------------------------------------------------------
  const session = (): S => host.session();
  const roundCount = (): number => session().rounds.rounds.length;
  const activeRound = (): R | null => {
    const s = session();
    return s.rounds.active >= 0 ? (s.rounds.rounds[s.rounds.active] ?? null) : null;
  };
  const model = (): string => {
    const s = deps.llm.source();
    return s.sentModel || s.model;
  };
  const canSend = (): boolean => !host.busy() && session().target.kind !== "other";
  /** Der Rohtext der aktiven Runde (was der Kopier-Knopf unter der Antwort kopiert); ohne Runde leer. */
  const answerText = (): string => {
    const r = activeRound();
    return r === null ? "" : slots.roundText(r);
  };

  /** Der zuletzt über „Senden“ abgeschickte Auftrag. */
  let sent = "";
  /** Der Auftrag des letzten „Senden“, der ein Ergebnis hatte; nur ihn darf der Verlauf ersetzen. `sendPending`: der laufende Lauf kommt aus „Senden“, nicht aus einem Hinweis. */
  let answered = "";
  let sendPending = false;
  /** Steht im Feld noch genau der abgeschickte Auftrag (nichts dazugetippt)? */
  const holdsSent = (): boolean => sent !== "" && input.value.trim() === sent;

  /** Nach einem Ergebnis bleibt der Auftrag im Feld, markiert: Weitertippen ersetzt ihn, Ändern und Kopieren gehen sofort. Was während des Laufs getippt wurde, bleibt unberührt (B11).
   *  `draft === ""`: ein älterer Halter (code-kit vor dem Stehenlassen) hat den Entwurf geleert, der Rahmen setzt ihn zurück. `setSelectionRange` statt `select`: holt den Fokus nicht. */
  function keepSent(): void {
    const draft = host.live().draft;
    if (holdsSent() && (draft === "" || draft.trim() === sent)) {
      if (draft === "") host.setDraft(input.value);
      input.setSelectionRange(0, input.value.length);
    } else if (draft === "" && input.value !== "") input.value = "";
  }

  /** Führt jeder Weg in die Datei des Ziels? Ein eigener Weg, ein neuer Ort oder ein anderes Ziel hat dort nichts zu schreiben. */
  function onlyIntoTarget(): boolean {
    const s = session();
    const ways = slots.acceptWays(s);
    return ways.length > 0 && ways.every((w) => w.apply === undefined && w.where === undefined && pathOf(w.target?.(s) ?? s.target) === pathOf(s.target));
  }

  /** Liest, ob die Datei des Ziels in UTF-8 gespeichert ist. Bytes, die es nicht sind, stehen im Text als U+FFFD: nur dann lohnt der Blick auf die Platte. Nicht lesbar heißt kein Hinweis, das sagt der Weg danach. */
  async function checkTarget(): Promise<void> {
    const target = session().target;
    const path = pathOf(target);
    let found = false;
    try {
      const file = path === null ? null : deps.app.vault.getAbstractFileByPath(path);
      found = path !== null && file instanceof TFile && (await deps.app.vault.cachedRead(file)).includes("\uFFFD") && (await isNotUtf8(deps.app, path));
    } catch { /* kein Hinweis */ }
    if (destroyed || path === null || !sameTarget(session().target, target)) return;
    foreign = found ? st.targetNotText(path) : null;
    renderHint();
  }

  /** Senden bei bekannter Fremdkodierung: Die Datei kann inzwischen umgespeichert sein, also noch einmal nachsehen. Bleibt es dabei, geht keine Anfrage hinaus, deren Ergebnis nicht übernommen werden kann. */
  async function sendAfterCheck(): Promise<void> {
    const { target } = session();
    await checkTarget();
    // Ein Wechsel des Ziels währenddessen: der Klick galt dem alten.
    if (destroyed || !sameTarget(session().target, target)) return;
    if (foreign !== null) host.setStatus("error", foreign);
    else send();
  }

  function send(): void {
    if (!canSend()) return;
    if (foreign !== null && onlyIntoTarget()) {
      track(sendAfterCheck());
      return;
    }
    const instruction = input.value.trim();
    if (instruction === "" && slots.instructionOptional !== true && images?.hasImage() !== true) return;
    sent = instruction;
    answered = "";
    sendPending = true;
    const targets = slots.queueTargets?.(session()) ?? [];
    if (targets.length > 0) host.enqueue(targets, { instruction });
    else host.start(instruction);
  }

  /** Ein früherer Auftrag aus dem Verlauf: ersetzt ein leeres oder nur noch stehengebliebenes Feld, sonst kommt er darunter (Getipptes geht nie verloren). */
  function takeInstruction(text: string): void {
    if (text.trim() === "") return;
    const draft = host.live().draft;
    const own = draft.trim();
    const replace = own === "" || (answered !== "" && own === answered) || own === text.trim();
    const next = replace ? text : `${draft.trimEnd()}\n\n${text}`;
    host.setDraft(next);
    if (destroyed) return;
    input.value = next;
    input.focus();
  }

  // ---- Station 4: der Puffer des Laufs ------------------------------------------------------
  let shownAnswer = "";
  let shownReasoning = "";

  /** Bringt den Antwortbereich auf den Stand des Puffers im Halter: beim Aufbau ganz, danach nur um das, was dazukam. */
  function syncStream(): void {
    const l = host.live();
    if (l.answer === "" && l.reasoning === "") {
      if (shownAnswer !== "" || shownReasoning !== "") area.reset();
      shownAnswer = "";
      shownReasoning = "";
      return;
    }
    // Der Puffer hat neu begonnen (neuer Versuch, neuer Lauf): von vorn zeichnen.
    if (!l.reasoning.startsWith(shownReasoning)) {
      area.reset();
      shownAnswer = "";
      shownReasoning = "";
    }
    if (l.reasoning !== shownReasoning) {
      area.appendReasoning(l.reasoning.slice(shownReasoning.length));
      shownReasoning = l.reasoning;
    }
    if (l.answer !== shownAnswer) {
      if (l.answer === "") {
        // Die Runde und die Vorschau zeigen das Ergebnis; der rohe Text der Antwort schöbe die Vorschau nur nach unten. Bei Misserfolg bleibt er stehen (kein Ergebnis, der Nutzer sieht, was kam).
        area.resetContent();
        if (l.status.phase === "ok") area.setReasoningOpen(false);
      } else {
        area.setTail(l.answer);
      }
      shownAnswer = l.answer;
    }
    // Nach dem Lauf heißt der Block nicht mehr „Denkt nach …“ (wie im Chat-Fenster, `reasoningDone`), auch nach Abbruch und Fehler. „ok“ meldet der Halter noch im Lauf, die anderen Ausgänge erst mit dem Ende (Ereignis „run“).
    if (l.reasoning !== "" && (l.status.phase === "ok" || !host.running())) area.setReasoningSummary(st.reasoningDone);
    area.followTail();
  }

  /** Nach dem Lauf ohne Antworttext (das Ergebnis steht in Runde und Vorschau) braucht der Antwortbereich seine Mindesthöhe nicht: sonst klaffen rund 150 px über der Statuszeile (Welle 42, yijing-oracle). */
  function paintSettled(): void {
    area.rootEl.toggleClass("is-settled", !host.running() && host.live().answer === "");
  }

  function paintLive(): void {
    const l = host.live();
    paintStatus(status, l.status.phase, l.status.text);
    // Ohne Lauf und ohne Puffer hat der Antwortbereich nichts zu zeigen: er steht dann nur als Lesebereich (aria-live bleibt im Baum), ohne Mindesthöhe und ohne leeren Statuskreis.
    area.rootEl.toggleClass("is-idle", l.status.phase === "idle" && l.answer === "" && l.reasoning === "");
    noEndpointEl.toggleClass("is-hidden", l.noEndpoint === null);
    if (l.noEndpoint !== null) noEndpointDetail.setText(l.noEndpoint);
  }

  // ---- Übernehmen, Verwerfen, Neu -----------------------------------------------------------
  /** Die eigenen Wege, deren `apply` gerade läuft (nach id): ihr Knopf ist so lange gesperrt. */
  const applyingOwn = new Set<string>();

  /** Ein eigener Weg (`PromptPanelOwnWay`): kein Halter-Schreiben, kein Schnappschuss, die Sitzung bleibt. Eine Erfolgsmeldung, die in einen inzwischen laufenden Lauf fiele, verdrängt dessen
   *  Status nicht; ein Fehler erscheint immer. Nach `destroy()` erreicht die Meldung nur noch den Halter. */
  async function applyOwn(way: PromptPanelOwnWay<S>): Promise<void> {
    if (applyingOwn.has(way.id)) return;
    applyingOwn.add(way.id);
    denial = null;
    renderControls();
    let result: PromptPanelApplyResult | void;
    try {
      result = await way.apply(session());
    } catch (e) {
      result = { ok: false, message: deps.accept.strings.notApplied(errorMessage(e)) };
    }
    applyingOwn.delete(way.id);
    if (result !== undefined && (!result.ok || !host.busy())) host.setStatus(result.ok ? "ok" : "error", result.message);
    if (result !== undefined && !result.ok) deny(result.message);
    renderControls();
  }

  function deny(text: string): void {
    denial = { text, target: session().target, rounds: session().rounds };
  }

  /** Der Klick auf einen Weg (und `accept(id)`): eigener Weg oder Schreiben über den Rahmen. */
  function runWay(way: PromptPanelAnyWay<S>): Promise<void> {
    if (way.apply === undefined) return acceptVia(way);
    const done = applyOwn(way);
    track(done); // `settled()` wartet auch darauf
    return done;
  }

  async function acceptVia(way: PromptPanelWay<S>): Promise<void> {
    const done: { outcome?: AcceptOutcome; refused?: string } = {};
    denial = null;
    const write = async (s: S): Promise<HostAcceptOutcome> => {
      if (refused !== null && way.where !== "note" && sameTarget(way.target?.(s) ?? s.target, refused.target)) return { ok: false, message: deps.accept.strings.notApplied(refused.message) };
      try {
        await way.prepare?.(s);
      } catch (e) {
        return { ok: false, message: deps.accept.strings.notApplied(errorMessage(e)) };
      }
      // `beforeWrite` steht NACH dem Spread: ein mitgebrachter Haken wird überschrieben, der Schnappschuss entsteht immer.
      const spec: AcceptSpec = { ...way.spec, beforeWrite: snapshotBeforeWrite(deps.app, deps.pluginId, st.snapshotFailed), ...(review === undefined ? {} : { review: review.hook }) };
      const target = way.target?.(s) ?? s.target;
      const out = await acceptPanel(deps.accept, spec, target, way.kind(s), way.where);
      done.outcome = out;
      // Ein Weg mit eigenem, ANDEREM Ziel (neue Notiz aus einer Markierung) lässt die Sitzung auf ihrem Ziel: ohne `retarget` beginnt der Halter frisch auf dem alten. Schreibt der Weg aufs
      // Ziel der Sitzung (auch über `target`), bleibt das `retarget`: sonst behielte die Sitzung einen veralteten Fingerabdruck (Gegenlesung B2, Befund 8). Ein `where: "note"` legt immer neu an.
      const elsewhere = way.where === "note" || !sameTarget(target, s.target);
      return elsewhere && out.ok ? { ok: true, message: out.message } : out;
    };
    await host.accept(async (s) => {
      const out = await write(s);
      // Eine Entscheidung in der Prüfung vor dem Schreiben ist keine Absage (`afterReview`).
      if (!out.ok && (done.outcome === undefined || done.outcome.ok || done.outcome.review === undefined)) done.refused = out.message;
      return out;
    });
    if (done.refused !== undefined) deny(done.refused);
    if (done.outcome !== undefined) afterReview(done.outcome);
    renderControls();
  }

  /** Nach der Prüfung vor dem Schreiben: eine Entscheidung des Nutzers ist kein Fehlerzustand, und die Rückmeldung geht ins Auftragsfeld (die nächste Runde). Bei „Abbrechen“ nur, wenn kommentiert
   *  wurde: Getipptes geht nie verloren, bloß abgelehnte Karten merkt sich der Dialog selbst. */
  function afterReview(out: AcceptOutcome): void {
    const outcome = out.ok ? null : (out.review ?? null);
    if (outcome !== null) host.setStatus("idle", out.message);
    const feedback = out.feedback ?? [];
    if (review === undefined || feedback.length === 0 || (outcome === "cancel" && !feedback.some((f) => f.comment !== undefined))) return;
    const block = review.feedbackText(feedback);
    const draft = host.live().draft;
    const own = (placedFeedback !== "" && draft.endsWith(placedFeedback) ? draft.slice(0, -placedFeedback.length) : draft).trimEnd();
    const next = own === "" ? block : `${own}\n\n${block}`;
    placedFeedback = block;
    host.setDraft(next);
    if (destroyed) return;
    input.value = next;
    if (outcome === "revise") input.focus();
  }

  /** Ist der Knopf dieses Wegs jetzt drückbar? Die eine Quelle für den Knopf (`renderControls`), `ways()` und `accept(id)`. */
  function wayState(way: PromptPanelAnyWay<S>): { open: boolean; blocked: string | null } {
    const blocked = way.blockedReason?.(session()) ?? null;
    return { open: roundCount() > 0 && !host.busy() && blocked === null && !applyingOwn.has(way.id), blocked };
  }

  /** `accept(id)`: die Knöpfe auf den Stand jetzt bringen, dann denselben Weg wie der Klick, nur wenn sein Knopf nicht gesperrt ist. */
  async function acceptById(id: string): Promise<boolean> {
    if (destroyed) return false;
    renderWays();
    renderControls();
    const v = wayViews.find((w) => w.way.id === id);
    if (v === undefined || v.btn.disabled) return false;
    await runWay(v.way);
    return true;
  }

  /** Nachgezogen wird nur, wenn die Datei des Ziels zurückgeholt wurde: sonst nähme der Nachzug ungesehene Änderungen als neuen Stand oder spränge auf eine andere Datei. */
  async function retargetAfterRestore(restored: readonly string[]): Promise<void> {
    if (deps.retarget === undefined) return;
    const before = session().target;
    const own = pathOf(before);
    if (own === null || !restored.some((p) => normalizePath(p) === normalizePath(own))) return;
    let next: Target | null;
    try {
      next = await deps.retarget(session());
    } catch (e) {
      if (!destroyed) host.setStatus("error", errorMessage(e));
      return;
    }
    // `setSession` lehnt im Lauf und beim Schreiben selbst ab.
    if (destroyed || next === null || !sameTarget(session().target, before)) return;
    const other = pathOf(next);
    if (other === null || normalizePath(other) !== normalizePath(own)) {
      refused = { target: before, message: st.retargetOtherFile(own, other ?? "–") };
      host.setStatus("error", refused.message);
      return;
    }
    refused = null;
    host.setSession({ ...session(), target: next });
  }

  async function confirmDiscard(message: (n: number) => string): Promise<boolean> {
    const n = roundCount();
    return n === 0 || (await confirm(message(n), { confirm: st.confirmDiscard, cancel: st.confirmKeep }));
  }

  /** Verwerfen: Runden weg; ein angebotenes (zurückgehaltenes) Ziel gilt jetzt. */
  async function discard(): Promise<void> {
    if (host.busy()) return;
    if (!(await confirmDiscard(st.discardConfirm))) return;
    host.discard();
  }

  let newPending = false;
  /** „Neu“ fragt nur, wenn der Verlauf die Runden nicht übernimmt (aus, zu klein oder Ablegen gescheitert). */
  async function startNew(): Promise<void> {
    if (host.busy() || newPending) return;
    newPending = true;
    try { await freshSession(); } finally { newPending = false; }
  }
  async function freshSession(): Promise<void> {
    const before = session();
    const secured = roundCount() > 0 && history !== undefined && (await history.secure(before));
    // Während des Ablegens ging das Fenster zu, kam eine Runde dazu oder wechselte die Sitzung: dann nichts leeren.
    if (destroyed || host.busy() || session().rounds !== before.rounds) return;
    if (!secured && !(await confirmDiscard(st.discardConfirm))) return;
    // Der stehengebliebene Auftrag gehört zur alten Sitzung: Feld und Entwurf leeren (der Halter tut es nicht). Getipptes bleibt wie bisher, ebenso ein
    // Auftrag ohne Ergebnis: der Verlauf kennt ihn nicht.
    const stale = holdsSent() && answered === sent;
    if (!host.startNew()) return;
    images?.clear();
    if (stale) {
      input.value = "";
      host.setDraft("");
    }
  }

  // ---- Zeichnen -----------------------------------------------------------------------------
  function renderHeader(): void {
    if (destroyed) return;
    if (roundCount() === 0) refused = null;
    const t = session().target;
    const label = t.kind === "new" ? st.targetNew : t.label;
    targetEl.setText(host.kept() ? st.targetKept(label) : t.kind === "new" ? st.targetNew : st.targetEdit(label));
    if (checked === null || !sameTarget(checked, t)) {
      checked = t;
      foreign = null;
      track(checkTarget());
    }
    renderHint();
    const task = taskKind(session());
    const q = slots.quality(model(), task);
    // Ungemessen heißt: keine Zeile (auch nicht der Verweis auf ein kleines Referenzmodell). Der Text wird nicht gesetzt, damit er auch im `aria-label` nicht steht.
    paintStatus(quality, "idle", q.measured ? q.text : "");
    quality.statusEl.toggleClass("is-hidden", !q.measured);
    const own = slots.sendLabel?.(session(), task);
    sendBtn.setText(own !== undefined && own !== "" ? own : task === "create" ? st.create : st.refine);
    input.setAttribute("placeholder", slots.instructionOptional === true ? st.instructionOptional : task === "create" ? st.placeholderCreate : st.placeholderRefine);
    renderControls();
  }

  function renderHint(): void {
    const t = session().target;
    hintEl.setText(t.kind === "other" ? st.unsupported(t.label) : (foreign ?? ""));
  }

  const lock = (el: HTMLElement, selector: string): void => {
    for (const b of Array.from(el.querySelectorAll<HTMLButtonElement>(selector))) b.disabled = true;
  };

  /** Station 3: die Bedienteile des Plugins. Sie werden bei jedem Wechsel von Lauf und Schreiben neu gezeichnet und dann gesperrt (nie von Hand aufgesperrt, das wäre Sache des Slots). */
  function renderControlsSlot(force = true): void {
    if (!force && sameKey(drawnControls, keyNow(), { busy: true })) return;
    drawnControls = keyNow();
    controlsPending = false;
    controlsHost.empty();
    slots.renderControls?.(controlsHost, changesCtx());
    if (host.busy()) lock(controlsHost, "input, button, select, textarea");
  }

  /** `refreshControls()`: aufgeschoben, solange ein Textfeld des Slots den Fokus hat. */
  let controlsPending = false;
  /** Die fokussierbaren Elemente des Slots in Dokumentreihenfolge (Tiefensuche über `children`; das Fake-DOM der Tests kennt keine Selektorlisten). */
  const focusables = (hostEl: Element): HTMLElement[] => {
    const out: HTMLElement[] = [];
    const walk = (el: Element): void => {
      for (const c of Array.from(el.children)) {
        if (["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(c.tagName.toUpperCase()) || c.getAttribute("tabindex") !== null || c.getAttribute("contenteditable") === "true") out.push(c as HTMLElement);
        walk(c);
      }
    };
    walk(hostEl);
    return out;
  };
  /** Liegt `node` in `host` (über `parentElement`, das Fake-DOM der Tests kennt kein `contains` für Knoten). */
  const within = (hostEl: HTMLElement, node: Element | null): boolean => {
    for (let n: Element | null = node; n !== null; n = n.parentElement) if (n === hostEl) return true;
    return false;
  };
  const activeEl = (): Element | null => (root.ownerDocument as Document | undefined)?.activeElement ?? null;
  const isTextField = (el: Element): boolean => {
    const tag = el.tagName.toUpperCase();
    if (tag === "TEXTAREA") return true;
    if ((el as HTMLElement).isContentEditable || el.getAttribute("contenteditable") === "true") return true;
    if (tag !== "INPUT") return false;
    const type = (el.getAttribute("type") ?? "text").toLowerCase();
    return !["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"].includes(type);
  };
  function refreshControlsNow(): "drawn" | "busy" | "deferred" {
    if (destroyed) return "drawn";
    if (host.busy()) { controlsPending = false; return "busy"; }
    const active = activeEl();
    const focused = active !== null && within(controlsHost, active) ? active : null;
    if (focused !== null && isTextField(focused)) { controlsPending = true; return "deferred"; }
    controlsPending = false;
    const index = focused === null ? -1 : focusables(controlsHost).indexOf(focused as HTMLElement);
    renderControlsSlot();
    if (index >= 0) focusables(controlsHost)[index]?.focus();
    return "drawn";
  }
  // Ein aufgeschobenes Neuzeichnen geschieht, sobald der Fokus den Slot verlässt (`relatedTarget` außerhalb oder keins).
  controlsHost.addEventListener("focusout", (e: FocusEvent) => {
    if (!controlsPending) return;
    const next = (e.relatedTarget as Element | null) ?? null;
    if (next !== null && within(controlsHost, next)) return;
    refreshControlsNow();
  });

  function renderControls(): void {
    if (destroyed) return;
    const running = host.running();
    const busy = host.busy();
    const n = roundCount();
    images?.render();
    history?.render();
    // Station 7 erscheint erst mit der ersten Runde, wie die Vorschau (Welle 38, Teil B): ohne Runde gäbe es nur gesperrte Knöpfe ohne Grund, und am Telefon läge die klebende Zeile über den Bedienteilen.
    // `hidden`, nicht nur eine Klasse: die Knöpfe darin sind dann auch nicht fokussierbar. Seit der Folgeversion bleibt sie bei einem Ziel mit Pfad ohne Runde stehen, dann nur mit „Stände“, nicht klebend
    // (`is-only-stands`; die CSS blendet Wege, Hinweise und „Verwerfen“ aus).
    const stands = standsPath() !== null;
    if (stands && standsBtn.parentElement !== waysEl) waysEl.insertBefore(standsBtn, discardBtn);
    else if (!stands && standsBtn.parentElement === waysEl) waysEl.removeChild(standsBtn);
    standsBtn.disabled = busy;
    end.hidden = n === 0 && !stands;
    end.toggleClass("is-only-stands", n === 0 && stands);
    modelBar.update(); // die Sperre der Modellzeile folgt demselben Zustand
    sendBtn.disabled = !canSend();
    stopBtn.toggleClass("is-hidden", !running);
    stopAllBtn.toggleClass("is-hidden", !running || host.queue().length < 2);
    // Kopieren gehört zur fertigen Antwort: im Lauf steht im Bereich schon die nächste.
    answerRow.toggleClass("is-hidden", running || answerText() === "");
    for (const v of wayViews) {
      const { open, blocked } = wayState(v.way);
      v.btn.disabled = !open;
      const hintText = blocked === null ? "" : wayViews.length === 1 ? blocked : `${v.way.label}: ${blocked}`;
      v.hint.setText(hintText);
      // Ein leerer Hinweis ist weder sichtbar noch fokussierbar (Welle 38, Teil C): `hidden` trägt die Regel der CSS, `disabled` hält auch, wenn ein Theme die Anzeige des Knopfs überschreibt.
      v.hint.hidden = hintText === "";
      v.hint.disabled = hintText === "";
      // Der Text steht voll im DOM (aria-describedby liest ihn ganz); die Fußzeile zeigt eine Zeile, der Hinweis klappt auf (Umschalter); der title ist nur Zugabe, nie der einzige Weg.
      if (hintText === "") {
        v.hint.removeAttribute("title");
        // Ein Grund, der entfällt, nimmt seinen Aufklappzustand mit: der nächste Grund beginnt eingeklappt.
        v.hint.removeClass("is-open");
        v.hint.setAttribute("aria-expanded", "false");
      } else v.hint.setAttribute("title", hintText);
      if (blocked === null) v.btn.removeAttribute("aria-describedby");
      else v.btn.setAttribute("aria-describedby", v.hintId);
    }
    if (denial !== null && (running || denial.rounds !== session().rounds || !sameTarget(denial.target, session().target))) denial = null;
    denialEl.setText(denial?.text ?? "");
    denialEl.toggleClass("is-hidden", denial === null);
    discardBtn.disabled = n === 0 || busy;
    newBtn.disabled = busy;
    for (const b of Array.from(noticesHost.querySelectorAll<HTMLButtonElement>("button"))) b.disabled = busy;
    // Die Prüfliste sperrt der Kit-Baustein selbst (gesperrte Karten bleiben gesperrt): hier nur zusperren, nie aufsperren. Aufgesperrt wird durch Neuzeichnen am Ende des Laufs (`releaseAfterBusy`).
    if (busy) lock(changesHost, "button");
    lockEditor(busy);
    // Die Zahlenfelder ebenso: Enter in einem Feld darf während eines Laufs oder Übernehmens keine zweite Änderung auslösen.
    if (busy) lock(fieldsHost, "input");
    previewWrap.toggleClass("is-hidden", n === 0 && baseShown === null);
    fitEnd();
  }

  /** Die Schreibweg-Knöpfe: bei gleicher Form der Wegliste (gleiche Anzahl, gleiche Beschriftungen in gleicher Reihenfolge) bleiben die Elemente stehen, nur `wayViews[i].way` wird auf das neue Weg-Objekt gesetzt
   *  (Sperre, Hinweis und `aria-describedby` folgen in `renderControls`). Nur eine geänderte Form baut sie neu. Grund: ein Klick auf einen Knopf aktiviert beim `mousedown` das Blatt des Fensters, das Plugin ruft dann
   *  `refreshAccept()` (`active-leaf-change`), und ein ersetzter Knopf bekäme das `mouseup` ohne `mousedown`: kein `click`, Übernehmen täte nichts, ohne Meldung (gemessen von svg-studio am Rahmen 0.98.0).
   *  Der Klick-Handler liest den Weg zur Klickzeit aus `wayViews`, nie den beim Bau gefangenen. */
  function renderWays(): void {
    const ways = slots.acceptWays(session());
    if (ways.length === wayViews.length && ways.every((w, i) => w.label === wayViews[i]?.way.label)) {
      ways.forEach((w, i) => { const v = wayViews[i]; if (v !== undefined) v.way = w; });
      return;
    }
    for (const v of wayViews) waysEl.removeChild(v.btn);
    hintsEl.empty();
    wayViews = ways.map((way, i) => {
      const hintId = `okit-prompt-panel-${String(uid)}-hint-${String(i)}`;
      const btn = waysEl.createEl("button", { cls: i === 0 ? "mod-cta okit-prompt-panel-accept" : "okit-prompt-panel-accept", text: way.label, attr: { type: "button" } });
      waysEl.insertBefore(btn, afterWays());
      btn.addEventListener("click", () => {
        const v = wayViews[i];
        if (v !== undefined && v.btn === btn) void runWay(v.way);
      });
      // Der Hinweis ist ein Umschalter: eingeklappt eine Zeile mit Auslassung, aufgeklappt der volle Text. Ohne Hover (Handy) und ohne Screenreader ist das der Weg zum Rest; Tippen, Enter und Leertaste kommen vom Knopf.
      const hint = hintsEl.createEl("button", { cls: "okit-prompt-panel-accept-hint", attr: { id: hintId, type: "button", "aria-expanded": "false" } });
      hint.addEventListener("click", () => {
        const open = !hint.hasClass("is-open");
        hint.toggleClass("is-open", open);
        hint.setAttribute("aria-expanded", open ? "true" : "false");
      });
      return { way, btn, hint, hintId };
    });
  }

  /** Die Ziele der Warteschlange (Slot `renderQueue`): neu gezeichnet nur bei geändertem Stand oder geänderter Sperre, damit ein Knopf des Plugins darin beim `mousedown` nicht ersetzt wird (siehe `renderWays`). */
  function renderQueue(): void {
    if (destroyed || slots.renderQueue === undefined) return;
    const items = host.queue();
    const key = items.length === 0 ? "" : JSON.stringify([host.busy(), ...items.map((i) => [i.id, i.state, i.message])]);
    if (key === drawnQueue) return;
    drawnQueue = key;
    queueHost.empty();
    if (items.length > 0) slots.renderQueue(queueHost, items, changesCtx());
  }

  function renderRounds(): void {
    if (drawnRounds === session().rounds) return;
    drawnRounds = session().rounds;
    roundsEl.empty();
    const { rounds, active } = session().rounds;
    buildVersionList(roundsEl, {
      items: rounds.map((rd, i) => ({ label: slots.roundLabel(rd, i), meta: withModelName(slots.roundMeta(rd), roundModel(rd)) })),
      active,
      onSelect: (i) => {
        // Im Lauf und beim Schreiben wirkungslos (`setSession` gibt dort `false`): die Anfrage baut auf der Runde, die beim Senden aktiv war.
        host.setSession({ ...session(), rounds: selectRound(session().rounds, i) });
      },
      heading: st.rounds,
    });
  }

  /** Verfolgt eine Vorschau, damit `settled()` auf sie wartet; ein Wurf des Slots wird verschluckt (die Vorschau ist Beiwerk, das Fenster darf nicht hängen). */
  function track(work: void | Promise<void>): void {
    if (work === undefined) return;
    const p: Promise<void> = work.then(() => undefined, () => undefined).then(() => { previewWork.delete(p); });
    previewWork.add(p);
  }

  /** Ein Zeichnen der Vorschau: eigenes Wurzelelement, das das nächste Zeichnen mit dem alten Inhalt abhängt. */
  function drawPreview(round: R | null, text: string | null, ticket: number): void {
    const slotEl = previewHost.createDiv({ cls: "okit-prompt-panel-preview-slot" });
    track(slots.renderPreview(slotEl, round, text, { current: () => !destroyed && ticket === previewTicket }));
  }

  function renderPreview(): void {
    const round = activeRound();
    const ticket = ++previewTicket;
    if (round === null) {
      renderBasePreview(ticket);
      return;
    }
    baseShown = null;
    previewCaption.setText(withModelName(st.previewOf(session().rounds.active + 1), roundModel(round)));
    previewHost.empty();
    const text = slots.roundText(round);
    drawPreview(round, text, ticket);
    drawFields(text, false);
  }

  /** Ohne Runde zeigt die Vorschau den Stand des Ziels (lesen ist asynchron): ein Bestand, den `canPreviewBase` verneint, bleibt ohne Vorschau und zeigt die Hinweise. */
  function renderBasePreview(ticket: number): void {
    const target = session().target;
    if (slots.canPreviewBase === undefined || (target.kind !== "file" && target.kind !== "block")) {
      clearBase(ticket);
      return;
    }
    const reading = deps.readTargetText(target).then(
      (text) => {
        if (destroyed || ticket !== previewTicket) return;
        if (text === null || !slots.canPreviewBase?.(text)) {
          clearBase(ticket);
          return;
        }
        baseShown = text;
        previewCaption.setText(st.previewBase);
        previewHost.empty();
        drawPreview(null, text, ticket);
        drawFields(text, false);
        renderControls();
      },
      () => { if (!destroyed && ticket === previewTicket) clearBase(ticket); },
    );
    track(reading);
  }

  function clearBase(ticket: number): void {
    baseShown = null;
    previewCaption.setText(st.previewNone);
    previewHost.empty();
    drawFields(null, true);
    drawPreview(null, null, ticket);
    renderControls();
  }

  function changesCtx(): ChangesCtx<S> {
    return {
      busy: () => host.busy(),
      session: () => host.session(),
      setSession(next) { host.setSession(next); },
      setStatus: (phase, text) => { host.setStatus(phase, text); },
    };
  }

  function renderChanges(force = true): void {
    if (!force && sameKey(drawnChanges, keyNow(), { busy: true })) return;
    drawnChanges = keyNow();
    changesHost.empty();
    slots.renderChanges(changesHost, activeRound(), session(), changesCtx());
  }

  /** Der Editor-Slot: stehen bleibt er, solange `editorKey` gleich ist **und** die Sitzung die ist, die er selbst gesetzt hat (ohne `editorKey` wie die Prüfliste), damit ein Eingabefeld beim Tippen
   *  dasselbe Element bleibt. Jede fremde Änderung (anderes Fenster am Halter, Verwerfen, Übernehmen, Neu) zeichnet neu, aus der Sitzung. Gesperrt wird in `renderControls` (`lockEditor`). */
  let drawnEditorKey: string | null = null;
  let editorSet: S | null = null;
  let editorDraw = 0;
  const editorLocked = new Set<HTMLInputElement>();
  function renderEditor(): void {
    if (slots.renderEditor === undefined) return;
    const s = session();
    if (slots.editorKey !== undefined) {
      const key = slots.editorKey(s);
      if (key === drawnEditorKey && editorSet !== null && sameSession(editorSet, s)) return;
      drawnEditorKey = key;
    } else {
      if (sameKey(drawnEditor, keyNow(), {})) return;
      drawnEditor = keyNow();
    }
    editorLocked.clear();
    editorHost.empty();
    editorSet = s;
    const ticket = ++editorDraw;
    const ctx = changesCtx();
    // Was der Slot selbst setzt, zeigen seine Felder schon (`editorSet`). Das ctx eines früheren Zeichnens schreibt nichts mehr: seine Elemente sind abgehängt, und ein noch ausstehender
    // Rechenschritt holte sonst Verworfenes zurück oder überschriebe das Getippte eines anderen Fensters.
    slots.renderEditor(editorHost, activeRound(), s, {
      ...ctx,
      setSession(next) {
        if (ticket !== editorDraw) return;
        const prev = editorSet;
        editorSet = next;
        if (!host.setSession(next)) editorSet = prev;
      },
    });
  }

  /** Sperrt den Editor-Slot im Lauf und beim Schreiben, ohne ihn neu zu zeichnen, und gibt danach genau die frei, die hier gesperrt wurden (was der Slot selbst sperrt, bleibt zu). */
  function lockEditor(busy: boolean): void {
    // `inert` am eigenen Platz nimmt auch `contenteditable` (CodeMirror) und eigene Bedienelemente aus der Bedienung, ohne Attribute des Slots anzufassen; `disabled` darunter zeigt die Sperre an.
    if (busy) editorHost.setAttribute("inert", "");
    else editorHost.removeAttribute("inert");
    if (!busy) {
      for (const el of editorLocked) el.disabled = false;
      editorLocked.clear();
      return;
    }
    for (const el of focusables(editorHost) as HTMLInputElement[]) {
      if (["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(el.tagName.toUpperCase()) && !el.disabled) {
        el.disabled = true;
        editorLocked.add(el);
      }
    }
  }

  /** Die Felder allein, mit dem Text, den die Vorschau gerade zeigt (Runde, sonst der Stand des Ziels); ohne beides bleiben sie leer wie nach `clearBase`. Die Vorschau selbst bleibt unberührt. */
  function renderFieldsOnly(force = true): void {
    const round = activeRound();
    drawFields(round !== null ? slots.roundText(round) : baseShown, force);
  }

  /** Die Felder zeichnen; `null` leert sie wie nach `clearBase`. Wie die Hinweise nur bei geändertem Schlüssel (Sitzung, `busy`, Text), außer `force`: ein Zahlenfeld mit dem Fokus darf ein Blattwechsel nicht ersetzen. */
  function drawFields(text: string | null, force: boolean): void {
    if (!force && text !== null && sameKey(drawnFields, keyNow(text), { busy: true, text: true })) return;
    fieldsHost.empty();
    drawnFields = null;
    if (text === null) return;
    drawnFields = keyNow(text);
    slots.renderFields?.(fieldsHost, text, session(), changesCtx());
  }

  /** Beim Übergang von `busy()` wahr nach falsch zeichnen Prüfliste und Felder neu, damit ihre Slots den Zustand selbst bestimmen: gesperrt wird sonst nur zu (`renderControls`), und das Ereignis
   *  `session` kommt noch im Lauf (der Halter beendet ihn erst danach), zeichnet beide also gesperrt. Gilt für Erfolg, Abbruch, Fehler und ein fehlgeschlagenes Übernehmen. */
  function releaseAfterBusy(): void {
    const busy = host.busy();
    const released = wasBusy && !busy;
    wasBusy = busy;
    if (!released) return;
    renderChanges();
    renderFieldsOnly();
  }

  let noticeTicket = 0;
  /** Was ein Slot gezeigt hat, als er zuletzt gezeichnet wurde: Sitzung, `kept`, gehaltenes Angebot, `busy` (Sperre beim Zeichnen) und der Text, den er bekam (Felder). */
  interface DrawnKey { session: S; kept: boolean; offered: Target | null; busy: boolean; text: string | null }
  const keyNow = (text: string | null = null): DrawnKey => ({ session: host.session(), kept: host.kept(), offered: host.offered(), busy: host.busy(), text });
  const sameOffered = (a: Target | null, b: Target | null): boolean => (a === null || b === null ? a === b : sameTarget(a, b));
  /** Gleicher Schlüssel: Ziel nach `sameTarget` (Art, Pfad, Zeilen, Blockinhalt), `kept`, `offered` nach `sameTarget`, alle übrigen Felder der Sitzung (Runden, Auswahl, Felder des Plugins) per Referenz;
   *  `busy` und `text` nur, wenn der Slot sie beim Zeichnen liest (`opts`). */
  function sameKey(d: DrawnKey | null, n: DrawnKey, opts: { busy?: boolean; text?: boolean }): boolean {
    if (d === null) return false;
    if (d.kept !== n.kept || !sameOffered(d.offered, n.offered)) return false;
    if (opts.busy === true && d.busy !== n.busy) return false;
    if (opts.text === true && d.text !== n.text) return false;
    return sameSession(d.session, n.session);
  }
  /** Gleich bis auf die Identität des Ziels (ein Blattwechsel ohne Runde liefert ein neues Objekt gleichen Inhalts): Ziel nach `sameTarget`, alle übrigen Felder per Referenz. */
  function sameSession(x: S, y: S): boolean {
    if (!sameTarget(x.target, y.target)) return false;
    const a = x as unknown as Record<string, unknown>;
    const b = y as unknown as Record<string, unknown>;
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (k !== "target" && !Object.is(a[k], b[k])) return false;
    }
    return true;
  }
  let drawnNotices: DrawnKey | null = null;
  let drawnEditor: DrawnKey | null = null;
  let drawnControls: DrawnKey | null = null;
  let drawnChanges: DrawnKey | null = null;
  let drawnFields: DrawnKey | null = null;
  let drawnRounds: unknown = null;
  let drawnQueue = "";
  function renderNotices(): void {
    if (destroyed) return;
    // Ein Blattwechsel meldet `target` und, ohne Runde, `session` mit einem neuen Sitzungsobjekt gleichen Inhalts. Zeichnet der Rahmen die Hinweise dann neu, wird ein Knopf des Plugins beim `mousedown` ersetzt und der Klick kommt nie an.
    if (slots.notices !== undefined && sameKey(drawnNotices, keyNow(), {})) return;
    noticesHost.empty();
    if (slots.notices === undefined) return;
    drawnNotices = keyNow();
    const ticket = ++noticeTicket;
    slots.notices(noticesHost, {
      current: () => !destroyed && ticket === noticeTicket,
      busy: () => host.busy(),
      session: () => host.session(),
      setSession(next) { host.setSession(next); },
      run(instruction, exec) { sendPending = false; host.start(instruction, exec); },
      setStatus: (phase, text) => { host.setStatus(phase, text); },
    });
  }

  function renderAll(): void {
    if (destroyed) return;
    renderWays();
    renderControlsSlot(false);
    renderHeader();
    renderNotices();
    renderQueue();
    renderRounds();
    renderChanges(false);
    renderEditor();
    renderPreview();
    renderControls();
  }

  // ---- Zuhörer am Halter --------------------------------------------------------------------
  function onEvent(event: HostEvent): void {
    if (destroyed) return;
    switch (event) {
      case "live":
        syncStream();
        paintLive();
        paintSettled();
        return;
      case "session": {
        // Das Feld folgt dem Halter nur hier und nur in einem Fall: ein eigener Lauf hat ein Ergebnis gebracht, das eine Runde ist (`keepSent`). Dieses Ereignis kommt noch im Lauf
        // (der Halter beendet den Lauf erst danach) mit Status `ok`, jedes andere Session-Ereignis (Ziel, Rundenwahl, Verwerfen) fasst das Feld nie an.
        const done = host.running() && host.live().status.phase === "ok";
        renderAll();
        if (done) {
          keepSent();
          if (sendPending) answered = sent;
        }
        return;
      }
      case "target":
        renderHeader();
        renderNotices();
        // Ohne Runde zeigt die Vorschau den Stand des Ziels: ein anderes Ziel zeichnet sie neu.
        if (roundCount() === 0) renderPreview();
        return;
      case "run":
        syncStream();
        paintSettled();
        renderControlsSlot();
        releaseAfterBusy();
        renderQueue();
        renderControls();
        if (wasRunning && !host.running()) input.focus();
        wasRunning = host.running();
        return;
      case "apply":
        renderControlsSlot();
        releaseAfterBusy();
        renderQueue();
        renderControls();
        return;
      case "queue":
        renderQueue();
        renderControls();
        return;
    }
  }

  const unsubscribe = host.subscribe(onEvent);
  renderAll();
  syncStream();
  paintLive();
  paintSettled();

  return {
    openHistory: () => !destroyed && history?.open() === true,
    async requestClose() {
      // Wird das Plugin entladen, geht der Halter mit: „Behalten“ könnte nichts behalten, also keine Rückfrage (`createPromptPanelHost`, `unloading`).
      if (host.unloading?.() === true) return;
      // Läuft ein Lauf, bleiben Lauf und Sitzung beim Halter, ohne Rückfrage.
      if (host.running()) return;
      // Schreibt Übernehmen noch, ist die Sitzung gleich eine andere (Runden leer, Ziel die neue Datei): erst abwarten, sonst merkte „Behalten“ die alten Runden.
      if (host.applying()) await host.settled();
      if (!(await confirmDiscard(st.closeConfirm))) return;
      if (roundCount() > 0) host.discard();
    },
    refreshModelBar() {
      modelBar.update();
      renderHeader();
    },
    refreshAccept() {
      renderWays();
      renderControls();
    },
    refreshControls() {
      return refreshControlsNow();
    },
    ways() {
      if (destroyed) return [];
      return slots.acceptWays(session()).map((w) => ({ id: w.id, label: w.label, ...wayState(w) }));
    },
    accept(id) {
      return acceptById(id);
    },
    toggleThinking() {
      return modelBar.toggleThinking();
    },
    reloadModels() {
      void modelBar.refresh();
    },
    async settled() {
      let n: number;
      do {
        n = previewWork.size;
        await host.settled();
        await Promise.all(Array.from(previewWork));
      } while (previewWork.size !== n || previewWork.size > 0);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      resizeObserver?.disconnect();
      if (cssRef !== null) workspace?.offref(cssRef);
      modelBar.destroy();
      copyAnswer.dispose();
      images?.destroy();
      offChatHost();
      slots.dispose?.();
      panelEl.remove();
      root.removeClass("okit-prompt-panel-host");
    },
  };
}

export const PROMPT_PANEL_CSS = `
/* Auftrags-Fenster (buildPromptPanel): nur Theme-Variablen und Obsidians Größenvariablen. Die Kit-Bausteine darin (Modellzeile, Antwortbereich, Rundenliste, Status) bringen ihr Aussehen aus ihren eigenen Konstanten mit. */
/* Obsidian blendet is-hidden nicht global aus: jeder Baustein setzt die Regel selbst. */
.okit-prompt-panel .is-hidden {
  display: none;
}

/* Zahlenfeld am Handy (iPhone, gemessen 2026-11-05): Die Dezimaltastatur hat keine Fertig-Taste und Obsidian verkleinert das Blatt der Seitenleiste nicht, Übernehmen lag unter der Tastatur. Der Abstand
   unten in Höhe der Tastatur macht den Rest erreichbar (keyboard-height ist 0px, solange keine Tastatur offen ist). Vier Klassen schlagen Obsidians workspace-leaf-content view-content. */
.is-mobile .workspace-leaf-content .view-content.okit-prompt-panel-host {
  padding-bottom: max(var(--size-4-8), var(--safe-area-inset-bottom, 0px), var(--keyboard-height, 0px));
}

.okit-prompt-panel {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-2);
}

.okit-prompt-panel-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--size-4-2);
}

.okit-prompt-panel-target {
  font-weight: var(--font-semibold);
  overflow-wrap: anywhere;
}

.okit-prompt-panel-hint {
  color: var(--text-muted);
  font-size: var(--font-ui-small);
}

.okit-prompt-panel-hint:empty {
  display: none;
}

.okit-prompt-panel-notices {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-2);
}

.okit-prompt-panel-notices:empty {
  display: none;
}

.okit-prompt-panel-controls:empty {
  display: none;
}

.okit-prompt-panel-queue:empty {
  display: none;
}

/* Der Editor-Slot (Eingabefelder, die beim Tippen stehen bleiben). */
.okit-prompt-panel-editor {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-2);
}

.okit-prompt-panel-editor:empty {
  display: none;
}

/* Der Kopier-Knopf unter der Antwort (Station 4); sein Aussehen und die Tippfläche am Handy bringt COPY_BUTTON_CSS mit. */
.okit-prompt-panel-answer-actions {
  display: flex;
  justify-content: flex-end;
}

/* Der Grund einer Absage: ganz lesbar, ohne Aufklappen, denn er beantwortet den Klick eben. */
.okit-prompt-panel-refusal {
  color: var(--text-error);
  font-size: var(--font-ui-small);
  overflow-wrap: anywhere;
}

.okit-prompt-panel-accept-hints {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-1);
}

.okit-prompt-panel-accept-hint {
  color: var(--text-muted);
  font-size: var(--font-ui-small);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Der Hinweis ist ein Knopf, sieht aber aus wie eine Zeile Text: Obsidians Knopfregeln (button not clickable-icon, Hover) setzen Höhe, Rand, Grund und Schatten, deshalb drei Selektorteile. Der Fokusring bleibt (Tastatur). */
.okit-prompt-panel-end button.okit-prompt-panel-accept-hint {
  display: block;
  width: 100%;
  height: auto;
  padding: 0;
  border: 0;
  box-shadow: none;
  background: transparent;
  text-align: start;
  cursor: pointer;
}

.okit-prompt-panel-end button.okit-prompt-panel-accept-hint:hover {
  background: transparent;
  color: var(--text-normal);
}

.okit-prompt-panel-end button.okit-prompt-panel-accept-hint:focus-visible {
  box-shadow: 0 0 0 2px var(--background-modifier-border-focus);
}

.okit-prompt-panel-end button.okit-prompt-panel-accept-hint.is-open {
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
}

/* Ein leerer Hinweis ist weder sichtbar noch fokussierbar: dieselbe Kette wie die Regel oben (drei Selektorteile), sonst gewinnt deren display block (Welle 38, Teil C). Der Rahmen setzt zusätzlich hidden und disabled. */
.okit-prompt-panel-end button.okit-prompt-panel-accept-hint:empty,
.okit-prompt-panel-end button.okit-prompt-panel-accept-hint[hidden] {
  display: none;
}

.okit-prompt-panel-input {
  width: 100%;
  resize: vertical;
}

.okit-prompt-panel-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--size-4-2);
}

.okit-prompt-panel-ways {
  display: flex;
  flex-wrap: wrap;
  gap: var(--size-4-2);
}

.okit-prompt-panel-empty-endpoint {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-2);
  padding: var(--size-4-2) var(--size-4-3);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-m);
  background: var(--background-secondary);
  color: var(--text-muted);
  font-size: var(--font-ui-small);
}

.okit-prompt-panel-empty-detail {
  color: var(--text-faint);
}

/* Der Antwortbereich schrumpft nicht unter sechs Zeilen: in einer Spalte mit viel Inhalt (Vorschau, Änderungen, zwei Runden) fiele er sonst auf den Streifen der Statuszeile zusammen, und deren Inhalt
   ragte über die Box (gemessen in 3d-codeblocks, Welle 23). Die Obergrenze hält ihn klein, der Rumpf des Antwortbereichs rollt selbst. */
.okit-prompt-panel-stream {
  min-height: 6em;
  max-height: 16em;
}

/* Nach dem Lauf steht das Ergebnis in Runde und Vorschau, der Rumpf ist leer: ohne Mindesthöhe nimmt der Bereich nur Denkblock und Statuszeile ein. Nicht schrumpfen, damit beide in einer vollen Spalte in der Box bleiben. */
.okit-prompt-panel-stream.is-settled {
  min-height: 0;
  flex-shrink: 0;
}

/* Im Leerlauf (kein Lauf, kein Puffer) steht der Antwortbereich nur noch als Lesebereich im Baum: ein Pixel, unsichtbar, ohne Platz im Fluss (clip-path ist eine Store-Warnung, deshalb Deckkraft 0). Display none liesse die Ansage beim ersten Lauf unzuverlässig aus (aria-live). */
.okit-prompt-panel-stream.is-idle {
  position: absolute;
  width: 1px;
  height: 1px;
  min-height: 0;
  max-height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  opacity: 0;
  white-space: nowrap;
}

.okit-prompt-panel-preview-caption {
  color: var(--text-muted);
  font-size: var(--font-ui-small);
  margin-bottom: var(--size-4-1);
}

/* Die Knopfzeile klebt unten: Übernehmen und Verwerfen bleiben bei langem Inhalt erreichbar, die Sperrgründe stehen mit darin, je eine Zeile (der volle Text steht im DOM und am Knopf über aria-describedby).
   Sie trägt den Hintergrund des Blatts, auf dem das Fenster liegt (Schublade am Telefon, Seitenleiste, Tab), reicht über die ganze Breite des rollenden Bereichs und bis an seinen unteren Rand: der Rahmen misst
   das am nächsten deckenden und am rollenden Vorfahren und setzt die Custom Properties (measureEndFit, Welle 38, Teil A); ohne Messung gelten die Vorgaben. */
.okit-prompt-panel-end {
  position: sticky;
  bottom: calc(-1 * var(--okit-prompt-panel-end-bottom, 0px));
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: var(--size-4-1);
  margin-left: calc(-1 * var(--okit-prompt-panel-end-left, 0px));
  margin-right: calc(-1 * var(--okit-prompt-panel-end-right, 0px));
  padding: var(--size-4-2) var(--okit-prompt-panel-end-right, 0px) calc(var(--size-4-2) + var(--okit-prompt-panel-end-pad-bottom, 0px)) var(--okit-prompt-panel-end-left, 0px);
  background: var(--okit-prompt-panel-end-bg, var(--background-primary));
  border-top: 1px solid var(--background-modifier-border);
}

/* Ohne Runde gibt es keine Fußzeile (der Rahmen setzt hidden): die Regel oben setzt display flex und schlüge sonst das hidden des Browsers. */
.okit-prompt-panel-end[hidden] {
  display: none;
}

/* Am Telefon nähme die klebende Zeile mehr als ein Fünftel des Blatts: sie steht am Ende des Inhalts (der Rahmen setzt is-static). */
.okit-prompt-panel-end.is-static {
  position: static;
}

/* Ohne Runde steht in der Fußzeile nur „Stände“: sie klebt nicht (sie läge sonst über den Bedienteilen), und die gesperrten Wege samt Hinweisen sind weg. */
.okit-prompt-panel-end.is-only-stands {
  position: static;
}

.okit-prompt-panel-end.is-only-stands .okit-prompt-panel-ways > :not(.okit-prompt-panel-stands),
.okit-prompt-panel-end.is-only-stands .okit-prompt-panel-accept-hints {
  display: none;
}
`;
