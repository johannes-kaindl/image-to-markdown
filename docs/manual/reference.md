---
plugin: image-to-markdown
bereich: reference
summary: "Dry, exhaustive reference for Image to Markdown (plugin id image-to-markdown, minimum Obsidian 1.15.1, Desktop and Mobile)."
---

# Reference

Dry, exhaustive reference for **Image to Markdown** (plugin id `image-to-markdown`, minimum Obsidian 1.16.2, Desktop and Mobile). For the source-level architecture and module layout, see [architecture.md](../internal/architecture.md).

The plugin's user-facing strings follow Obsidian's display language: **English is canonical**, with a **German** translation. This reference quotes the English strings verbatim, with the German equivalent in parentheses where it helps. A small set of brand and control strings ("Image → Markdown", "Image transcription", "Stop") is intentionally left unlocalized. See [UI language & localization](#ui-language--localization) for how the language is detected and what is and is not translated.

## Commands

Registered under Obsidian's command palette (`Cmd/Ctrl-P`). The displayed command names follow Obsidian's display language — both variants are listed below.

| Command id | Name (EN) | Name (DE) | Behaviour |
| --- | --- | --- | --- |
| `transcribe-active-note` | "Transcribe images in the active note" | "Bilder der aktiven Notiz transkribieren" | Batch-transcribes every supported embedded image of the active note without opening the sidebar. PDFs are skipped here (a notice points to the sidebar). With no active note, shows a notice ("No active note." / "Keine aktive Notiz."). |
| `open-sidebar` | "Open sidebar" | "Seitenleiste öffnen" | Reveals the "Image transcription" sidebar view (creates it in the right leaf if not already open). |
| `file-versions` | "Versions of this file" | "Stände dieser Datei anzeigen" | Lists the earlier versions of the active file that the plugin saved before writing, compares them with today and restores one. A frontmatter migration appears as a run that can be restored as a whole. Not available without an active file. |
| `toggle-thinking` | "Toggle thinking" | "Denken umschalten" | Switches the thinking of the model in the open sidebar off and on; a notice names the new level. Without an open sidebar it says so and opens nothing. |

## Ribbon & context menu

| Element | Value | Notes |
| --- | --- | --- |
| Ribbon icon | `scan-text` | Activates the sidebar view. |
| Ribbon label | "Image → Markdown" | Tooltip on the ribbon icon. |
| Editor context menu item | "Image → Markdown" (icon `scan-text`) | Appears when the cursor is on a line containing an image embed. Transcribes only the image under the cursor (falls back to the first image on the line). |
| View title | "Image transcription" / "Bildtranskription" | Display text of the sidebar view. |
| View type | `image-to-markdown-view` | Internal Obsidian view-type identifier. |

The sidebar view lists every embedded image and PDF of the active note as a checkbox list. Supported images with no existing transcript are pre-selected; unsupported formats are disabled, and rows that already have a transcript are left **unchecked by default** (see [Re-transcribing & override](#re-transcribing--override)). A "Deselect all" / "Select all" ("Alle abwählen" / "Alle auswählen") toggle flips the whole supported set. The "Transcribe" ("Transkribieren") button, below the instruction field for an optional hint, puts the selection into a queue (states "waiting", "running", "done", "aborted", "failed") and streams the vision response live, one unit after another, with a thinking block for reasoning models and a copy button. While a run is in progress, "Stop" ("Abbrechen") ends the current unit and "Stop all" ("Alle abbrechen") the whole queue; "Retry failed" ("Fehlgeschlagene erneut") queues the failed ones again. Each finished result is a round with a rendered preview and a "Thoughts" ("Gedanken") block. With a result selected, the send button reads "Refine" ("Nachbessern") and the typed text is the change request; all rounds are listed under "Rounds" ("Runden"), and "Transcribe selection" ("Auswahl transkribieren") starts a new run for the ticked rows. At the bottom, "Create note" / "Update note" ("Notiz anlegen" / "Notiz aktualisieren") writes the selected round, "Apply" ("Anwenden") writes all finished results, "Versions" ("Stände") opens earlier versions and "Discard" ("Verwerfen") drops the results. While results are unwritten the sidebar stays on their note, and closing the view asks first. After a transcript note is written, the handled image drops out of the list on the next re-scan.

A row that already has a transcript shows a "✓ transcript exists" ("✓ Transkript vorhanden") marker with an "open" ("öffnen") link to that note, and a row tooltip "re-transcribing overwrites it" ("erneut transkribieren überschreibt").

Pure links (non-embed references) on images and PDFs — `[[x.pdf]]` or `[text](x.pdf)` **without** a leading `!` — are also recognised as sources and appear in the sidebar. Such rows are marked with a **"linked"** ("verlinkt") badge. When the transcript note is written for a linked source, the link in the source note is left untouched (unlike embeds, which are replaced by an embed of the transcript note).

### PDFs in the sidebar

PDFs embedded in a note are transcribed **page-by-page** via the sidebar and merged into **one transcript note per PDF**. Each PDF row carries a **page range** selector — a "Page" ("Seite") label, a numeric *from* input, a "to" ("bis") separator, and a numeric *to* input. The range defaults to the whole document, capped to the "PDF max. pages per run" setting (`{ from: 1, to: min(pageCount, pdfMaxPages) }`); the inputs are clamped to `1…pageCount`. The row title shows `name · N pages` ("… Seiten"). Each page is its own queue entry and result (label `name · page i/N` / "… Seite i/N"). The transcript note's title uses the localized PDF suffix "(PDF transcript)" ("(PDF-Transkript)"); how its pages are joined is controlled by [PDF page separator](#settings) and the render resolution by [PDF render scale](#settings). If the selected range exceeds the cap, transcription stops with the notice "PDF has {0} pages (limit {1}) — narrow the page range."

### Re-transcribing & override

Re-running is opt-in for content that already has a transcript. Because rows with an existing transcript start **unchecked**, a re-run skips them unless you check them back on. When you do, the existing transcript note is **overwritten in place** (no new file, the source note is not touched): the note's existing front matter is preserved and only `transcribed_by` (and, for PDFs, `pages`) plus the body are rewritten. So `source_image` / `source_pdf`, `source_note`, and `created` survive a re-transcription unchanged. Before the body is replaced, the dialog **"Review changes"** asks about every change (accept, reject, comment; **"Don't write, revise"** for image cards). The previous text of every existing note the plugin rewrites is saved first (`<config folder>/plugins/image-to-markdown/snapshots/`, on this device only); without that saved version nothing is written, and neither is a note that changed in the meantime.

## Settings

The settings tab opens with a help row and an overview of pages: "Recognition" ("Erkennung"), "PDF", "Frontmatter mapping", "Storage" ("Ablage"), "Appearance" ("Darstellung") and "Connection" ("Verbindung"). The prompt, text extraction path and categories are on "Recognition", the PDF settings on "PDF", the endpoints and request settings on "Connection".

| Name (verbatim) | Description | Default |
| --- | --- | --- |
| "Endpoints" ("Endpunkte") | Ordered list of OpenAI-compatible servers, each with an optional API key (password field beside the address; leave empty for local servers; the key is stored in Obsidian's keychain, not in `data.json`). The plugin pings them in priority order and uses the **first reachable** one. Each entry is a base URL with its own vision model. The settings tab renders a dynamic field per entry; an empty trailing field is the "add new" slot — blurring an empty field removes it from the list. Each field shows its own per-field reachability icon (circle-check / circle-x / loader, with accessible `title` text), and the currently **active** endpoint is marked. See also [Endpoint fallback resolution](#endpoint-fallback-resolution). | `[{"url": "http://127.0.0.1:1234"}]` |
| "Vision prompt" ("Vision-Prompt") | Text of the **"Default"** prompt preset (large free-text area). The shipped default is itself localized — see note below. Other presets are fixed and chosen via the sidebar preset picker (see the next row). | English: "Transcribe the text in the image exactly to Markdown. Preserve the structure: headings, paragraphs, \*\*emphasis\*\*, lists and tables. Output only the Markdown, no comments." German: "Transkribiere den Text im Bild exakt nach Markdown. Erhalte die Struktur: Überschriften, Absätze, \*\*Hervorhebungen\*\*, Listen und Tabellen. Gib nur das Markdown aus, keine Kommentare." |
| Prompt preset (sidebar dropdown) | Selects which prompt is sent. **Default** uses the editable "Vision prompt" above; the fixed built-ins are **Tables → Markdown**, **Handwriting**, **Math → LaTeX**, **Source code**, **Describe image**. Stored as `promptPreset` in `data.json`; the choice is sticky across runs and sessions. Not a settings-tab control — chosen in the "Image transcription" sidebar below the model row. | `default` |
| "PDF max. pages per run" ("PDF max. Seiten pro Lauf") | Safety cap — PDFs with more pages than this limit must be narrowed via the page range selector in the sidebar. | `25` |
| "PDF render scale" ("PDF-Render-Auflösung") | Controls the render resolution for PDF pages before they are sent to the vision model. Shown as a slider from `1.0` to `4.0` in steps of `0.5`. `2.0` ≈ 144 dpi; higher values produce sharper images but use more memory. On mobile the scale is automatically capped at `1.5` regardless of this setting. | `2.0` |
| "PDF page separator" ("PDF-Seitentrenner") | How pages are separated in the merged PDF transcript note. Dropdown with five options: "Obsidian comment %% Page N %% (hidden in reading view)" (`comment`), "Heading ## Page N" (`heading`), "Horizontal rule ---" (`rule`), "Page break (HTML, for export)" (`pagebreak`), "None (seamless text)" (`none`). | `comment` (the Obsidian comment `%% Page N %%`) |
| "Use embedded PDF text" ("Eingebetteten PDF-Text nutzen") | Toggle. When a PDF page has a real text layer (≥ 200 non-whitespace characters), its exact text is sent to the model as plain text (not a rendered image) to be formatted as Markdown — faster and without OCR errors. Pages below the threshold (scans, figures) fall back to rendering + the vision model per page. Stored as `pdfUseTextLayer`. | `true` (on) |
| "Text extraction path" ("Text-Erkennungsweg") | Dropdown: "Vision model" (the endpoint above) or "Apple Shortcut (on-device OCR)" — a Kurzbefehl run via `shortcuts://`, no LLM endpoint, no streaming, images only (no PDF in v1). Stored as `ocrMethod`. See [Use the Apple Shortcut OCR path](how-to.md#use-the-apple-shortcut-ocr-path-on-device-mobile-capable). | `vision` |
| "Shortcut name" ("Kurzbefehl-Name") | Exact name of the Shortcut that extracts text from an image. Stored as `ocrShortcutName`. | `Extract Text (Obsidian)` |
| "Shortcut timeout (ms)" ("Kurzbefehl-Timeout (ms)") | A deleted or hanging Shortcut never answers — this is the only defense. Stored as `ocrTimeoutMs`. | `30000` |

Notes:

- The default endpoint list contains `http://127.0.0.1:1234` (LM Studio). An MLX server listens on `:8080` — pointing at the wrong port is the most common misconfiguration. With the fallback list you can put both in order, then a LAN IP as fallback.
- An endpoint row without a model: the model actually used is read from `response.model`. LM Studio ignores the `model` field in the request and uses the loaded model, so the effective model name comes back in the response.

### Connection & model controls

Alongside the settings listed above, the tab shows:

- A **per-field reachability icon** next to each endpoint input (auto-pinged when the tab opens) — circle-check (reachable), circle-x (unreachable), or loader (checking) — plus accessible `title` text. The **active** endpoint (the first reachable one) is marked. A **"Test connection"** ("Verbindung prüfen") button re-runs the ping sequence. **"Try this endpoint first"** ("Diesen Endpunkt zuerst probieren") moves a row to the front of the list. The **sidebar** connection status now reads **"connected via \<endpoint\>"** ("verbunden via \<endpoint\>") to show which endpoint is currently in use.
- A **"Vision capability"** ("Vision-Fähigkeit") row for the selected model, plus a **"Test vision"** ("Vision testen") button — see [Vision capability detection](#vision-capability-detection).
- A **"Refresh models"** ("Modelle aktualisieren") icon button (`refresh-cw`) in the endpoint row — re-fetches `/v1/models` at any time. The **sidebar** has its own model row (dropdown, **"Reload models"** / "Modelle neu laden" icon, thinking level dropdown): it lists the models of the active endpoint plus **"Automatic"** ("Automatisch"), says how many models it found after a reload, and is locked while a run is in progress. A selected model that is no longer in the list stays selected and is marked "(saved)" ("(gespeichert)") — nothing swaps it for another one by itself. A warning sign beside the dropdown says when the endpoint does not answer. After every transcription run the sidebar performs an automatic post-sync: if `response.model` differs from the current selection, the selection is updated and a notice naming the new model ("Model changed to …" / "Modell gewechselt zu …") is shown in the status line.

## Vision capability detection

The "Vision capability" row reports one of three states for the selected model (labels shown in English, with the German equivalent in parentheses):

| Display | Confidence | Meaning |
| --- | --- | --- |
| 👁 "Vision" | confirmed | Server metadata or an active test confirmed vision. |
| "Vision (unconfirmed)" ("Vision (unbestätigt)") | likely | The model name looks vision-capable, but it is unconfirmed. |
| "No vision" ("Keine Vision") | no | No vision signal found. |

It is computed passively from two sources, taking the stronger signal: a **name heuristic** (e.g. `llava`, `*-vl`, `pixtral`, `glm-4v`, `gemma3` ≥ 4B) and a **metadata probe** of the endpoint (Ollama `/api/show`, LM Studio `/api/v1/models` / `/api/v0/models`).

The **"Test vision"** button confirms vision **actively**: it sends a small generated image containing a known token to the model and checks whether the reply contains that token. On success the model is marked `confirmed` for the rest of the settings session. This is the reliable check when an endpoint exposes no capability metadata (a plain `/v1` server).

## Endpoint fallback resolution

The plugin accepts an ordered list of Vision endpoints (`visionEndpoints`) instead of a single one. On each resolve it pings the endpoints in list order and uses the **first reachable** one:

- **When is resolution triggered?** On sidebar open/refresh and after a failed transcription call (one automatic retry).
- **Active endpoint:** the resolved local endpoint is remembered until the list, the model or a refresh changes it (the connection re-resolves by itself after every edit). With the LLM Endpoint Manager installed nothing is remembered: each call asks the manager again, because it can be switched off at any time. A saved endpoint/model choice only applies with the manager. If the chosen endpoint is switched off, deleted or has no key, nothing is sent and the status line names the reason; no other endpoint steps in for it. While the sidebar is open, the connection status line shows **"connected via \<endpoint\>"** ("verbunden via \<endpoint\>").
- **All offline:** if no endpoint responds, the plugin reports offline and uses the first entry in the list as a placeholder for display.
- **Single endpoint:** a list with one entry behaves identically to the old single-endpoint mode.
- **Per-endpoint API key:** each entry has a base URL and an optional key, entered in a password field beside the address. The key is kept in Obsidian's keychain (Settings → Keychain); `data.json` stores only the row's `id` and `secretId`. A plain-text `apiKey` from an older version moves into the keychain the first time the endpoints are resolved, and `data.json` no longer contains it. When set, every request to that endpoint — transcription, streaming, ping, model list and the vision-capability probe — carries an `Authorization: Bearer …` header. When unset, no such header is sent at all, which is what local servers expect. A key belongs to the server it was entered for on this device (scheme, host and port): after the address changes to another server, the row shows "Key belongs to another server" ("Schlüssel gehört zu einem anderen Server"), the key is not sent, and "Use it here too" ("Hier auch verwenden") allows it for the new address. Another path does not count as another server. This is what lets a local server and a hosted provider share one fallback chain: the key belongs to the endpoint, not to the plugin.
- **Migration:** older `data.json` shapes are carried over on load — both an existing `visionEndpoint` (singular) key and a plain string list `visionEndpoints: ["http://…"]` become `[{ "url": "http://…" }]`. No manual action needed; the old singular key may linger inert in `data.json`, it is not deleted.

## Endpoint normalization

The client appends `/v1/...` to the configured endpoint itself. To stay robust against a trailing `/v1` in the input, the endpoint is normalized before use:

- Trailing slashes are stripped.
- A single trailing `/v1` is stripped.
- Both forms are therefore accepted: `http://host:1234` and `http://host:1234/v1` resolve to the same base.

Footgun: without normalization, an endpoint ending in `/v1` produced `…/v1/v1/chat/completions`. LM Studio answers wrong paths with HTTP 200 and an error body (not a real error), so the response is "ok", the stream is empty, and the transcript silently comes back blank. Normalization removes the trailing `/v1` (and slashes) to prevent this.

## Supported image formats

Ground truth from the embed scanner.

| Category | Extensions | Behaviour |
| --- | --- | --- |
| Sent to the model | `png`, `jpg`, `jpeg`, `webp`, `gif` | Transcribed. |
| Recognized but skipped | `bmp`, `heic`, `heif` | Detected as image embeds but skipped, with a notice. |

HEIC/HEIF is the iOS default and is rejected by vision models. Set iOS to "Most Compatible" ("Maximal kompatibel"), or convert the images beforehand. On skip, a localized notice appears, e.g. `Format .heic not supported (HEIC? Set iOS to "Most Compatible")` / `Format .heic nicht unterstützt (HEIC? iOS auf „Maximal kompatibel")`.

## Transcript note

For every transcribed image (or PDF), the plugin writes exactly one transcript note (bundled, read-once / write-once, no race). The note carries front matter:

| Front-matter key | Value |
| --- | --- |
| `source_image` | (Image transcripts only) Wikilink to the transcribed image, e.g. `"[[scan.png]]"`. This link is the basis of idempotency — see [Idempotency & the backlink index](#idempotency--the-backlink-index). |
| `source_pdf` | (PDF transcripts only) Wikilink to the transcribed PDF, e.g. `"[[doc.pdf]]"`. Same role as `source_image`. |
| `source_note` | Wikilink to the source note the embed lived in. **Omitted** when the active file itself is the source (standalone file — no surrounding note). |
| `created` | The creation date (`YYYY-MM-DD`). |
| `transcribed_by` | The model name read from `response.model`. |
| `pages` | (PDF transcripts only) The transcribed page range, e.g. `"1-12"`. |

Behaviour:

- One transcript note per image (one per PDF). Re-running produces no duplicates (idempotent).
- For **embeds** (`![[x]]`): the image/PDF embed in the source note is replaced by an embed of the new transcript note. The original text is never overwritten (non-destructive). Because the embed is replaced, the handled image no longer appears in the sidebar list on the next scan.
- For **pure links** (`[[x]]` / `[text](x)`, shown with the "linked" badge in the sidebar): the transcript note is written, but the link in the source note is **left unchanged**. The source note is not modified.
- For **standalone files** (the active file *is itself* a PDF or image): the transcript note is placed at Obsidian's **"Default location for new notes"** (via `app.fileManager.getNewFileParent`). The source file is never modified. The frontmatter omits `source_note` (there is no source note).

### Idempotency & the backlink index

Existing transcripts are detected before a re-run so they are not duplicated. Detection does **not** rely on the body embed alone: the plugin walks Obsidian's backlink index (`metadataCache.resolvedLinks`) for notes that link to the source, and then keeps only those whose `source_pdf` / `source_image` **front-matter** link resolves back to that source. A plain body embed that happens to point at the source is intentionally **not** enough — the front-matter filter is load-bearing, so an unrelated note that merely embeds the image is never mistaken for its transcript. A matched transcript is what the sidebar surfaces as "✓ transcript exists" with the "open" link, and what an opt-in re-transcription overwrites in place.

## UI language & localization

The plugin's interface is bilingual. **English is the canonical language; German is the translation.** Strings are not tied to the operating-system locale but to **Obsidian's own display language**.

### Language detection

- The display language is read from Obsidian via `getLanguage()` (available in Obsidian 1.8 and newer). On older versions the plugin falls back to `moment.locale()`.
- A locale starting with `de` selects German; every other value selects English.
- Detection happens **once, when the plugin loads**. Changing Obsidian's language afterwards does **not** retranslate a running session — **reload the plugin (or restart Obsidian) to switch languages.**

### What is localized

- **Settings** — the tab body labels and descriptions ("Vision endpoint", "Vision prompt", "Test connection", "Vision capability", "Test vision", "Load models") and the capability states.
- **Buttons** — the sidebar controls "Transcribe", "Create note", "Apply".
- **Notices** — status and error messages, including the unsupported-format notice and "No active note." ("Keine aktive Notiz.").
- **View** — the in-view prompts and helper text of the sidebar.
- **Commands** — the displayed command names (see [Commands](#commands)).
- **Default Vision prompt** — the shipped default instruction is localized (EN/DE), so a new user sees a sensible instruction in their own language out of the box.

### What is not localized

- **Brand and control strings**: the plugin name "Image → Markdown", the sidebar view title "Image transcription", and the in-progress "Stop" label stay fixed in every language.
- **Transcript front matter**: the keys (`source_image` / `source_pdf`, `source_note`, `created`, `transcribed_by`, `pages`) and their values are data, not UI, and are written verbatim regardless of language.

---

For the architecture and module layout, see [architecture.md](../internal/architecture.md); for the contribution conventions, see [AGENTS.md](../../AGENTS.md). Licensing: code under [AGPL-3.0-or-later](../../LICENSE), documentation under [CC BY-SA 4.0](../../LICENSE-DOCS).
