// vendored from obsidian-kit@0.160.0, src/obsidian/dom-guard.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { MarkdownRenderer, type App, type Component } from "obsidian";
import { realClock, type ClockPort } from "./clock";
import { neutralizeRemoteResourcesInTree, type RemovedResource, type RemoteResourcesOptions } from "../kit/remote-resources";
import { neutralizeUnsafeLinksInTree } from "../kit/link-guard";
import { MAX_NAMED_REMOVALS, kidsOf, leaveTree, loadsOrFires, tagOf } from "../kit/leave-tree";

/**
 * Zweite Schicht gegen Fernquellen in gerenderten Antworten: ein `MutationObserver` am Container, der
 * `neutralizeRemoteResourcesInTree` (code-kit `web/remote-resources`) **synchron im Callback** laufen lässt.
 *
 * ## Ein Netz, keine Grenze
 *
 * **Die Grenze für Modell-Ausgabe in einer lebenden Ansicht ist die Regex-Schicht davor** (`neutralizeModelMarkdown`,
 * der Default von `createStableWriter`): sie läuft vor dem Parser. Der Observer fängt auf, was sie nicht kennt oder
 * wo sie fehlt (`raw: true`); er ist dicht für Bild-Quellen und Dokument-Tags und undicht bei allem, was erst bei der
 * Stil-Berechnung oder der Erzeugung des Elements lädt. Wer `raw` mit `neutralizeRemoteResources` rendert, hat in
 * einer lebenden Ansicht **keine Grenze** gegen Fernquellen. Eine Grenze ist nur der inerte Weg (Durchgang auf einem
 * Baum ohne Browsing-Kontext vor dem Anhängen, slide-deck 0.15.0).
 *
 * Gemessen im echten Renderer (Obsidian 1.14.4, Zweitinstanz, sichtbares Fenster, 402 Angriffsfälle aus code-kit
 * `tests/fixtures/remote-sources.json`, Welle 16, Cockpit-Task „Fernquellen-Entschärfung DOM-basiert statt Regex“,
 * Abschnitt „Messung 2026-10-10“): mit `raw: true` ohne Wächter laden 139 Fälle, mit Wächter (code-kit 0.19.1) 65, mit
 * der Regex-Schicht allein (Standard des Writers) 0 und mit Regex-Schicht plus Wächter 0; 30 `keep`-Fälle bleiben
 * unverändert. Die 65 Reste nach Elementart: `style`-Attribut in HTML 42 von 42, SVG-Präsentationsattribute (`fill`,
 * `mask`, `clip-path`, `marker-*`, `stroke`) 13 von 24, `background`-Attribut an `table`/`td`/`th` 4 von 4, `style`
 * in SVG/MathML 3 von 3, SVG `feImage` 2 von 2, `video poster` 1 von 2. Kein `img`, `source`/`picture`, `srcset`,
 * `iframe`, `link`, `object` oder `embed` mehr im DOM, das übrig bleibt, und zwar **hinter Obsidians Sanitizer** (siehe den
 * nächsten Abschnitt: im Observer-Pfad ohne Sanitizer misst Chromium 148 und 153 anders).
 *
 * ## Was der Wächter nicht hält (Opus-Review, Welle 33, 2026-11-12)
 *
 * Ein Review hat den Linkschutz (code-kit `link-guard` und `remote-resources` mit diesem Wächter darüber) in einem echten Chromium 148
 * und 153 gemessen, mit einem Renderer, der beliebiges DOM stehen lässt, **ohne** Obsidians Sanitizer (124 Proben, jede nur gezählt, wenn
 * der Arm ohne Wächter eine Wirkung zeigt; Bericht und Wiederholung: code-kit `docs/internal/link-guard-review.md`). Gefunden und seit code-kit
 * 0.68.0 geschlossen: `on*` an jedem Element (U1), `form` und `formaction` (U2), `ping` (U5). Offen bleiben diese Grenzen; die erste Aussage
 * des vorigen Abschnitts („kein `img` … mehr“) beschreibt das DOM, das übrig bleibt, **nicht die Anfragen, die unterwegs gestellt wurden**:
 * - **U3 `<meta http-equiv="refresh">`:** die Weiterleitung des Hauptfensters ist beim Einfügen geplant; das Element zu entfernen, oder vorher
 *   `content` und `http-equiv`, ruft sie nicht zurück (auch nicht nach einer Sekunde).
 * - **U4 Anfragen beim Einfügen:** `link rel=stylesheet|preload|modulepreload`, `style @import`, `object data`, `embed src`, SVG `feImage` stellt
 *   der Browser im selben Task und im Observer-Callback; `img src|srcset`, `source srcset`, `video poster`, `input type=image` und SVG `image`
 *   hält der Durchgang im selben Task, **im Observer-Pfad (unser Weg) sind sie schon unterwegs**. Dazu `<iframe onload>` und `<object onerror>`.
 * - **U4, Rahmen (gemessen in Welle 35, Kit-Master, Obsidian 1.15.1, drei Läufe von `pilot/link-schutz.ts --nur-w34`):** In 1 von 3 Läufen fordert ein live eingefügter `iframe` mit `app:`-Ziel seine Navigation an, bevor der Beobachter läuft; der Wächter nimmt die
 *   Quelle, die Anfrage bricht ab (`net::ERR_ABORTED`), das Dokument lädt nicht. In allen drei Läufen war bei allen sechs Fällen des Wächter-Arms `geladen: false`, ohne Beacon und ohne Antwort, mit 0 Ausnahmen im Obsidian-Log; ob die Anfrage vor dem
 *   Beobachter startet, hängt vom Takt ab. Der Treiber urteilt deshalb an Laden, Beacon und Antwort (rot nur dort) und weist die angeforderte, abgebrochene Navigation bei jedem Lauf als eigene Zeile „Grenze U4“ aus, ohne sie grün zu nennen.
 * - **U6 Shadow DOM:** ein Shadow Root, den ein Renderer anhängt, wird nicht betreten; Link und Bild darin wirken in jedem Arm.
 * - **U7 nach der Frist:** `renderMarkdownGuarded` trennt den Observer nach der Frist; was ein Nachbearbeiter oder ein Timer später setzt (ein
 *   `href` auf `javascript:` 500 ms nach dem Start), sieht niemand. Der Observer des `createStableWriter` lebt dagegen so lange wie der Schreiber.
 *
 * **Der inerte Weg** (Durchgang auf einem `<template>` oder einem Dokument ohne Browsing-Kontext, dann übernehmen) hält alle diese Fälle
 * außer U6 und U7. Er ist die einzige Grenze; dieser Wächter ist das Netz dahinter. Ein Renderer, der in das lebende Dokument schreibt und
 * nicht inert parsen kann, braucht davor einen Sanitizer oder nimmt die Reste in Kauf. Im Chat-Fenster mit dem Standard-Schreiber erreicht keiner dieser Fälle den Wächter: `neutralizeModelMarkdown` steht davor.
 *
 * **Gemessen in Obsidian 1.15.1** (Zweitinstanz, `pilot/link-schutz.ts` P14 bis P17, zwei Läufe mit gleicher Tabelle; `MarkdownRenderer.render` in ein Element am Dokument, Klick auf Fragment-Ziele, Gegenprobe jeweils dieselbe
 * Zeichenkette per `innerHTML`, bei der der Marker wirkt): Obsidians Sanitizer **entfernt** jedes `on*`-Attribut (U1: `onclick` an `p` und `a`, `ontoggle`, `onfocus`, `onerror`; `onload` am `svg` ohne Gegenprobe, im DOM aber auch
 * weg), `ping`, `formaction`, `<meta http-equiv>` (U3: die Weiterleitung wird nur im Arm `roh` geplant), `object`, `embed` und `link` (bei `link` wirkte die Gegenprobe nicht, die Anfrage ist nicht belegt, das Element ist im DOM weg).
 * **Er lässt stehen:** ein `<form>` mit Knopf (der Klick löst das `submit`-Ereignis aus; die Navigation selbst wurde nicht ausgeführt, das Ziel war ein Fragment und das Ereignis wurde abgefangen) und ein `<iframe src>` (die Anfrage
 * geht hinaus, `onload` ist weg). Der Wächter nimmt in diesen beiden Fällen Formular samt Knopf und das `iframe`, im Arm Wächter ging keine Anfrage hinaus. **Für die Schwere heißt das:** U1, U3 und die Elemente von U4 (`link`,
 * `object`, `embed`) erreichen einen Renderer nicht, der durch Obsidians `MarkdownRenderer` läuft; sie bleiben für jeden Weg, der HTML selbst ins Dokument schreibt (`innerHTML`, `setHTMLUnsafe`, ein Nachbearbeiter). U2 (Formular) und
 * das `iframe` sind im Obsidian-Renderer erreichbar und hängen am Wächter. Nicht gemessen: andere Obsidian-Versionen, ein Formular mit einem Ziel außerhalb des Fensters, U6 und U7.
 *
 * ## Derselbe Zug (Welle 46)
 *
 * `renderMarkdownGuarded` ruft `flush()` unmittelbar nach `MarkdownRenderer.render`, ohne `await` dazwischen; `createStableWriter` tut dasselbe nach seinem `render`. Grund: Obsidian 1.15.1 baut die Elemente im lebenden
 * Dokument (`document.importNode`) und hängt sie synchron an (`app.js`, `render`: `d=jt(c);r.appendChild(d)`, kein `await` davor). Chromium stellt den Abruf von SVG `image` dabei als Mikroaufgabe ein, VOR die des
 * Observers: er kam immer zu spät. Das Formular mit `iframe` aus dem Befund (Opus-Review W45) war unerheblich, auch `<svg><image>` allein lud.
 * Gemessen (Obsidian 1.15.1, Zweitinstanz, Zählserver, je 5 Läufe, `pilot/svgbild-formular.ts`), Zugriffe mit Wächter vorher → nachher: `svg image` allein, im `div`, im `form`, mit `iframe` daneben 5 von 5 → 0 von 5
 * (im Fließtext 3 → 0); `input type=image` 5 → 0. `img`, `srcset`, `picture`, `style`, SVG-Paint waren und bleiben 0.
 * **Hält nicht (Grenze):** `video poster` und `feImage` laden 5 von 5, vorher wie nachher: der Abruf startet synchron in Obsidians `importNode` bzw. `appendChild`, vor jeder Zeile des Kits; ein `iframe src` 1 von 5.
 * Dagegen hilft nur die Regex-Schicht vor dem Parser. Nicht gemessen: der Weg über `createStableWriter` mit `raw`, `attachDomGuard` von Hand, iOS.
 * Wer `MarkdownRenderer.render` selbst ruft und den Wächter per `attachDomGuard` anhängt, ruft `flush()` ebenso direkt danach.
 *
 * **Wer mit Fremdtext ruft (Welle 47, am Code gelesen):** koda-agent `view.ts`, image-to-markdown `view.ts`, lingotuner `view.ts`, yijing-oracle `view.ts` (Modelltext) und anysource-sideloader `release-notes-modal.ts`
 * (Release-Notes aus dem Katalog), alle unter `src/apps/`; jeder reicht den Text durch `neutralizeModelMarkdown`. Keiner braucht rohes HTML, deshalb keine Vorverarbeitung im Kit. Ein neuer Aufrufer tut dasselbe.
 *
 * **Grenze Einbettung:** `![[notiz]]`, deren Notiz `<svg><image href=http…>` trägt, lädt auch unter dem Wächter (1 von 1, Review Welle 46, Obsidian 1.15.1): die Einbettung rendert asynchron, nach dem `flush`.
 * Aus Modelltext kommt sie nicht an, `neutralizeModelMarkdown` macht aus `![[…]]` Text; wer Vault-Text mit Einbettungen rendert, hat diese Grenze.
 *
 * ## Warum ein Observer und kein Durchgang nach `render()`
 *
 * Ein Durchgang direkt nach `await MarkdownRenderer.render` kam bei 50 von 96 ladenden Fällen zu spät (ungehängt 45):
 * Bilder, `srcset`, `<picture>`, `video poster`, SVG `image`/`feImage` und Mermaid sind beim Auflösen des Versprechens
 * unterwegs. Ein inertes Dokument kam nicht in Frage: Mermaid rendert dort nicht, `video poster` lädt trotzdem, und
 * das Versprechen von `render()` hängt bei Bildern.
 *
 * ## Wirkung hängt an der Engine
 *
 * Für `<img>` entscheidet das Entfernen von `src` vor dem Ersetzen (code-kit 0.19.1 macht es im Durchgang). In
 * Obsidian 1.14.4 (Chromium 142) bringt das im Observer-Callback nach `innerHTML` 0 von 12 Anfragen, mit Ersetzen
 * ohne Entfernen 12 von 12, ohne Wächter 12 von 12. In Chrome 154 headless (code-kit-Messung) kamen im Observer 15 von
 * 15 durch, mit und ohne Abräumen; die Abweichung ist ungeklärt. Mit dem nächsten Electron-Sprung kann sich das ändern.
 *
 * ## `render()` wird nie blind abgewartet
 *
 * Entfernt der Observer ein `src`, bekommt das Bild nie ein `load`-Ereignis, und `MarkdownRenderer.render`
 * löst bei Bildern nicht auf, solange sie nicht geladen haben (gemessen: 33 von 70 Fällen laufen in die Frist).
 * Das DOM steht trotzdem. Deshalb läuft jedes Rendern hier gegen eine Frist (`DOM_GUARD_DEADLINE_MS`); danach
 * gilt es als fertig.
 *
 * ## Restgrenzen
 *
 * - Die Reste oben. Ursache gemessen (Welle 17, 2026-10-11, n=1 Lauf): ein erzwungenes Layout im Writer (`followTail`
 *   liest die Höhe) startete die CSS-Abrufe, bevor der Observer-Callback als Mikroaufgabe lief. Seit 0.54.0 ruft
 *   `createStableWriter` vor dem Layout-Lesen `flush()` (`takeRecords()` plus Durchgang, synchron): von 139 ladenden
 *   Fällen lecken 66 (0.53.0) → 3 bis 4 (`video poster` ×2, SVG `feImage` ×1 bis ×2; `feImage` in einem `filter` flackert
 *   zwischen Läufen und leckt auch in 0.53.0). Sie laden bei der Elementerzeugung, dafür ist der Observer in jedem Arm zu spät,
 *   und die Regex-Schicht deckt sie. `style`-Attribut, SVG-Paint und `background` sind zu. 30 `keep` unverändert. Nicht
 *   auswertbar waren damals `iframe relative`, `iframe app scheme` und `frame in frameset` (wirft im Renderer). Die Notiz „lassen den
 *   Renderer hängen, in allen Armen“ war falsch (berichtigt in Welle 34): der Renderer hängt nicht, Obsidians Hauptprozess zeigt einen
 *   Fehlerdialog, und nur dort, wo der Rahmen im selben Zug wieder entfernt wird. Siehe unten „Gemessen in Welle 34“.
 * - Der Durchgang im Observer und in `flush()` läuft **inkrementell** über die berührten Teilbäume (hinzugefügte Elemente,
 *   Elemente mit geändertem Attribut, das Eltern-Element eines geänderten Textes), nicht über den ganzen Container: ein
 *   Durchgang je Batch über den ganzen Body wäre über eine Antwort hinweg quadratisch. Gemessen (Renderer, 2 000 `push`
 *   mit einer Mikroaufgabe dazwischen, wachsendes Markdown): Gesamtzeit 20 KB 490 → 153 ms und 100 KB 3,2 → 1,3 s gegenüber
 *   0.53.0, Summe der `push`-Zeiten 115 → 115 ms (20 KB) und 530 → 480 ms (100 KB). Der volle Durchgang bleibt nach jedem
 *   gerenderten Block (`run()`), als Rückfall.
 - Mermaid zeichnet in einem Zwischenelement am Dokument, das ein Observer am Container nicht sieht; die Bildform
 *   `A@{ img: "https://…" }` lädt Mermaid 11 per `new Image()` außerhalb jedes Baums. **Mermaid ist deshalb nur
 *   gedeckt, wenn die erste Schicht `neutralizeModelMarkdown` ist** (sie lässt keine Fences stehen). Wer im
 *   `raw`-Pfad selbst `neutralizeRemoteResources` nimmt, lässt Mermaid-Fences durch (`A@{ img: … }` und
 *   `classDef … background:url(https://…)` kommen unverändert heraus, Probe gegen code-kit 0.18.0) und hat dort
 *   bis zur code-kit-Task „neutralizeRemoteResources — Mermaid fences with remote sources“ keine Deckung. Der
 *   Default des `createStableWriter` (`neutralizeModelMarkdown`) ist nicht betroffen.
 * - Obsidians eigener Sanitizer entfernt 43 von 137 Fällen der ersten Fassung der Liste vorab (u. a. jedes `<style>`);
 *   SMIL-`href` und `cursor` laden in Chromium im Kurzlauf nicht, der Durchgang entfernt sie trotzdem.
 * - `renderMarkdownGuarded` trennt den Observer nach der Frist; was danach asynchron entsteht, sieht er nicht.
 *   Der Observer des `createStableWriter` lebt dagegen so lange wie der Schreiber.
 * - Links: seit 0.70.0 schneidet der zweite Durchgang gefährliche Link-Ziele ab (siehe unten); ein Link mit erlaubtem Ziel bleibt klickbar. Der Durchgang läuft hier auf dem angehängten
 *   Baum; serialisiert und neu geparst wird nirgends (Vertrag von `remote-resources`).
 *
 * ## Zweiter Durchgang: Link-Ziele und aktive Tags (seit 0.70.0, Linkschutz)
 *
 * `neutralizeRemoteResourcesInTree` meldet selbst: „No script defence“ (Ereignis-Attribute und `javascript:` im Link sind nicht sein Gegenstand). Dafür läuft hinter ihm, über denselben Teilbaum, im Observer, in `run()` und in
 * `flush()`, `neutralizeUnsafeLinksInTree` (code-kit `web/link-guard`, die Klassifikation aus settings-assistant): `http`, `https`, `mailto` und Ziele ohne Schema bleiben; `javascript:`, `data:`, `vbscript:`, `file:` und `app:`
 * gehen **nie** (auch nicht an einem inneren Link und auch nicht mit einem Schalter); `obsidian:` geht, solange `allowObsidianLinks` nicht `true` ist (Default aus: eine Antwort soll keine Obsidian-Aktion auslösen, etwa einen
 * anderen Vault öffnen); jedes andere Schema geht, außer an einem inneren Link (`data-href`, dort ist ein Doppelpunkt im Notiznamen kein Schema). `img`, `iframe`, `embed`, `video`, `audio`, `object`, `link`, `style`, `script`,
 * `source` und weitere aktive Tags gehen mit ihrem Teilbaum; mit `allowLocalImages` (Default aus) bleibt ein `img` mit lokaler Quelle (relativ, `app:`, `capacitor:`), auf `src`, `srcset`, `alt`, `title`, `width`, `height`, `class`
 * gekürzt. Entfernte Bilder und `data:` bleiben mit und ohne Schalter gesperrt. Die Optionen stehen in `DomGuardOptions`; `onRemoved` bekommt das Entfernte beider Durchgänge in einem Aufruf.
 *
 * Gemessen im echten Renderer (Obsidian 1.14.5, `pilot/link-schutz.ts`): Obsidian entfernt `javascript:`, `data:` und `vbscript:` als `href` selbst, behält aber `file:`, `app:` und `obsidian:`; der Wächter kappt diese. Lokale
 * Bilder (`![](bild.png)`, `![[bild.png]]`) kommen ohne Wächter als `app://…`-`img` an. **Im Chat-Fenster mit dem Standard-Schreiber erreichen Bilder und HTML den Wächter nie:** `neutralizeModelMarkdown` macht jedes Markdown-Bild
 * zu Text und escaped `<`; `allowLocalImages` und ein gefälschtes `<a data-href>` gibt es dort nicht. Beides gilt für `raw`-Schreiber und `renderMarkdownGuarded`. Ein gekappter Link behält seine Klasse, nur das `href` fehlt; `STREAM_AREA_CSS` (seit 0.72.0, `.okit-stream-body a:not([href])`) nimmt ihm
 * Farbe, Unterstrich, Zeiger und Pfeil, er sieht aus wie Text (ein Wirt ohne `.okit-stream-body` kopiert die Regel). Ein `svg` bleibt (code-kit 0.37.4), wenn sein Teilbaum nur Formen trägt (`SVG_TAGS`), gekürzt auf Geometrie- und Darstellungsattribute: das Icon eines Callouts und der Kopier-Knopf eines Codeblocks bleiben (gemessen 1→1); mit 0.37.0 bis 0.37.2 gingen sie mit.
 *
 * ## Gemessen in Welle 34: was der Wächter hält und was nicht
 *
 * Obsidian 1.15.1 (Chrome 142), 2026-11-14: `pilot/link-schutz.ts` P18 bis P20 in zwei Läufen mit gleicher Tabelle (47 Zeilen) und sechs Navigationen, `pilot/haenger.ts` in 13 Starts.
 *
 * - **Hält (P18, Formulare):** der Wächter entfernt `form` und `button` ganz, kein Klick, keine Anfrage. Obsidians eigener Renderer lässt `<form action="http://…">` samt Knopf stehen und nimmt nur `target`, `formaction` und
 *   `formtarget` heraus: ein Klick öffnet das Ziel dort im Systembrowser. Wer Modellantworten ohne Wächter über `MarkdownRenderer.render` zeigt, hat diese Lücke.
 * - **Hält (P19, `app:` und `file:`):** `object` und `form` mit `app:`- oder `file:`-Ziel sind im Wächter-Arm weg (keine Anfrage, keine Navigation). Ohne Wächter lädt ein `iframe` mit `app:`-Ziel eine Datei des Vaults (auch durch
 *   Obsidians Renderer, auch mit `file:`-Ziel, das Obsidian auf `app:` auflöst), aber in fremder Origin (`app://<hash>` gegen `app://obsidian.md`): `parent.app` ist nicht erreichbar (SecurityError). Ein Formular mit `app:`-Ziel
 *   navigiert das Fenster nicht (`net::ERR_ABORTED`).
 * - **P20, `onload` am `svg`:** in acht Bauformen im Arm ohne jeden Schutz nicht auslösbar (das Attribut steht im DOM und feuert nie). Daraus folgt NICHT, dass Renderer oder Wächter es halten; der Wächter schneidet
 *   das Attribut, eine Wirkung war in keinem Arm zu sehen.
 * - **P20 über `srcdoc` gemessen (Obsidian 1.15.1, 2026-12-22):** ein `iframe` mit `srcdoc`, darin ein `svg` mit `onload`, feuert im Arm roh; im Arm Renderer bleibt nur ein `sandbox`-Rahmen ohne `srcdoc` (keine Wirkung), im Arm Wächter geht der Rahmen (keine Wirkung).
 * - **Hielt bis 0.91.0 nicht, und der Wächter löste es aus: ein `iframe` mit `app:`-, relativem oder `file:`-Ziel führte zu einem Fehlerdialog aus Obsidians Hauptprozess.** Obsidians `webRequest.onBeforeRequest` für Anfragen an das Schema `app:`
 *   liest `details.frame.origin` (`main.js:76` in 1.15.1); ist der Rahmen schon wieder aus dem DOM, ist `frame` `undefined`, der Hauptprozess wirft und zeigt den modalen Dialog „A JavaScript error occurred in the main process“. Bis
 *   zum Klick auf OK beantwortet er nichts (jeder CDP-Aufruf läuft in die Frist: das war der „Hänger“ der Piloten seit Welle 17). Der Renderer läuft weiter (Herzschlag alle 250 ms ohne Lücke), `renderMarkdownGuarded` kehrt nach 2 bis
 *   5 ms zurück. Auslöser ist „einfügen und im selben Zug entfernen“ (`dropElement` in `remote-resources`: Quelle ab, dann `removeChild`), auch ganz ohne Kit-Code (`innerHTML`, dann `remove()`). Es ist ein Rennen: derselbe Schritt in
 *   einem frischen Prozess ergab einmal nichts und einmal den Dialog; 10 von 13 Starts mit Ausnahme. `http:`, `data:`, `about:blank` und ein Rahmen ohne Quelle lösten nichts aus.
 *   **Seit 0.92.0 behoben (code-kit 0.73.0, `web/leave-tree`):** ein Element, das geht und ein `iframe`, `frame`, `object` oder `embed` ist oder hält, verlässt das lebende Dokument nicht mehr im Zug des Durchgangs. Es wird sofort zum
 *   Gerüst gekürzt (es bleiben nur die Rahmenbesitzer und die Elemente auf dem Weg zu ihnen, ohne jedes Attribut und ohne Text; das Element selbst bekommt `hidden`) und nach 250 ms (`FRAME_REMOVAL_DELAY_MS`) entfernt. `onRemoved` meldet es
 *   einmal, in dem Durchgang, der es zuerst trifft; ein späterer Durchgang überspringt es. Gemessen laut code-kit (`docs/internal/link-guard-review.md`, Obsidian 1.15.1, `pilot/haenger.ts`, ein frischer Prozess je Start): alter Stand 4 von 5
 *   Starts mit Ausnahme, `setTimeout(…, 0)` noch 1 von 21 und 5 von 5 im Stoß, 50, 250 und 1 000 ms je 0 von 5 (600 Rahmen je Stufe). Die Frist ist ein Abstand, kein Handschlag: ein Hauptprozess, der länger steht als die Frist, verliert
 *   das Rennen wieder (die Rate liegt unter etwa 0,5 %, sie ist nicht null).
 *   **Folgen für Aufrufer:** bis zu 250 ms nach dem Durchgang findet `querySelector("iframe")` das Gerüst noch; ein Test oder Pilot wartet die Frist ab oder zählt `onRemoved`. Nimmt ein Wirt den Container selbst innerhalb der Frist heraus,
 *   geht der Rahmen mit ihm (das ist dann sein Zug: Grenze 2 im Kopf von `leave-tree`). `renderMarkdownGuarded` trennt nach seiner Frist nur den Observer; die verzögerte Entfernung läuft davon unabhängig.
 *   **Beim Vendoren gefunden (Welle 35, in code-kit 0.73.0 behoben; 0.71.0 und 0.72.0 hat das Kit nie vendort):** dort behielt das Gerüst seinen ganzen Teilbaum, und ein `<style>` darin wirkte 250 ms auf die ganze Seite weiter
 *   (`<object><style>body{…}</style></object>`; gemessen in Chromium 153 mit `npm run check:link-guard-chromium` in code-kit, Fälle `frame-skeleton-style-…`). Eine Grenze bleibt in jedem Stand: eine Regel in einem `<style>` unter einem
 *   `<object>` holt ihr `url()` schon beim Einfügen (Rest U4), das hält nur der inerte Weg.
 *   **Urteil:** kein Datenverlust, keine Code-Ausführung, kein Zugriff über Origins; der Dialog war eine wiederholbare Störung über `renderMarkdownGuarded` oder einen `raw`-Schreiber und ist mit der Frist abgestellt, soweit gemessen. Der
 *   Standard-Schreiber war nie betroffen (`neutralizeModelMarkdown` lässt kein HTML durch). Ungemessen: der Zustand nach dem Klick auf OK, Windows, Linux, iOS, `object` und `embed` im Stoß. `pilot/link-schutz.ts` fährt die beiden
 *   `iframe`-Fälle im Wächter-Arm wieder mit; die Trefferquote misst `pilot/haenger.ts`. Die Reihe mit dem Stand 0.92.0 (20 Starts im Wächter-Arm, Positivkontrolle ohne Kit-Code) steht im CHANGELOG.
 *
 * ## Ein Wurf im Durchgang (Welle 42)
 *
 * Ein Durchgang, der wirft, hat den Rest seines Baums nicht geprüft. Bis 0.125.0 blieb dieser Rest wirksam stehen: der Observer brach an der ersten Wurzel ab, `flush()` im Schreiber schluckte den Wurf. Auslösen konnte das
 * reines HTML (gemessen in Chromium 159, ohne Obsidians Sanitizer): ein `<form>`, dessen Felder wie DOM-Eigenschaften heißen (`<input name="localName">`), verdeckt diese Eigenschaften, und die Durchgänge lesen sie.
 * Seit code-kit 0.117.0 liest jeder Durchgang (`link-guard`, `remote-resources`) über `leave-tree` `domGet` / `domCall` am Prototyp vorbei: ein Feld, das eine Eigenschaft verdeckt (`localName`, `parentNode`, `nodeType`, `children`, `getAttribute`, `querySelectorAll`, `removeAttributeNode`; `<img name="createTextNode">`, `<form name="defaultView">`), wirft dort nicht mehr, und der Linkdurchgang nimmt das Formular samt Rahmen (verzögert, `leaveTree`) selbst. Für die Sicherheit braucht der Wächter deshalb keine Vorprüfung mehr (`isClobbered` ist entfallen); was er trotzdem vor den Durchgängen wegnimmt, dient der Laufzeit (nächster Abschnitt) (gemessen in Chromium 159, `pilot/dom-guard-wurf.ts` und Fälle `clobber-…` in code-kit). Ein Feld mit fremdem `form`-Verweis gehört erst dazu, wenn ein Durchgang den Verweis wegnimmt (Opus-Review, Fall A1 und A2 in `pilot/dom-guard-wurf.ts`); auch das trägt jetzt der Linkdurchgang. **Bei einem Wurf** wird der kleinste Teil gesucht, an dem er hängt (drei Ebenen tief, danach die ganze Wurzel): er wird entschärft und verworfen, `onRemoved` meldet ihn mit dem Fehlertext, der Rest wird geprüft.
 * `run()` wirft nur noch, wenn der Behälter selbst den Wurf auslöst; sein Inhalt ist dann trotzdem geprüft.
 *
 * ## Vorarbeit vor den Durchgängen: Laufzeit (Welle 45)
 *
 * Die Durchgänge sind ohne Vorarbeit sicher, aber bei drei Eingaben quadratisch (Opus-Review Welle 44, chrome-headless-shell 159). Beides räumt `prepare` weg, **für alle Wurzeln eines Durchgangs, bevor der erste läuft**:
 * - **`name` und `id` an `img`, `iframe`, `object`, `embed` und `form` gehen.** Ein `<img name="defaultView">` oder `<img name="createTextNode">` verdeckt die Eigenschaft von `document`; jeder Lesezugriff darauf
 *   fragt dann die benannten Elemente neu ab (`leaveTree` je entferntem Element, `remote-resources` je Wurzel). Ein `img` mit `name` **und** `id` verlässt dafür kurz den Baum: Wer eines der beiden an einem eingehängten
 *   `img` ändert, lässt in Chromium 159 den `id`-Eintrag am Dokument verwaist zurück, in jeder Reihenfolge, und er bremst danach jeden Durchgang. (Hält das Bild den Fokus, bleibt es hängen und der Eintrag entsteht.)
 * - **Ein `<form>` geht, ohne dass jemand eine Eigenschaft an ihm selbst liest.** Schon `form.localName` legt in Chromium eine lebende Sammlung an, die jede spätere Änderung am Dokument durchläuft; deshalb liest auch dieser
 *   Wächter Elternknoten, Knotentyp und Attribute am Prototyp (`protoGet`). Dem Linkdurchgang bleibt ein Formular, das (a) einen Rahmen hält (er wartet in `leaveTree`), (b) den Fokus hält (sein Entfernen feuert `focusout` an
 *   Vorfahren, deren Handler erst der Linkdurchgang nimmt) oder (c) ein Element mit mehr als `MAX_NAMED_REMOVALS` Attributen enthält (dort entscheidet `leave-tree`, was zuerst geht). Für diese drei bleibt die Laufzeit wie vorher.
 *
 * Gebraucht wird ein DOM mit `MutationObserver`. Ohne einen wirft `attachDomGuard`, statt still ungeschützt zu
 * bleiben: ein Test mit dem Fake-DOM (`makeFakeEl`) übergibt `domGuard: false`.
 */
export const DOM_GUARD_DEADLINE_MS = 1500;

/** Elemente, deren `name` oder `id` eine Eigenschaft von `document` verdecken kann. */
const DOCUMENT_NAMED = "img,iframe,object,embed,form";
/** Elemente mit eigenem Browsing-Kontext: ein Formular, das eines hält, bleibt dem Linkdurchgang. */
const FRAME_OWNERS = "iframe,frame,object,embed";
/** So tief sucht ein Durchgang, der wirft, nach dem kleinsten Teil, an dem es hängt; jede Ebene kostet zwei weitere Durchgänge über denselben Baum. */
const ISOLATE_LEVELS = 3;
/** Stand eines Knotens im inkrementellen Durchgang (`attachDomGuard`): im Container ohne Wurzel über ihm, im Container unter oder in einer Wurzel, nicht im Container. */
const IN_FREE = 0;
const IN_COVERED = 1;
const OUT = 2;

/** Liest `name` am Prototyp von `node`, ohne den Knoten selbst zu fragen: ein Feld kann dort nichts verdecken, und an einem `<form>` entsteht keine lebende Sammlung (Kopf, „Vorarbeit“). Kennt der Prototyp den Namen nicht (Fake-Knoten eines Tests), gilt die Eigenschaft selbst. */
function protoGet<T>(node: object, name: string): T {
  const proto = Object.getPrototypeOf(node) as object | null;
  if (proto !== null && Reflect.has(proto, name)) return Reflect.get(proto, name, node) as T;
  return (node as Record<string, unknown>)[name] as T;
}
/** Ruft die Methode `name` von `node` genauso. */
const protoCall = <T>(node: object, name: string, ...args: unknown[]): T => Reflect.apply(protoGet<(...a: unknown[]) => T>(node, name), node, args);
const parentElementOf = (n: Node): Element | null => protoGet<Element | null>(n, "parentElement");
const nodeTypeOf = (n: Node): number => protoGet<number>(n, "nodeType");
const below = (root: Element, selector: string): Element[] => Array.from(protoCall<ArrayLike<Element>>(root, "querySelectorAll", selector));

/** Nimmt, was lädt oder auslöst, von `root` und seinem Teilbaum; je Element höchstens `MAX_NAMED_REMOVALS` Namen. */
function disarm(root: Element): void {
  if (typeof window === "undefined" || !window.Element) return;
  for (const el of [root, ...below(root, "*")]) {
    const acting = protoCall<string[]>(el, "getAttributeNames").filter((n) => loadsOrFires(n.toLowerCase().replace(/^xlink:/, "")));
    for (const n of acting.slice(0, MAX_NAMED_REMOVALS)) protoCall(el, "removeAttribute", n);
  }
}

/** Die Formulare aus `forms` (Dokumentreihenfolge, unter oder gleich `root`), die gehen dürfen, entschärft und herausgenommen; `onForm` je Formular. `false`: `root` selbst ist gegangen. Linear in der Größe von `root`. */
function dropForms(root: Element, forms: readonly Element[], onForm: () => void): boolean {
  const doc = protoGet<Document>(root, "ownerDocument");
  const focused = protoGet<Element | null>(doc, "activeElement");
  // Was ein Formular dem Linkdurchgang überlässt, und alle Vorfahren davon bis `root`.
  const held = new Set<Element>();
  for (const e of [root, ...below(root, "*")]) {
    if (e !== focused && protoGet<{ length: number }>(e, "attributes").length <= MAX_NAMED_REMOVALS && !protoCall<boolean>(e, "matches", FRAME_OWNERS)) continue;
    for (let n: Element | null = e; n !== null && !held.has(n); n = n === root ? null : parentElementOf(n)) held.add(n);
  }
  const gone = new Set<Element>();
  for (const form of forms) {
    if (gone.has(form) || held.has(form)) continue;
    const parent = parentElementOf(form);
    if (parent === null) continue;
    disarm(form);
    gone.add(form);
    for (const inner of below(form, "form")) gone.add(inner);
    protoCall(parent, "removeChild", form);
    onForm();
  }
  return !gone.has(root);
}

/** Nimmt `id` und `name` von `e`. Ein `img` mit beiden geht dafür aus dem Baum und an dieselbe Stelle zurück (Kopf, „Vorarbeit“); ein neuer Abruf daraus entsteht nicht, die Durchgänge laufen in derselben Aufgabe. */
function unname(e: Element): void {
  const has = ["id", "name"].filter((n) => protoCall<boolean>(e, "hasAttribute", n));
  if (has.length === 0) return;
  const parent = has.length === 2 && protoGet<string>(e, "localName") === "img" && protoGet<Element | null>(protoGet<Document>(e, "ownerDocument"), "activeElement") !== e ? protoGet<Node | null>(e, "parentNode") : null;
  const next = parent === null ? null : protoGet<Node | null>(e, "nextSibling");
  if (parent !== null) protoCall(parent, "removeChild", e);
  for (const n of has) protoCall(e, "removeAttribute", n);
  if (parent !== null) protoCall(parent, "insertBefore", e, next);
}

/** Die Vorarbeit an einer Wurzel (Kopf, „Vorarbeit“): erst `id` und `name` weg, dann die Formulare. `container` selbst bleibt unberührt. `false`: `root` ist gegangen, kein Durchgang mehr nötig. */
function prepare(root: Element, container: Element, onForm: () => void): boolean {
  if (typeof window === "undefined" || !window.Element) return true;
  const named = below(root, DOCUMENT_NAMED);
  if (root !== container && protoCall<boolean>(root, "matches", DOCUMENT_NAMED)) named.unshift(root);
  const forms: Element[] = [];
  for (const e of named) {
    unname(e);
    if (protoGet<string>(e, "localName") === "form") forms.push(e);
  }
  return forms.length === 0 || dropForms(root, forms, onForm);
}

/** Nimmt `root` aus dem Baum: über `leaveTree` (ein Rahmen wartet dort), ohne Eltern bleibt nur das Entfernen am Knoten selbst. */
function takeOut(root: Element): void {
  try { if (leaveTree(root) !== "rootless") return; } catch { /* dann sofort */ }
  if (typeof window !== "undefined" && window.Element) protoCall(root, "remove");
  else root.remove();
}

export interface DomGuardOptions extends RemoteResourcesOptions {
  /** `obsidian://`-Links in Antworten behalten (Default aus, seit 0.70.0): eine Antwort soll keine Obsidian-Aktion auslösen können (einen anderen Vault öffnen). `javascript:`, `data:`,
   *  `vbscript:`, `file:` und `app:` als Link-Ziel gehen nie, mit und ohne Schalter; `http`, `https`, `mailto` und Ziele ohne Schema bleiben immer. Die Einstellungszeile dazu: `buildLinkSettings`. */
  allowObsidianLinks?: boolean;
  /** Bilder mit lokaler Quelle (relativ, `app:`, `capacitor:`) behalten (Default aus, seit 0.70.0): `img` bleibt dann auf `src`, `srcset`, `alt`, `title`, `width`, `height`, `class` gekürzt.
   *  Entfernte Bilder bleiben immer gesperrt, `data:` auch als Bildquelle; `iframe`, `embed`, `video`, `audio`, `object`, `link`, `style`, `script` und `source` gehen (ebenso ein `svg` mit einem Element außerhalb von `SVG_TAGS`) auch mit
   *  dem Schalter. Ohne ihn verliert jedes Bild seine Quelle. */
  allowLocalImages?: boolean;
  /** Wird mit dem Entfernten gerufen, wenn ein Durchgang etwas herausgenommen hat (Diagnose, Zähler): erst das der Fernquellen, dann das der Link-Ziele, in einem Aufruf. */
  onRemoved?: (removed: RemovedResource[]) => void;
  /** Wird gerufen, bevor eine Wurzel geht, an der ein Durchgang geworfen hat (sie ist schon entschärft). `true`: der Wirt hat ihren Inhalt selbst ersetzt, sie bleibt stehen. Für Elemente, die dem Wirt gehören. */
  onDiscard?: (root: Element) => boolean;
  /** Konstruktor des Observers; Default der `MutationObserver` des Fensters von `el`. Für Tests ohne DOM. */
  observer?: typeof MutationObserver;
}

export interface DomGuard {
  /** Ein Durchgang über den ganzen Container jetzt (zusätzlich zu den inkrementellen im Observer), z. B. nach dem Rendern. */
  run(): void;
  /** Holt die wartenden Mutationen ab (`observer.takeRecords()`) und fährt jetzt, SYNCHRON, einen Durchgang über die berührten Teilbäume (nicht über den ganzen Container). Vor jedes
   *  Layout-Lesen (`followTail`, `setTail`) legen: der Observer-Callback läuft als Mikroaufgabe erst danach, und das Layout
   *  stößt die Abrufe der Stil-Quellen an (gemessen in Obsidian 1.14.4, Task „dom-guard — takeRecords …“: 66 → 3 bis 4 von 139). */
  flush(): void;
  /** Trennt den Observer. Danach tut `run()` nichts mehr. */
  disconnect(): void;
}

/** Hängt den Observer an `el` — **vor** dem Rendern aufrufen. Sofort wird ein erster Durchgang gefahren,
 *  damit schon vorhandener Inhalt nicht auf die erste Änderung wartet. */
export function attachDomGuard(el: HTMLElement, opts: DomGuardOptions = {}): DomGuard {
  const MO = opts.observer ?? el.ownerDocument?.defaultView?.MutationObserver ?? (typeof window === "undefined" ? undefined : window.MutationObserver);
  if (!MO) throw new Error("domGuard braucht ein DOM mit MutationObserver — in Tests mit dem Fake-DOM `domGuard: false` übergeben.");
  let active = true;
  // Zwei Durchgänge über denselben Teilbaum: erst die Fernquellen (code-kit `remote-resources`), dann die Link-Ziele und aktiven Tags (code-kit `link-guard`).
  // Nur ein echtes `true` schaltet; ein Wurf in einem der beiden ist ein Wurf des Durchgangs (die Wurzel wird dann verworfen, fail-closed).
  const links = { allowObsidianLinks: opts.allowObsidianLinks === true, allowLocalImages: opts.allowLocalImages === true };
  // Gemeldet wird erst, wenn alles geprüft ist: ein werfendes `onRemoved` hält den Schutz nicht auf.
  let reports: RemovedResource[][] = [];
  const tell = (): void => { const due = reports; reports = []; for (const r of due) opts.onRemoved?.(r); };
  const neutralize = (root: Element): void => {
    const remote = neutralizeRemoteResourcesInTree(root, opts.localSchemes ? { localSchemes: opts.localSchemes } : {}).removed;
    const unsafe = neutralizeUnsafeLinksInTree(root, links).removed;
    if (remote.length > 0 || unsafe.length > 0) reports.push([...remote, ...unsafe]);
  };
  /** Ein Durchgang; wirft er, dann je Kind (`levels` tief) und noch einmal das Ganze. Wirft nur, wenn es an `root` selbst hängt. */
  const clean = (root: Element, levels: number): void => {
    try { neutralize(root); } catch (e) {
      if (levels === 0) throw e;
      for (const kid of kidsOf(root)) contain(kid, levels - 1);
      neutralize(root);
    }
  };
  /** Ein Durchgang über eine Wurzel unter dem Behälter; wirft nie. */
  const contain = (root: Element, levels = ISOLATE_LEVELS): void => {
    try { clean(root, levels); } catch (e) {
      disarm(root);
      reports.push([{ tag: tagOf(root), attr: "", ref: String(e) }]);
      let kept = false;
      try { kept = opts.onDiscard?.(root) === true; } catch { /* dann geht sie */ }
      if (!kept) takeOut(root);
    }
  };
  /** `prepare` je Wurzel; ein Wurf darin hält die Durchgänge nicht auf (sie prüfen dann den unvorbereiteten Baum). */
  const ready = (root: Element): boolean => {
    try { return prepare(root, el, () => { reports.push([{ tag: "form", attr: "", ref: "" }]); }); } catch { return true; }
  };
  const pass = (): void => {
    if (!active) return;
    try { ready(el); clean(el, ISOLATE_LEVELS); } finally { tell(); }
  };
  // Inkrementell: nur die Teilbäume, die die Mutationen berührt haben. Ein Durchgang über den ganzen Body je Batch wäre über eine
  // Antwort hinweg quadratisch (jeder `push` ändert den Tail). Wurzeln: hinzugefügte Elemente, Elemente mit geänderten Attributen,
  // der Eltern-Knoten eines geänderten/hinzugefügten Textes (ein `<style>` liest den Text) — außer dem Container selbst.
  const passRecords = (records: readonly MutationRecord[]): void => {
    if (!active || records.length === 0) return;
    const roots = new Set<Element>();
    const addParent = (n: Node | null): void => { const pe = n && parentElementOf(n); if (pe && pe !== el) roots.add(pe); };
    for (const r of records) {
      if (r.type === "attributes") { if (nodeTypeOf(r.target) === 1 && r.target !== el) roots.add(r.target as Element); else if (r.target === el) { try { pass(); } catch { /* der Inhalt ist geprüft; den Wurf des Behälters meldet `run()` */ } return; } }
      else if (r.type === "characterData") addParent(r.target);
      else for (const n of Array.from(r.addedNodes)) { if (nodeTypeOf(n) === 1) roots.add(n as Element); else addParent(n); }
    }
    // Die obersten Wurzeln, ohne den Baum zu ändern: ein Knoten kennt seinen Stand (`IN_FREE`: im Container, keine Wurzel über ihm; `IN_COVERED`: im Container,
    // eine Wurzel über oder in ihm; `OUT`: nicht (mehr) im Container). Wer den Stand seines Elternknotens schon kennt, läuft nicht weiter nach oben: jeder Knoten
    // wird einmal besucht, die Kosten wachsen mit der Zahl der Knoten auf den Wegen, nicht mit Tiefe mal Wurzeln. Eine Kette der Tiefe n mit n Blättern kostete
    // vorher n·n Besuche (`el.contains` und der Lauf über die Vorfahren, je Wurzel O(Tiefe); Opus-Review 2026-11-12, U8). „Schon entfernt“ heißt: der Weg nach
    // oben endet vor dem Container.
    const state = new Map<Element, number>();
    const stateOf = (start: Element): number => {
      const path: Element[] = [];
      let cur: Element | null = start;
      let base: number;
      for (;;) {
        if (cur === el) { base = IN_FREE; break; }
        if (cur === null) { base = OUT; break; }
        const known = state.get(cur);
        if (known !== undefined) { base = known; break; }
        path.push(cur);
        cur = parentElementOf(cur);
      }
      for (const node of path.reverse()) {
        base = base === OUT ? OUT : base === IN_COVERED || roots.has(node) ? IN_COVERED : IN_FREE;
        state.set(node, base);
      }
      return base;
    };
    const tops: Element[] = [];
    for (const root of roots) {
      const parent = parentElementOf(root);
      if (parent === null) continue;   // schon entfernt
      if (parent === el || stateOf(parent) === IN_FREE) tops.push(root);
    }
    // Erst alle Wurzeln vorbereiten: ein Bild in der letzten kann eine Eigenschaft des Dokuments verdecken, die der Durchgang über die erste liest.
    for (const root of tops.filter(ready)) contain(root);
    tell();
  };
  const observer = new MO((records: MutationRecord[]) => passRecords(records));
  observer.observe(el, { childList: true, subtree: true, attributes: true, characterData: true });
  try { pass(); } catch (e) { active = false; observer.disconnect(); throw e; }
  return {
    run: pass,
    flush(): void { passRecords(observer.takeRecords()); },
    disconnect(): void { passRecords(observer.takeRecords()); active = false; observer.disconnect(); },
  };
}

/** `p` gegen eine Frist: gibt nach `ms` auf, ohne zu werfen. Ein Fehler von `p` wird weitergereicht. */
export function settleWithin(p: Promise<unknown>, ms: number, clock: ClockPort = realClock): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = clock.setTimeout(resolve, ms);
    p.then(() => { clock.clearTimeout(timer); resolve(); }, (e: unknown) => { clock.clearTimeout(timer); reject(e instanceof Error ? e : new Error(String(e))); });
  });
}

export interface RenderGuardedOptions extends DomGuardOptions {
  /** Frist für `render()`; Default `DOM_GUARD_DEADLINE_MS`. */
  deadlineMs?: number;
  clock?: ClockPort;
}

/**
 * `MarkdownRenderer.render` mit Observer: für Konsumenten, die Modell-Markdown selbst rendern und die
 * zweite Schicht brauchen (Hauptansicht, Verlauf, Notiz-Vorschau). Die Regex-Neutralisierung davor bleibt
 * Sache des Aufrufers (`neutralizeModelMarkdown`). Ein Fehler des Renderers wird weitergereicht; Observer
 * und Frist-Timer sind dann schon aufgeräumt.
 */
export async function renderMarkdownGuarded(
  app: App, markdown: string, el: HTMLElement, sourcePath: string, component: Component, opts: RenderGuardedOptions = {},
): Promise<void> {
  const guard = attachDomGuard(el, opts);
  try {
    const rendered = settleWithin(MarkdownRenderer.render(app, markdown, el, sourcePath, component), opts.deadlineMs ?? DOM_GUARD_DEADLINE_MS, opts.clock);
    // Jetzt, in derselben Aufgabe: Obsidian hat das HTML schon synchron eingehängt, und der Abruf von `svg image`, `feImage`, `video poster` und `input type=image` ist eine Mikroaufgabe, die VOR dem
    // Observer läuft (Kopf, „Derselbe Zug“). Vor jedem `await`.
    try { guard.flush(); } finally { await rendered; }
  } finally {
    // Auch wenn der Renderer wirft: was er bis dahin eingefügt hat, bekommt seinen Durchgang.
    try { guard.run(); } finally { guard.disconnect(); }
  }
}
