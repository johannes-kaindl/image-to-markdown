# Image to Markdown

> [🇬🇧 English](https://github.com/johannes-kaindl/image-to-markdown/blob/main/README.md) · 🇩🇪 Deutsch

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/image-to-markdown/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/image-to-markdown/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/image-to-markdown?label=release)](https://github.com/johannes-kaindl/image-to-markdown/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20desktop%20%26%20mobile-7c3aed)

**Transkribiert Bilder und PDFs einer Notiz mit einem Vision-LLM deiner Wahl nach Markdown — standardmäßig lokal, nicht-destruktiv, live in die Sidebar gestreamt.**

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/hero-clip.webp" width="800" alt="Eine Notiz mit einem Bild neben der Seitenleiste „Image transcription“ (englische Oberfläche): ein Klick auf „Transcribe“ liest das Bild, die Vorschau zeigt Überschrift und Liste, ein Klick auf „Create note“ bringt den Text in die Notiz"></p>

Wartezeit gedehnt: Das Modell antwortete in 0,5 s (`qwen/qwen4-35b-a3b` in LM Studio auf einem Mac, bereits geladen); der Clip zeigt das über etwa 2 s.

## Funktionen

- Transkribiert **Bilder und PDFs** einer Notiz über ein beliebiges OpenAI-kompatibles Vision-Modell (standardmäßig lokal)
- **Beschreiben-Modus** — ein Umschalter „Beschreiben" neben „Transkribieren" erzeugt statt eines Transkripts eine Beschreibung, ideal für textarme Bilder (Fotos, Diagramme, Whiteboards), damit du sie über die Suche wiederfindest; nicht-destruktiv, zeigt Bild + Beschreibung zusammen mit editierbarer Kategorie (aus einer konfigurierbaren Taxonomie) und freien Tags; Transkript und Beschreibung zum selben Bild koexistieren unabhängig
- **Nachbessern per Feedback** — eingeben, was sich ändern soll („diese Tabelle als GFM", „Überschriften-Ebene falsch"), und das Modell schreibt das Transkript neu; jede Runde bleibt in der Liste „Runden“, du wählst, welche geschrieben wird; funktioniert auch, nachdem die Notiz schon geschrieben wurde (läuft über das Diff-Gate weiter unten)
- **Live-Streaming** in die Sidebar — das Markdown erscheint während der Modellgenerierung
- **PDF-Seitenbereiche** — wählbare Seiten zum Transkribieren; pdf.js ist gebündelt, nichts wird von einem CDN geladen
- **Born-digital PDFs** — Seiten mit echtem Text-Layer werden als exakter Text (kein Bild) ans Modell geschickt und nach Markdown formatiert: schneller und ohne OCR-Fehler; Scan-/Figuren-Seiten fallen aufs Vision-Modell zurück. In den Einstellungen abschaltbar
- **Idempotent** — eine Transkript-Notiz pro Quelle, keine Duplikate; Neu-Transkription ist opt-in
- **Änderungen prüfen vor dem Überschreiben** — die einzige Operation, die vorhandenen Text ersetzt (opt-in Neu-Transkription), öffnet vorher einen Prüf-Dialog mit einer Karte je Änderung zum Annehmen, Ablehnen oder Kommentieren; der vorherige Stand ist gesichert und über „Stände dieser Datei“ zurückzuholen
- **Ergebnisse überstehen einen Notizwechsel** — solange ein Ergebnis nicht geschrieben ist, bleibt die Seitenleiste auf seiner Notiz, bis du schreibst oder verwirfst; „Verwerfen“ räumt es weg, und beim Schließen der Ansicht kommt eine Rückfrage
- **Zweisprachig** — Obsidians Spracheinstellung (English / Deutsch) steuert die Oberfläche automatisch
- **Nicht-destruktiv** — in der Quellnotiz wird nur der Bild- oder PDF-Embed ersetzt; die Bild- und PDF-Dateien bleiben unverändert
- **Eigenständige Dateien** — eine PDF oder ein Bild direkt in Obsidian öffnen, und die Sidebar behandelt *diese Datei* als Quelle — keine umgebende Notiz nötig
- **Prompt-Presets** — ein Wähler neben dem Modell in der Sidebar: ein „Standard"-Preset (dein editierbarer Prompt) plus feste Modi für Tabellen → Markdown, Handschrift, Mathe → LaTeX, Quellcode und Diagramm → Mermaid (die Antwort wird geprüft und nachgefragt, bis sie lesbar ist; ein ungültiges Diagramm wird nie selbsttätig geschrieben); die Wahl bleibt erhalten. Bei einem lokalen Vision-Modell ist der Prompt der wichtigste Qualitätshebel. (Bildbeschreibung gewünscht? Dafür gibt es jetzt den Beschreiben-Modus oben.)
- **Auftrags-Verlauf** — ab Werk an mit 50 Einträgen: Frühere Aufträge bleiben samt Ergebnis als Dateien in einem Vault-Ordner und lassen sich über „Frühere Aufträge“ öffnen. Zum Ausschalten in den Einstellungen die Zahl der Einträge auf 0 setzen.
- **Endpoint-Fallback-Liste** — eine geordnete Liste von Vision-Endpunkten konfigurieren (API-Schlüssel optional, im Schlüsselbund von Obsidian statt in der `data.json`); das Plugin pingt sie der Reihe nach und nutzt den ersten erreichbaren automatisch — eine einzige gesyncte Config funktioniert auf allen Geräten und Netzen
- **Denkstufe** — ein Dropdown neben der Modellauswahl (Hirn-Symbol, dann die Stufen des gewählten Modells: **Aus / Niedrig / Mittel / Hoch**, bei Claude bis **Sehr hoch** und **Maximal**) steuert, wie viel ein Hybrid-Modell nachdenkt, um Wartezeit zu sparen; bleibt erhalten (Default: aus); wo sich „Aus“ nicht einstellen lässt (gpt-oss, Gemma 4 in LM Studio), beginnt die Liste bei **Niedrig**, und genau diese Stufe wird gesendet; bei Claude sendet ein gespeichertes „Aus“ die Standardstufe des Modells. Modelle, die das Plugin nicht einordnen kann, zeigen kein Stufen-Dropdown, außer der Server ist LM Studio oder Open WebUI (dann die vier allgemeinen Stufen). Der volle Modellname steht im Tooltip des Dropdowns.
- **Konfigurierbares Frontmatter-Mapping** — jeder Frontmatter-Schlüssel der erzeugten Notizen (und der `type`-Wert) lässt sich auf dein eigenes Vault-Schema anpassen — einheitlich für Transkript-, PDF- und Beschreibungs-Notizen

### Screenshots

**Ein fertiger Lauf in der Sidebar** — das gerenderte Ergebnis mit den Gedanken des Modells und den Schreib-Knöpfen:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/sidebar-streaming.png" width="820" alt="Die Sidebar nach einem Lauf: fertiger Eintrag in der Warteschlange, Vorschau der Runde 1 mit Überschrift, Aufzählung und Tabelle, eingeklappter „Thoughts“-Block und die Knöpfe „Create note“, „Apply“, „Versions“ und „Discard“">

**PDFs** — erst den Seitenbereich wählen, dann laufen die Seiten nacheinander:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/pdf-sidebar.png" width="820" alt="Sidebar-Zeile eines eingebetteten PDFs mit der Seitenbereichs-Auswahl „Page 1 to 3“">

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/pdf-streaming.png" width="820" alt="Ein PDF-Lauf: Seite 1 fertig, Seite 2 läuft, Seite 3 wartet, dazu „Stop“ und „Stop all“, der Denk-Block und das einlaufende Markdown">

**Beschreiben-Modus** — für Bilder ohne transkribierbaren Text:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/describe-mode.png" width="820" alt="Aktiver Beschreiben-Modus: die erzeugte Beschreibung eines Diagramms mit editierbarer Kategorie und Tags und dem Knopf „Save description“">

**Nachbessern per Feedback** — das Transkript zurechtreden, ohne neu zu starten:

<a href="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/refine.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/thumbs/refine.png" width="380" alt="Die Sidebar nach einer Nachbesser-Runde: Vorschau der Runde 2 mit nummerierten Schritten, die Liste „Rounds“ mit beiden Runden samt Feedback und die Schreib-Knöpfe"></a> <sub>Vorschau anklicken für den Screenshot in voller Auflösung.</sub>

**Prüfen vor dem Überschreiben** — ein vorhandenes Transkript ändert sich erst, nachdem du jede Änderung gesehen hast:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/review-changes.png" width="560" alt="Der Dialog „Review changes“ mit zwei vorgeschlagenen Änderungen, die erste angenommen, die zweite abgelehnt, und dem Knopf „Apply 1 of 2“">

**Idempotent** — eine bereits transkribierte Quelle wird markiert statt still verdoppelt:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/exists-open.png" width="500" alt="Sidebar-Zeile mit „✓ transcript exists“, einem „open“-Link und nicht gesetztem Häkchen">

**Denkstufe** — die Wartezeit großer Reasoning-Modelle verkürzen:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/thinking-toggle.png" width="450" alt="Die Modellzeile der Sidebar mit Modell-Dropdown, Dropdown der Denkstufe und Neu-laden-Knopf">

### Im Detail

Image to Markdown wandelt eingebettete Bilder und PDFs einer Obsidian-Notiz — Scans, Screenshots, fotografierte Seiten — mit einem OpenAI-kompatiblen Vision-Modell in editierbares Markdown um. Die Bilder gehen an den Endpunkt, den du wählst: auf dem eigenen Rechner (Voreinstellung), im eigenen Netz oder bei einem gehosteten Anbieter. Der Text der Quellnotiz wird nicht umgeschrieben: jedes Bild und jede PDF bekommt eine eigene Transkript-Notiz, und der Original-Embed wird durch einen Embed dieser neuen Notiz ersetzt — kein Datenverlust, keine Duplikate.

- **Sidebar-View.** Das Ribbon-Icon `scan-text` (Label „Image → Markdown") öffnet die Sidebar „Bildtranskription". Sie zeigt alle eingebetteten Bilder der aktiven Notiz als Checkbox-Liste (alle vorausgewählt; nicht unterstützte Formate deaktiviert). „Transkribieren" stellt die ausgewählten Bilder in eine Warteschlange und streamt die Antwort des Vision-Modells **live**, ein Bild nach dem anderen; „Abbrechen" beendet das laufende, „Alle abbrechen" die ganze Warteschlange, Gescheitertes lässt sich erneut anstoßen („Fehlgeschlagene erneut"). Jedes fertige Ergebnis ist eine Runde mit gerenderter Vorschau, aufklappbarem Block „Gedanken" und Kopier-Knöpfen. Darunter schreibt „Notiz anlegen" (bzw. „Notiz aktualisieren") die gewählte Runde, „Anwenden" alle fertigen Ergebnisse, „Stände" zeigt frühere Stände der Notiz, „Verwerfen" wirft die Ergebnisse weg. Ein Textfeld nimmt einen zusätzlichen Hinweis für den Lauf auf. Nach dem Schreiben fällt das behandelte Bild beim Re-Scan aus der Liste.
- **Beschreiben-Modus.** Ein Umschalter über der Dateiliste — „Transkribieren" / „Beschreiben" — bestimmt, was ein Lauf tut: statt Text aus einem Bild zu ziehen, erzeugt „Beschreiben" eine Beschreibung, ideal für textarme Bilder (Fotos, Diagramme, Whiteboards), damit du sie über die Suche wiederfindest, obwohl kein Text drinsteht. Das Ergebnis ist nicht-destruktiv und kommt mit editierbarer **Kategorie** (aus einer konfigurierbaren Taxonomie, als Vorschlagsliste angeboten) und freien **Tags** — beides editierbar, bevor du auf „Beschreibung speichern" klickst. Transkript und Beschreibung zum selben Bild koexistieren unabhängig.
- **Nachbessern per Feedback.** Mit gewähltem Ergebnis gibst du im Textfeld Prosa-Feedback ein — „diese Tabelle als GFM", „Überschriften-Ebene falsch" — und drückst „Nachbessern": Das Modell schreibt das ganze Dokument als neue Runde (es sieht das Original plus die Runden, auf denen die gewählte aufbaut — wählst du eine frühere Runde, werden spätere, von denen du zurückgesprungen bist, nicht mitgeschickt). Die Liste „Runden" hält jede Fassung, du wählst, welche geschrieben wird. Text-only (kein Bild-Re-Grounding), komplett in-session, und — ist die Notiz schon geschrieben — läuft ein erneutes Schreiben über dasselbe Diff-Gate weiter unten.
- **PDF-Transkription (Sidebar).** Eingebettete PDFs erscheinen in derselben Sidebar wie Bilder. Den gewünschten Seitenbereich wählen (Default: alle Seiten), dann „Transkribieren" klicken — jede Seite wird über das gebündelte pdf.js gerendert und seitenweise transkribiert. Pro PDF entsteht eine Transkript-Notiz, der PDF-Embed wird ersetzt (genau wie bei Bildern). Limits: `pdfMaxPages` (konfigurierbar) und `pdfRenderScale` (Slider 1.0–4.0, mobil kleiner, OOM-Schutz); der Seitentrenner der zusammengeführten Notiz (`pdfPageSeparator`) ist konfigurierbar. Kein CDN — pdf.js ist vollständig offline gebündelt.
- **Eigenständige Datei als Quelle.** Ist die aktive Datei selbst eine PDF oder ein Bild — direkt in Obsidian geöffnet, nicht in eine Notiz eingebettet — zeigt die Sidebar sie als einzelnen Eintrag mit dem Label **„diese Datei"** an und behandelt sie als Transkriptions-Quelle. Der Seitenbereich ist bei PDFs wie gewohnt wählbar; Bilder zeigen eine einzelne Karte. Die Transkript-Notiz wird am **„Standard-Speicherort für neue Notizen"** (`app.fileManager.getNewFileParent`) angelegt, da es keine Quellnotiz gibt. Das Frontmatter enthält kein `source_note`-Feld; `source_pdf`/`source_image`, `created`, `transcribed_by` (bei PDFs auch `pages`) werden wie üblich geschrieben. Die Quelldatei wird nicht verändert. Idempotenz und Override gelten wie gewohnt.
- **Abgeschnittene Transkripte stehen in der Notiz, nicht nur auf dem Bildschirm.** Hört das Modell am Token-Limit auf (`finish_reason: "length"`), sagt das nicht mehr nur die Sidebar-Karte, sondern auch die geschriebene Notiz — über ein Frontmatter-Feld `truncated: true`. Der Schlüssel wird **nur bei `true`** geschrieben: seine Abwesenheit heißt „vollständig **oder** unbekannt", denn vor dieser Version geschriebene Notizen wissen nichts über ihre Vollständigkeit. Wird eine abgeschnittene Notiz erneut transkribiert und ist dann vollständig, verschwindet der Schlüssel wieder. Wie alle anderen Schlüssel ist er unter „Frontmatter-Mapping" umbenennbar.
- **Was gelesen wird, bleibt Text.** Ein Bild oder Diagramm aus dem Netz, das aus einem Bild oder PDF gelesen wird, steht in der Notiz als Text mit seiner Adresse. Beim Öffnen der Notiz lädt es deshalb nicht. Links bleiben Links. Enthält ein Bild oder PDF Programmcode mit Netzadressen, können Teile davon in der Notiz verändert dastehen, und eine Adresse kann fehlen. Eine Ausnahme für Code folgt. Was geprüft ist und wo, steht in [SECURITY.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/SECURITY.md) (englisch).

 Bereits transkribierte Quellen werden automatisch erkannt: Hat eine Notiz ein `source_pdf`- oder `source_image`-Frontmatter-Feld, das auf die Quelldatei auflöst, zeigt die Sidebar **„✓ Transkript vorhanden"** mit einem **„öffnen"**-Link statt erneut zu transkribieren. Solche Einträge sind zunächst abgewählt; die Zeilen-Checkbox erneut anhaken und transkribieren erzwingt eine neue Transkription (der Tooltip der Zeile lautet „erneut transkribieren überschreibt") — die bestehende Notiz wird überschrieben, das vollständige Frontmatter (bis auf `transcribed_by`/`pages`) bleibt erhalten. Das Überschreiben selbst läuft über das im Folgenden beschriebene Diff-Gate.
- **Änderungen prüfen vor dem Überschreiben.** Die einzige Operation, die vorhandenen Inhalt ersetzt — eine opt-in Neu-Transkription, die eine bestehende Transkript-Notiz überschreibt — öffnet vorher den Dialog **„Änderungen prüfen“**: eine Karte je geändertem Abschnitt mit Wortmarken, Vorgabe angenommen, mit Knöpfen zum Ablehnen und Kommentieren („Wort für Wort“ teilt einen Absatz). Der Übernehmen-Knopf schreibt nur das Angenommene. Bei Bildkarten schreibt **„Nicht schreiben, nachschärfen“** nichts und schickt Ablehnungen und Kommentare in die nächste Nachbesser-Runde der Karte (nicht bei PDF-Notizen, die aus mehreren Seiten bestehen). Wiederholungen in derselben Sitzung, die die eben geschriebene Notiz neu fassen, laufen ohne Rückfrage, außer nach einer Teilübernahme; verglichen wird der echte Inhalt der Notiz, eine Bearbeitung von Hand bringt den Dialog zurück. Ändert sich die Notiz, während der Dialog offen ist, wird nichts geschrieben.
- **Frühere Stände.** Bevor eine bestehende Notiz neu geschrieben wird (Neu-Transkription, Ersetzen einer Einbettung in der Quelle, Frontmatter-Migration), wird der vorherige Text im Plugin-Ordner auf diesem Gerät gesichert. Der Befehl **„Stände dieser Datei anzeigen“** und der Knopf **„Stände“** unten in der Seitenleiste zeigen sie und holen sie zurück; eine Frontmatter-Migration ist ein Lauf, der sich als Ganzes zurückholen lässt. Lässt sich der Stand nicht sichern, wird nicht geschrieben.
- **Ergebnisse überstehen einen Notizwechsel.** Solange ein Ergebnis nicht geschrieben ist, bleibt die Seitenleiste beim Notizwechsel auf der Notiz, zu der es gehört („Ziel festgehalten: … — Verwerfen zum Wechseln"), bis du schreibst oder „Verwerfen" klickst. Beim Schließen der Ansicht mit ungeschriebenen Ergebnissen fragt das Plugin, ob verworfen oder behalten wird; ein laufender Lauf läuft weiter. Nach einem Obsidian-Neustart ist es weg (die Quelle liegt ja vor → neu transkribieren).
- **Endpoint-Fallback-Liste.** Statt eines einzelnen Vision-Endpunkts nimmt das Plugin eine geordnete Liste entgegen. Bei jedem Resolve (Sidebar-Refresh oder nach einem fehlgeschlagenen Aufruf mit einem automatischen Retry) werden die Endpunkte der Reihe nach angepingt und der erste erreichbare genutzt. Der aktive Endpunkt ist im Settings-Tab markiert und wird in der Sidebar-Statuszeile als **„verbunden via \<Endpunkt\>"** angezeigt. Der Settings-Tab rendert ein dynamisches Feld pro Eintrag — ein leeres Abschlussfeld ist der „Neu hinzufügen"-Einstieg; ein Feld leeren und verlassen entfernt den Eintrag. Jedes Feld zeigt ein eigenes Erreichbarkeits-Icon (Kreis-Haken / Kreis-X / Ladekreis) plus barrierefreien Titeltext. Eine einzige gesyncte `data.json` funktioniert damit auf allen Geräten: `localhost:1234` zuerst (das Gerät mit LM Studio), dann eine LAN-IP als Fallback (z.B. erreichbar vom Handy via WireGuard). Jeder Eintrag kann seinen **eigenen API-Schlüssel** tragen (Passwortfeld neben der Adresse) — so stehen ein lokaler Server und ein gehosteter Anbieter in derselben Kette; ohne Schlüssel geht gar kein `Authorization`-Header raus. **Ein Schlüssel gehört zu dem Server, für den er auf diesem Gerät eingegeben wurde** (Schema, Host und Port): Wechselt die Adresse eines Eintrags auf einen anderen Server, geht er dorthin nicht hinaus, bis du ihn neu eingibst oder **„Hier auch verwenden“** drückst. **Die Schlüssel liegen im Schlüsselbund von Obsidian** (Einstellungen → Schlüsselbund), nicht in der `data.json`: ein Schlüssel aus einer älteren Version zieht beim ersten Auflösen der Endpunkte automatisch dorthin um, und eine gesyncte `data.json` trägt ihn nicht mehr — das Schlüsselfeld auf jedem Gerät prüfen. Migration ist automatisch: sowohl ein vorhandenes `visionEndpoint`-Feld als auch eine reine String-Liste werden still in die aktuelle Form überführt — kein manueller Eingriff nötig.

- **LLM Endpoint Manager.** Ist das Plugin **LLM Endpoint Manager** installiert, kommen die Endpunkte (samt Schlüsseln) stattdessen von ihm: Der Einstellungen-Tab bietet dann eine Endpunkt- und Modellwahl sowie einen Knopf, der deine lokalen Endpunkte in den Manager übernimmt; die lokale Liste bleibt als Rückfall erhalten, wenn der Manager aus ist. Meldet der Manager keinen Endpunkt, gibt es keinen Rückfall auf die lokale Liste. Ist der gewählte Endpunkt abgeschaltet, gelöscht oder ohne Schlüssel, geht nichts hinaus, und die Seitenleiste nennt den Grund; nur „Automatisch“ nimmt den ersten passenden. **Claude (Anthropic-API) ist ein Opt-in:** hat der Manager einen Claude-Eintrag, wählst du ihn in der Modellzeile selbst aus, dann gehen deine Bilder an Anthropic; „Automatisch“ nimmt ihn nie, auch wenn er vorn in der Liste des Managers steht.
- **Denkstufe.** Ein Dropdown neben der Modellauswahl (Gehirn-Icon, dann die Stufen des gewählten Modells: Aus / Niedrig / Mittel / Hoch, bei Claude bis Sehr hoch und Maximal) steuert, wie viel ein Hybrid-Modell nachdenkt — praktisch, wenn ein großes Reasoning-Modell sonst lange denkt, bevor du das Ergebnis bekommst. Die Wahl bleibt erhalten (Standard: aus). Modelle, die sich nicht abschalten lassen (z. B. gpt-oss/harmony, Gemma 4 in LM Studio), beginnen die Liste bei „Niedrig"; genau diese niedrigste Stufe wird gesendet.
- **Konfigurierbares Frontmatter-Mapping.** Alle Frontmatter-Schlüssel der erzeugten Notizen — plus der `type`-Wert selbst — lassen sich unter „Frontmatter-Mapping" in den Einstellungen an dein eigenes Vault-Schema anpassen (z. B. `kind` → `type`) — einheitlich für Transkript-, PDF- und Beschreibungs-Notizen. Beim späteren Ändern eines Keys wird eine **vaultweite Migration** der bestehenden Notizen angeboten — mit Diff-Vorschau pro Notiz und Drei-Wege-Bestätigung (migrieren & anwenden / ohne Migration anwenden / abbrechen).
- **Zweisprachige Oberfläche (Deutsch / English)** — alle nutzersichtbaren Texte folgen der Sprach-Einstellung von Obsidian; Englisch ist kanonisch, Deutsch wird automatisch geliefert. Die Sprache wird einmalig beim Laden des Plugins erkannt (zum Wechseln neu laden).
- **Command** „Bilder der aktiven Notiz transkribieren" (`transcribe-active-note`) — Batch-Transkription ohne Sidebar.
- **Command** „Seitenleiste öffnen“ (`open-sidebar`) — öffnet die Sidebar.
- **Command** „Bild unter dem Cursor transkribieren" (`transcribe-image-under-cursor`) — nur das Bild an der Schreibmarke.
- **An eine Crew übergeben** (Einstellung unter Speicherung) — eine neue Notiz kann an eine [Vault-Crews](https://github.com/johannes-kaindl/vault-crews)-Crew gehen, die sie ablegt oder weiterverarbeitet.
- **Command** „Denken umschalten" (`toggle-thinking`) — schaltet das Denken des Modells in der offenen Sidebar ohne Maus aus und an.
- **Editor-Kontextmenü** „Image → Markdown" (Icon `scan-text`) — nur das Bild unter dem Cursor. (PDFs werden über das Kontextmenü nicht unterstützt — Sidebar verwenden.)

Sichtbares Thinking: `reasoning_content` aus dem Stream plus inline `<think>`-Tags landen im Gedanken-Block. Das Reasoning ist ephemer und geht nie in die LLM-History ein.

## Voraussetzungen

- Obsidian 1.16.2+ (Desktop oder Mobile).
- Ein OpenAI-kompatibler Server mit einem **vision-fähigen** Modell, meist ein lokaler — z.B. [LM Studio](https://lmstudio.ai), [Ollama](https://ollama.com) oder ein MLX-Server. In den Einstellungen konfigurierbar; bei einem lokalen Server bleiben die Bilder auf dem Rechner, bei einem Server im Netz oder einem gehosteten Anbieter gehen sie dorthin.

## Installation

### Community-Plugins (empfohlen)

**Image to Markdown** in **Einstellungen → Community-Plugins → Durchsuchen** suchen, dann **Installieren** und **Aktivieren**.

### Manuell

`main.js`, `manifest.json` und `styles.css` aus dem [letzten Release](https://github.com/johannes-kaindl/image-to-markdown/releases) nach `<vault>/.obsidian/plugins/image-to-markdown/` legen, dann unter **Settings → Community plugins** aktivieren.

### From source

```bash
git clone https://git.jkaindl.de/jkaindl/image-to-markdown
cd image-to-markdown
npm install
npm run build   # → main.js
```

Danach `main.js`, `manifest.json` und `styles.css` nach `<vault>/.obsidian/plugins/image-to-markdown/` kopieren und Obsidian neu laden.

## Verwendung

1. Das Plugin auf den lokalen Vision-Server ausrichten (siehe [Konfiguration](#konfiguration) weiter unten) und sicherstellen, dass das Modell geladen ist.
2. Eine Notiz mit eingebetteten Bildern oder PDFs öffnen.
3. Auf das Ribbon-Icon **„Image → Markdown"** klicken (oder den Command **„Seitenleiste öffnen“** ausführen), um die Sidebar **„Bildtranskription"** zu öffnen. Die eingebetteten Bilder und PDFs erscheinen als vorausgewählte Checkbox-Liste; nicht unterstützte Formate sind deaktiviert.
4. Auf **„Transkribieren"** klicken. Die ausgewählten Bilder und PDF-Seiten laufen nacheinander, das Markdown streamt live ein. Bei Reasoning-Modellen den Gedanken-Block aufklappen, um dem Modell beim Denken zuzusehen; über den Kopier-Button das rohe Markdown übernehmen.
5. Mit **„Notiz anlegen"** das gewählte Ergebnis schreiben oder mit **„Anwenden"** alle fertigen Transkripte auf einmal. Jedes Bild und jede PDF wird zu einer Transkript-Notiz, und sein Embed in der Quellnotiz wird durch einen Embed der neuen Notiz ersetzt.

Lieber ohne Sidebar? Den Command **„Bilder der aktiven Notiz transkribieren"** ausführen, um die aktive Notiz im Batch zu transkribieren. Oder im Editor mit Rechtsklick auf ein Bild **„Image → Markdown"** wählen, um nur das Bild unter dem Cursor zu transkribieren.

### Konfiguration

Die Einstellungen beginnen mit einer Übersicht aus Unterseiten — **Erkennung**, **PDF**, **Frontmatter-Mapping**, **Ablage**, **Darstellung** und **Verbindung** — und einer Hilfe-Zeile oben.

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/settings.png" width="600" alt="Der Anfang der Einstellungen: Hilfe-Zeile, dann die Übersicht mit Sprüngen zu Recognition, PDF, Frontmatter mapping, Storage, Appearance und Connection">

| Einstellung | Default | Hinweis |
|---|---|---|
| **Endpunkte** | `["http://127.0.0.1:1234"]` | Geordnete Liste OpenAI-kompatibler Server, jede Zeile mit ihrem **Modell** (Vision-fähig, z.B. Qwen2-VL; Dropdown aus dem Endpunkt, Textfeld solange er offline ist) und API-Schlüssel (im Schlüsselbund von Obsidian; er geht nur an den Server, für den er eingegeben wurde). Das Plugin pingt sie der Reihe nach und nutzt den ersten erreichbaren; eine Zeile lässt sich mit „Diesen Endpunkt zuerst probieren“ nach vorn schieben. Default ist der Port von LM Studio (`:1234`); ein MLX-Server hört auf `:8080`. |
| **Vision-Prompt** | Markdown-Transkription (siehe unten) | Anweisung an das Vision-Modell, frei editierbar (Text-Area). |
| **PDF max. Seiten pro Lauf** | `25` | Schutzgrenze für die Zahl transkribierter PDF-Seiten pro Lauf — größere PDFs über den Seitenbereich einschränken. Harte Obergrenze 500. |
| **PDF-Render-Auflösung** | `2.0` | Render-Auflösung der PDF-Seiten vor der OCR (Slider 1.0–4.0, Schritt 0.5). Niedrig = schneller, weniger Speicher; hoch = schärfere Seitenbilder & bessere OCR bei kleinem Text (2.0 ≈ 144 dpi). Mobil auf 1.5 begrenzt (OOM-Schutz). |
| **PDF-Seitentrenner** | Obsidian-Kommentar `%% Seite N %%` | Wie Seiten in der zusammengeführten Transkript-Notiz getrennt werden. Fünf Optionen: Obsidian-Kommentar `%% Seite N %%` (im Lesemodus unsichtbar), Überschrift `## Seite N`, Trennlinie `---`, Seitenumbruch (HTML, für Export) oder keiner (nahtloser Text). |
| **Eingebetteten PDF-Text nutzen** | An | Hat eine born-digital PDF-Seite einen echten Text-Layer, wird ihr exakter Text ans Modell geschickt und nach Markdown formatiert, statt ein gerendertes Bild zu OCR'en — schneller und ohne OCR-Fehler. Scan-/Figuren-Seiten fallen aufs Vision-Modell zurück. |
| **Beschreibungs-Kategorien** | Eine eingebaute Liste, editierbar | Die feste Menge an Kategorien, die dem Modell im Beschreiben-Modus angeboten wird (ein Feld pro Kategorie, hinzufügen/entfernen wie bei der Endpoint-Liste). |
| **Frontmatter-Mapping** | Die Standard-Keys des Plugins | Jeden Frontmatter-Schlüssel der erzeugten Notizen — und den `type`-Wert — an dein eigenes Vault-Schema anpassen (z. B. `kind` → `type`), einheitlich für Transkript-, PDF- und Beschreibungs-Notizen. Beim späteren Ändern eines Keys wird eine **vaultweite Migration** der bestehenden Notizen angeboten (Diff-Vorschau pro Notiz + doppelte Bestätigung). |

**Live-Strom und CORS:** Die Antwort erscheint nur dann Wort für Wort, wenn der Server Anfragen aus Obsidian erlaubt (CORS). In LM Studio in den Server-Einstellungen **Enable CORS** einschalten, für Ollama `OLLAMA_ORIGINS=app://obsidian.md*` setzen. Ohne das funktioniert das Plugin trotzdem: Es holt die fertige Antwort am Stück.

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/frontmatter-mapping.png" width="820" alt="Der Einstellungs-Bereich „Frontmatter mapping“ mit je einem Textfeld pro Frontmatter-Schlüssel und den beiden kind-Werten">

Default-Prompt:

> Transkribiere den Text im Bild exakt nach Markdown. Erhalte die Struktur: Überschriften, Absätze, \*\*Hervorhebungen\*\*, Listen und Tabellen. Gib nur das Markdown aus, keine Kommentare.

**Endpoint-Tipp:** die Base-URL **ohne** abschließendes `/v1` eintragen — der Client hängt `/v1` selbst an (`normalizeEndpoint` strippt ein abschließendes `/v1`; beide Formen werden akzeptiert).

Die Seite **Verbindung** zeigt außerdem einen **Verbindungs-Status** mit „**Verbindung prüfen**" sowie eine **„Vision-Fähigkeit"**-Zeile mit „**Vision testen**"-Button, der aktiv prüft, ob das gewählte Modell wirklich Bilder lesen kann — Details im [Handbuch](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/manual/reference.md#vision-capability-detection).

Auf derselben Seite liegt die zugeklappte Gruppe **„Modell je Funktion“**: ein eigenes Modell zum Beschreiben von Bildern und eines für Seiten mit eingebettetem PDF-Text. Beim eingebetteten PDF-Text geht kein Bild mit, dort genügt ein Textmodell. Ein gewähltes Modell gilt an dem Endpunkt, an dem du es gewählt hast; an einem anderen nimmt die Funktion das Modell des Plugins. Ohne Wahl nimmt alles das Modell des Plugins.

## Command line

Das Plugin meldet Befehle am Command Line Interface von Obsidian an (dort in den allgemeinen Einstellungen einzuschalten; es gibt die Schnittstelle seit Obsidian 1.12.2, dieses Plugin braucht ohnehin 1.16.2). Aufruf: `obsidian <befehl>`, gegen die laufende Desktop-App, Antworten auf Englisch (ein Fehlertext vom Modellserver kommt in der Sprache der App). `vault=<Name>` steht **vor** dem Befehl: Ein Plugin-Befehl in einem Vault, der nicht der Standard-Vault ist, wird nur so erreicht, ohne antwortet das CLI `Error: Command … not found`. Für Skripte `format=json` anhängen und `ok` lesen: Der Exit-Code des CLI ist auch bei Fehlern 0 (`obsidian-shell run` macht daraus 20).

Alle Befehle **lesen nur**; Transkript- und Beschreibungs-Notizen entstehen in der Seitenleiste.

| Befehl | Parameter | Wirkung |
|---|---|---|
| `image-to-markdown:status` | | Nennt die Befehle und die Einstellungen, die ihr Verhalten bestimmen (keine Endpunkt-Adresse, kein Schlüssel) |
| `image-to-markdown:check-connection` | | Löst den Vision-Endpunkt neu auf, wie die Statuszeile der Seitenleiste, und sagt, ob einer antwortet |
| `image-to-markdown:extract-text` | `path=` oder `file=` (ein Bild: png, jpg, jpeg, webp, gif) | Liefert den Text, den das Vision-Modell im Bild liest |
| `image-to-markdown:describe-image` | `path=` oder `file=`; wahlweise `language=en\|de`, `length=short\|normal\|long`, `categories=a,b` | Liefert eine Beschreibung mit Kategorie und Schlagwörtern |
| `image-to-markdown:fm-migration-preview` | `field=<Eintrag der Frontmatter-Zuordnung>`, `key=<neuer Name>` | Listet die Notizen, die eine Änderung dieses Eintrags umschreiben würde, und die mit Schlüsselkonflikt |

Beispiele (JSON-Antworten auf die tragenden Felder gekürzt):

```text
$ obsidian image-to-markdown:extract-text file=receipt.png
Read 31 characters from pics/receipt.png; nothing was written.
TOTAL 42
thank you for shopping

$ obsidian image-to-markdown:describe-image path=pics/receipt.png format=json
{"ok":true,"effect":"none","data":{"image":"pics/receipt.png","text":"An invented receipt with a total.","category":"receipt","tags":["shop","total"],"model":"stand-in-vision"}, …}

$ obsidian image-to-markdown:check-connection format=json
{"ok":true,"effect":"none","data":{"reachable":true,"endpoint_source":"local","model":"stand-in-vision","backend":"unknown","reason":null}, …}

$ obsidian image-to-markdown:fm-migration-preview field=sourceImage key=origin
Changing sourceImage from "source_image" to "origin" would rewrite 1 note of the vault and skip 1 with a key conflict. Nothing was written.
rewrite: out/Ours.md
conflict: out/Clash.md

$ obsidian image-to-markdown:extract-text path=pics/receipt.png format=json
{"ok":false,"error":{"code":"refused","message":"no vision endpoint is reachable","hint":"Check the endpoint in the settings, or run image-to-markdown:check-connection."}, …}
```

- **Das Bild geht an den eingestellten Endpunkt**, wie aus der Seitenleiste.
- **Wartezeit:** `extract-text` und `describe-image` warten bis zu 240 Sekunden und können mit einem Fehler (`failed`) enden, wenn das Modell kalt ist, also erst geladen werden muss. `check-connection` gibt jedem Eintrag der Endpunkt-Liste 5 Sekunden für die Erreichbarkeitsprobe; darüber liegt dieselbe Frist von 240 Sekunden für den ganzen Befehl. Eine vom Server abgeschnittene Antwort ist nicht als solche markiert.
- **Abgelehnt:** `extract-text`, solange als **Text-Erkennungsweg** „Apple-Kurzbefehl“ eingestellt ist; beide Bildbefehle, wenn kein Endpunkt erreichbar ist. PDFs werden in der Seitenleiste transkribiert.
- **Frontmatter-Zuordnung:** Der Befehl ist eine Vorschau. Die Änderung selbst wird in den Einstellungen vorgenommen und dort Notiz für Notiz geprüft.

## Funktionsweise

- Für jedes ausgewählte Bild baut das Plugin einen multimodalen chat-completions-Request (das Bild im `content`-Array) an den konfigurierten OpenAI-kompatiblen Vision-Endpoint und streamt das Markdown zurück (SSE; `content` + `reasoning_content`).
- Es schreibt eine Transkript-Notiz pro Bild (gebündelt, read-once/write-once, keine Race) mit `transcribed_by`-Frontmatter (Modell aus `response.model`) und ersetzt den Bild-Embed in der Quellnotiz durch einen Embed der neuen Notiz. Nicht-destruktiv, idempotent.

Architektur- und Modul-Layout stehen in [docs/internal/architecture.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/internal/architecture.md).

## Unterstützte Formate

- **An das Modell gesendet:** PNG, JPG, JPEG, WebP, GIF und **SVG** (wird vorher zu einem Bild gerechnet; nicht mit dem Apple-Kurzbefehl).
- **Erkannt, aber übersprungen** (mit Notice): BMP, HEIC, HEIF. HEIC/HEIF ist iOS-Default und wird von Vision-Modellen abgelehnt → iOS auf „Maximal kompatibel" / „Most Compatible" stellen oder vorher konvertieren. Beim Überspringen erscheint eine Notice à la: `Format .heic nicht unterstützt (HEIC? iOS auf „Maximal kompatibel")`.

## Gotchas

- **Ein Schlüssel gehört zu seinem Server:** Wechselt die Adresse eines Eintrags auf einen anderen Server (auch durch Sync), zeigt die Zeile „Schlüssel gehört zu einem anderen Server“ und bietet „Hier auch verwenden“.
- **API-Schlüssel über http:** Ein Schlüssel geht nur über https, an dieses Gerät oder an einen Server, den du freigegeben hast: im LLM Endpoint Manager oder mit „Unverschlüsselt im Heimnetz erlauben“ in der eigenen Endpunktliste des Plugins. Ein Server im Heimnetz, der über http antwortet und einen Schlüssel braucht, scheitert sonst mit einem Zugriffsfehler.
- **`/v1`-Footgun:** ein Endpoint mit abschließendem `/v1` ergab früher `…/v1/v1/chat/completions`. LM Studio antwortet auf falsche Pfade mit HTTP 200 + Fehler-Body (kein echter Fehler) → `res.ok` true, Stream leer → still ein leeres Transkript. Behoben durch `normalizeEndpoint()` (strippt abschließendes `/v1` plus Slashes).
- **LM Studio ignoriert das `model`-Feld** im Request und nutzt das geladene Modell → das tatsächlich genutzte Modell wird aus `response.model` gelesen und landet im `transcribed_by`-Frontmatter der Transkript-Notiz.
- **Vision-Endpoint-Default ist `:1234` (LM Studio); ein MLX-Server hört auf `:8080`.** Nur eine Neuinstallation bekommt den Default, eine gespeicherte Liste bleibt unberührt.

## Dokumentation

Die Dokumentation ist englisch und nach [Diátaxis](https://diataxis.fr) gegliedert — Einstieg ist der [Doku-Index](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/README.md):

- **[Getting started](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/manual/tutorial.md)** — vom lokalen Vision-Server bis zur ersten Transkript-Notiz.
- **[Troubleshooting](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/troubleshooting.md)** — die genaue Meldung, ihre Ursache und die Abhilfe.
- Handbuch: [Übersicht](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/manual/index.md)
- Changelog: [CHANGELOG.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/CHANGELOG.md)

## Entwicklung

```bash
npm install
npm run dev     # esbuild watch
npm run build   # prod-Bundle → main.js
npm test        # vitest
```

Konventionen (Branch-Modell, Conventional Commits, Qualitäts-Gates vor Commit) stehen in [AGENTS.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/AGENTS.md).

Das kanonische Repository liegt auf [Forgejo](https://git.jkaindl.de/jkaindl/image-to-markdown); GitHub (`johannes-kaindl/image-to-markdown`) bekommt Branch und Tag nur bei einem Release.

## Sicherheit

Bilddaten (und bei PDFs mit Textebene der Seitentext) gehen an den Endpunkt, den du einträgst oder wählst: ein lokaler Server, einer im eigenen Netz oder ein gehosteter Anbieter. Es gibt keine Telemetrie. Ein Claude-Eintrag (Anthropic-API) des LLM Endpoint Managers wird nur genutzt, wenn du ihn von Hand wählst. Steht **Text-Erkennungsweg** auf „Apple-Kurzbefehl“, gibt die Bild-Transkription den Vault-Pfad des Bildes an deinen Kurzbefehl statt an einen Endpunkt.

Sicherheitslücken bitte **nicht** öffentlich als Issue melden, sondern per E-Mail an [code@jkaindl.de](mailto:code@jkaindl.de) (gerne PGP-verschlüsselt).

## Verwandtes

**[vault-rag](https://git.jkaindl.de/jkaindl/vault-rag)** — das Schwester-Plugin mit dem RAG-Kern (Related-Notes, semantische Suche, Chat). Image to Markdown wurde am 2026-06-21 aus vault-rag 0.2.0 ausgegliedert, weil Bild-Transkription kein RAG ist; geteilt wurde nur der SSE-Transport.

## Lizenz

- Code: [AGPL-3.0-or-later](https://github.com/johannes-kaindl/image-to-markdown/blob/main/LICENSE). Eine kommerzielle Dual-License ist auf Anfrage verfügbar, falls die AGPL-Copyleft nicht passt.
- Dokumentation/Text: [CC BY-SA 4.0](https://github.com/johannes-kaindl/image-to-markdown/blob/main/LICENSE-DOCS).

Copyright © 2026 Johannes Kaindl.
