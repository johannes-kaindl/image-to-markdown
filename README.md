# Image to Markdown

> 🇬🇧 English · [🇩🇪 Deutsch](https://github.com/johannes-kaindl/image-to-markdown/blob/main/README.de.md)

**Transcribe images and PDFs in a note to Markdown with a vision LLM you choose — local by default, non-destructive, streaming live into the sidebar.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/image-to-markdown/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/image-to-markdown/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/image-to-markdown?label=release)](https://github.com/johannes-kaindl/image-to-markdown/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20desktop%20%26%20mobile-7c3aed)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/hero-clip.webp" width="800" alt="A note with a picture next to the “Image transcription” sidebar: a click on “Transcribe” reads the picture, the preview shows a heading and a list, and a click on “Create note” puts that text into the note"></p>

Waiting time stretched: the model answered in 0.5 s (`qwen/qwen4-35b-a3b` in LM Studio on a Mac, already loaded); the clip shows it over about 2 s.

## Features

- Transcribes **images and PDFs** embedded in a note via any OpenAI-compatible vision model (local by default)
- **Describe mode** — a "Describe" switch next to "Transcribe" generates a description instead of a transcript, ideal for text-sparse images (photos, diagrams, whiteboards) so you can find them again through search; non-destructive, shows image + description together with an editable category (from a configurable taxonomy) and free tags; a transcript and a description for the same image coexist independently
- **Refine with feedback** — type what should change ("this table as GFM", "wrong heading level") and the model rewrites the transcript; every round stays in the “Rounds” list, you pick which one to write; works after the note has already been written too (goes through the diff gate below)
- **Streaming live** into a sidebar — watch the Markdown appear as the model generates
- **PDF page ranges** — pick which pages to transcribe; pdf.js is bundled, nothing is fetched from a CDN
- **Born-digital PDFs** — pages with a real text layer are sent to the model as exact text (not an image) to format as Markdown: faster and without OCR errors; scanned/figure pages fall back to the vision model. Toggle in settings
- **Idempotent** — one transcript note per source, no duplicates; re-transcribe is opt-in
- **Review changes before overwriting** — the one operation that replaces existing text (an opt-in re-transcribe) opens a review dialog first, with one card per change that you accept, reject or comment; the previous version is saved and can be brought back under “Versions of this file”
- **Results survive note switches** — while a result is not written yet, the sidebar stays on its note until you write or discard it; “Discard” clears it explicitly, and closing the view asks first
- **Bilingual** — Obsidian's language setting (English / Deutsch) drives the UI automatically
- **Non-destructive** — in your source note only the image or PDF embed is replaced; the image and PDF files stay untouched
- **Standalone files** — open a PDF or image directly in Obsidian and the sidebar treats *that file* as the source, no surrounding note required
- **Prompt presets** — a sidebar picker next to the model: a "Default" preset (your editable prompt) plus fixed modes for tables → Markdown, handwriting, math → LaTeX, source code and diagrams → Mermaid (the answer is checked and retried until it parses; an invalid diagram is never written by itself); the choice is sticky. With a local vision model the prompt is the main quality lever. (Need an image description instead? Use Describe mode above.)
- **Request history** — on by default with 50 entries: earlier requests and their results are kept as files in a vault folder and reopen with “Request history”. Set the number of entries to 0 in the settings to switch it off.
- **Endpoint fallback list** — configure an ordered list of Vision endpoints, each with an optional API key and its **model** (the vision-capable one, e.g. Qwen2-VL; a dropdown filled from the endpoint, a text field while it is offline) (kept in Obsidian's keychain, not in `data.json`); the plugin pings them in order and uses the first reachable one automatically, so a single synced config works across devices, networks and hosted providers
- **Thinking level** — a dropdown next to the model picker sets how much a hybrid model reasons, to skip the wait; sticky, **off by default** for new installs (existing settings are kept); models that can't be turned off start the list at "Low" and send that lowest level. Details and per-model sampling values live under **Settings → Connection**, section "Request"
- **Configurable frontmatter mapping** — every frontmatter key written into generated notes (and the `type` value) can be remapped to your own vault schema, consistently across transcript, PDF and description notes

### Screenshots

**A finished run in the sidebar** — the rendered result with the model's thoughts and the buttons that write it:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/sidebar-streaming.png" width="820" alt="The sidebar after a run: a done queue entry, the preview of round 1 with a heading, a bullet list and a table, a collapsed “Thoughts” block, and the buttons “Create note”, “Apply”, “Versions” and “Discard”">

**PDFs** — pick a page range, then watch the pages run one after another:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/pdf-sidebar.png" width="820" alt="Sidebar row for an embedded PDF with a “Page 1 to 3” range picker">

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/pdf-streaming.png" width="820" alt="A PDF run: page 1 done, page 2 running, page 3 waiting, with “Stop” and “Stop all”, the thinking block and the streaming Markdown">

**Describe mode** — for images that carry no text worth transcribing:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/describe-mode.png" width="820" alt="Describe mode active: the generated description of a diagram with editable category and tags and a “Save description” button">

**Refine with feedback** — talk the transcript into shape without starting over:

<a href="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/refine.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/thumbs/refine.png" width="380" alt="The sidebar after one refine round: the preview of round 2 with numbered steps, the “Rounds” list with both rounds and the feedback, and the write buttons"></a> <sub>Click the preview for the full-resolution screenshot.</sub>

**Review before overwriting** — an existing transcript is only changed after you have seen each change:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/review-changes.png" width="560" alt="The “Review changes” dialog with two proposed changes, the first accepted and the second rejected, and the button “Apply 1 of 2”">

**Idempotent** — an already-transcribed source is marked instead of silently duplicated:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/exists-open.png" width="500" alt="Sidebar row reading “✓ transcript exists” with an “open” link and an unticked checkbox">

**Thinking toggle** — skip a big reasoning model's wait when you don't need it:

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/thinking-toggle.png" width="450" alt="The sidebar model row with the model dropdown, the thinking level dropdown and the reload button">

### In detail

Image to Markdown turns the embedded images and PDFs of an Obsidian note — scans, screenshots, photographed pages — into editable Markdown using an OpenAI-compatible vision model. Your images go to the endpoint you choose: on your own machine (the default), in your network, or a hosted provider. The text of your source note is not rewritten: each image or PDF gets its own transcript note, and the original embed is simply replaced by an embed of that new note.

- **Sidebar view.** A ribbon icon (`scan-text`, label "Image → Markdown") opens the "Image transcription" view. It lists every embedded image of the active note as a checkbox list — all preselected, with unsupported formats disabled. **"Transcribe"** puts the selected images into a queue and streams the vision model's answer **live**, one image after another; **"Stop"** ends the current one, **"Stop all"** the whole queue, and failed entries can be retried (**"Retry failed"**). Each finished result is a round with a rendered preview, a collapsible **"Thoughts"** block and copy buttons. Below it, **"Create note"** (or **"Update note"**) writes the selected round, **"Apply"** writes every finished result, **"Versions"** shows earlier versions of the note and **"Discard"** drops the results. A free-text field takes an additional hint for the run. After a transcript is written, the handled image drops out of the list on the next scan.
- **Describe mode.** A switch above the file list — **"Transcribe"** / **"Describe"** — changes what a run does: instead of pulling text out of an image, **"Describe"** generates a description, ideal for text-sparse images (photos, diagrams, whiteboards) so you can find them again through search even though they contain no text. The result is non-destructive and comes with an editable **Category** (drawn from a configurable taxonomy, offered as a datalist) and free-form **Tags** — both editable before you click **"Save description"**. A transcript and a description for the same image coexist independently.
- **Refine with feedback.** With a result selected, type prose feedback into the instruction field — "this table as GFM", "wrong heading level" — and press **"Refine"**: the model rewrites the whole document as a new round (the model sees the original plus the rounds the selected one builds on — pick an earlier round and refine, and later rounds you stepped back from are not sent). The **"Rounds"** list holds every version, so you can pick which one to write. Text-only (no image re-grounding), fully in-session, and — once a note has already been written — re-writing goes through the same diff gate described below.
- **PDF transcription (sidebar).** Embedded PDFs appear in the same sidebar alongside images. Select the page range you want (default: all pages), then click **"Transcribe"** — each page is rendered via the bundled pdf.js and transcribed page-by-page. One transcript note is created per PDF and the PDF embed is replaced, exactly like an image. Page limits (`pdfMaxPages`) and a mobile-friendly render scale (`pdfRenderScale`, a 1.0–4.0 slider) keep memory usage in check, and the page separator in the merged note (`pdfPageSeparator`) is configurable. No external CDN — pdf.js is bundled fully offline.
- **Standalone file as source.** When the active file *is itself* a PDF or image — opened directly in Obsidian, not embedded in a note — the sidebar lists it as a single entry labelled **"this file"** and treats it as the transcription source. The page-range picker works as usual for PDFs; images show a single card. The transcript note is placed at Obsidian's **"Default location for new notes"** (via `app.fileManager.getNewFileParent`) because there is no source note to sit next to. The frontmatter contains no `source_note` field; `source_pdf`/`source_image`, `created`, `transcribed_by` (and `pages` for PDFs) are still written. The source file is never modified. Idempotency and override apply as usual.
- **Truncation is recorded in the note, not just on screen.** When the model stops at its token limit (`finish_reason: "length"`), the sidebar card says so — and the written note now says so too, via a `truncated: true` frontmatter field. The key is written **only when true**: its absence means "complete **or** unknown", because notes written before this version know nothing about their own completeness. Re-transcribing a truncated note removes the key again once the new version is complete. Like every other key, it can be remapped under "Frontmatter mapping".
- **What is read stays text.** A picture or a diagram from the web that is read from an image or PDF stands in the note as text with its address, so opening the note does not load it. Links stay links. When an image or a PDF contains program code with web addresses, parts of that code can stand changed in the note, and an address can be missing. An exception for code follows. What was checked, and where: [SECURITY.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/SECURITY.md).

- **Backlink-based idempotency.** Already-transcribed sources are detected automatically via the vault's backlink index: if a note already carries a `source_pdf` or `source_image` frontmatter field that resolves to the source file, the sidebar shows **"✓ transcript exists"** with an **"open"** link for that entry instead of re-transcribing. Such entries start unchecked; re-tick the row's checkbox and transcribe to force a new transcription (the row's tooltip reads "re-transcribing overwrites it") — the existing note is overwritten while its full frontmatter (except `transcribed_by`/`pages`) is preserved. Overwriting itself goes through the diff-confirm step described next.
- **Review changes before overwriting.** The one operation that replaces existing content — an opt-in re-transcribe that overwrites an already-existing transcript note — opens the dialog **"Review changes"** first: one card per changed block with word-level marks, each accepted by default, with buttons to reject or comment it (“word by word” splits a paragraph). The apply button writes only what you accepted. For image cards, **"Don't write, revise"** writes nothing and sends your rejections and comments into the next refine round of that card (not offered for PDF notes, which are assembled from several pages). Retries within the same session that overwrite the note the plugin just wrote run without asking, except after a partial apply; the check compares the actual note content, so a manual edit between two writes brings the dialog back. If the note changes while the dialog is open, nothing is written.
- **Earlier versions.** Before any existing note is rewritten (re-transcribe, replacing an embed in the source note, frontmatter migration) the previous text is saved in the plugin folder on this device. The command **"Versions of this file"** and the button **"Versions"** at the bottom of the sidebar show them and restore one; a frontmatter migration is one run that can be restored as a whole. If the previous version cannot be saved, the note is not written.
- **Results survive note switches.** While a result is not written yet, the sidebar stays on the note it belongs to when you switch to another one ("Target kept: … — discard to switch"), until you write or **"Discard"** it. Closing the view with unwritten results asks whether to discard or keep them; a run in progress continues in the background. Gone after an Obsidian restart (the source file is still there, so re-transcribing is one click away).
- **Endpoint fallback list.** Instead of a single Vision endpoint, the plugin accepts an ordered list. On each resolve (sidebar refresh, or after a failed call with one automatic retry) it pings the endpoints in order and picks the first reachable one. The active endpoint is marked in the settings and shown in the sidebar status line as **"connected via \<endpoint\>"**. The settings tab renders a dynamic field per entry — an empty trailing field acts as "add new"; clearing a field and leaving it removes the entry. Each field shows its own reachability icon (circle-check / circle-x / loader) plus accessible title text. A single synced `data.json` therefore works on all your devices: put `localhost:1234` first (the machine running LM Studio), then a LAN IP as fallback (reachable from phone/tablet via WireGuard). Each entry can carry its **own API key** (a password field next to the address), so a local server and a hosted provider can sit in the same chain; without a key no `Authorization` header is sent at all. **A key belongs to the server it was entered for** on this device (scheme, host and port): if the address of an entry changes to another server, the key is not sent there until you enter it again or press **"Use it here too"**. **Keys live in Obsidian's keychain** (Settings → Keychain), not in `data.json`: a key from an older version moves there automatically the first time the endpoints are resolved, and a synced `data.json` no longer carries it — check the key field on each device. Migration is automatic: both an existing `visionEndpoint` key and a plain string list in `data.json` are silently promoted to the current form — no manual action needed.

- **LLM Endpoint Manager.** If the **LLM Endpoint Manager** plugin is installed, the endpoints (and their keys) come from it instead: the settings tab then offers an endpoint and model choice and a button to copy your local endpoints into the manager, and your local list stays as a fallback for when the manager is off. If the manager reports no endpoint, there is no fallback to the local list. If the endpoint you chose is switched off, deleted or has no key, nothing is sent and the sidebar says why; only "Automatic" takes the first usable one. **Claude (Anthropic API) is an opt-in:** if the manager has a Claude entry, pick it in the model row to send your images to Anthropic; "Automatic" never picks it, even when it is first in the manager's list.
- **Thinking level.** A dropdown next to the model picker (brain icon, then the levels of the chosen model: **Off / Low / Medium / High**, for Claude up to **Very high** and **Max**) sets how much a hybrid model thinks — handy when a big reasoning model would otherwise think for a long time before you get a result. The choice is sticky (default: off; existing installs keep their previous choice). Where "off" isn't possible (e.g. gpt-oss/harmony, Gemma 4 in LM Studio) the list starts at **Low**, and the plugin sends that lowest level; a Claude model with a stored "off" gets the model's own default level. Models the plugin cannot place show no level dropdown unless the server is LM Studio or Open WebUI (then the generic four levels). The model's full name is in the dropdown's tooltip.
- **Configurable frontmatter mapping.** Every frontmatter key written into generated notes — plus the `type` value itself — can be remapped to your own vault's schema under **"Frontmatter mapping"** in settings (e.g. `kind` → `type`), consistently across transcript, PDF and description notes. Changing a key later offers to **migrate existing notes vault-wide** — a per-note diff preview with a three-way confirm (migrate & apply / apply without migrating / cancel).
- **Bilingual UI (English / Deutsch)** — every user-facing string follows Obsidian's language setting; English is canonical, German is provided automatically. The language is detected once when the plugin loads (reload to switch).
- **Command "Transcribe images in the active note"** (id `transcribe-active-note`) — batch transcription without opening the sidebar.
- **Command "Open sidebar"** (id `open-sidebar`) — opens the sidebar view.
- **Command "Transcribe image under cursor"** (id `transcribe-image-under-cursor`) — transcribes only the image at the cursor.
- **Hand over to a crew** (setting under Storage) — a new note can be passed to a [Vault Crews](https://github.com/johannes-kaindl/vault-crews) crew, which files or processes it.
- **Command "Toggle thinking"** (id `toggle-thinking`) — switches the thinking of the model in the open sidebar off and on without the mouse.
- **Command "Versions of this file"** (id `file-versions`) — earlier versions of the active file that this plugin saved before writing.
- **Editor context-menu entry "Image → Markdown"** (icon `scan-text`) — transcribes only the image under the cursor. (PDFs are not supported via context menu — use the sidebar.)

Reasoning models that emit `reasoning_content` in the stream, or inline `<think>` tags, get their thoughts collected into the expandable thinking block. Reasoning is ephemeral — it is shown to you but **never** added to the LLM history.

## Requirements

- **Obsidian 1.16.2+** (desktop or mobile).
- **An OpenAI-compatible server running a vision-capable model**, usually a local one (e.g. [LM Studio](https://lmstudio.ai)). New to local LLMs? The **[local LLM setup guide](https://jkaindl.de/uplink/llm-setup/)** walks you through server, model and mobile access end to end. The endpoint and model are configured in the plugin settings. With a local server your images stay on your machine; with a server in your network or a hosted provider they are sent there.

## Install

### Community plugins (recommended)

Search for **Image to Markdown** in **Settings → Community plugins → Browse**, then click **Install** and **Enable**.

### Manual

Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/johannes-kaindl/image-to-markdown/releases) and place them in `<vault>/.obsidian/plugins/image-to-markdown/`, then enable the plugin under **Settings → Community plugins**.

### From source

```bash
git clone https://git.jkaindl.de/jkaindl/image-to-markdown
cd image-to-markdown
npm install
npm run build   # produces main.js
```

Then copy `main.js`, `manifest.json`, and `styles.css` into `<vault>/.obsidian/plugins/image-to-markdown/` and reload Obsidian.

## Usage

1. Point the plugin at your local vision server (see [Configuration](#configuration) below) and make sure the model is loaded.
2. Open a note that contains embedded images or PDFs.
3. Click the ribbon icon **"Image → Markdown"** (or run the command **"Open sidebar"**) to open the **"Image transcription"** sidebar. The embedded images and PDFs appear as a preselected checkbox list; unsupported formats are disabled.
4. Click **"Transcribe"**. The selected images and PDF pages run one after another and the Markdown streams in live. For reasoning models, expand the thinking block to watch the model reason; use the copy button to grab the raw Markdown.
5. Click **"Create note"** to write the selected result, or **"Apply"** to write every finished transcript at once. Each image or PDF becomes one transcript note, and its embed in the source note is replaced by an embed of the new note.

Prefer to skip the sidebar? Run the command **"Transcribe images in the active note"** to batch-transcribe the active note. Or right-click an image in the editor and choose **"Image → Markdown"** to transcribe only the image under the cursor.

### Configuration

Open **Settings → Community plugins → Image to Markdown**. The settings start with an overview of pages — **Recognition**, **PDF**, **Frontmatter mapping**, **Storage**, **Appearance** and **Connection** — and a help row on top.

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/settings.png" width="600" alt="The top of the settings: a help row, then the overview that jumps to Recognition, PDF, Frontmatter mapping, Storage, Appearance and Connection">

| Setting | What it does | Default |
|---|---|---|
| **Endpoints** | Ordered list of OpenAI-compatible servers, each with an optional API key (stored in Obsidian's keychain and sent only to the server it was entered for). The plugin pings them in order and uses the first reachable one; a row can be moved to the front with **"Try this endpoint first"**. | `[{"url": "http://127.0.0.1:1234"}]` (LM Studio's port; an MLX server listens on `:8080`) |
| **Vision prompt** | The instruction sent to the vision model; freely editable text area. The shipped default is localized (English or German, following Obsidian). | "Transcribe the text in the image exactly to Markdown. Preserve the structure: headings, paragraphs, **emphasis**, lists and tables. Output only the Markdown, no comments." |
| **PDF max. pages per run** | Safety cap on the number of transcribed PDF pages per run — larger PDFs must be narrowed via the page range. Hard-capped at 500. | `25` |
| **PDF render scale** | Render resolution of PDF pages before OCR (1.0–4.0 slider, step 0.5). Low = faster, less memory; high = sharper page images & better OCR on small text (2.0 ≈ 144 dpi). On mobile it is clamped to 1.5 to protect against OOM. | `2.0` |
| **PDF page separator** | How pages are separated in the merged transcript note. Five options: Obsidian comment `%% Page N %%` (hidden in reading view), heading `## Page N`, horizontal rule `---`, page break (HTML, for export), or none (seamless text). | Obsidian comment `%% Page N %%` |
| **Use embedded PDF text** | For born-digital PDF pages with a real text layer, send the exact text to the model to format as Markdown instead of OCR-ing a rendered image — faster and without OCR errors. Scan/figure pages fall back to the vision model. | On |
| **Description categories** | The fixed set of categories offered to the model in Describe mode (one per field, add/remove like the endpoint list). | A built-in list in the interface language of the time you installed (Photo, Diagram, Screenshot, Handwriting, Whiteboard, Table, Other), editable; a saved list is never rewritten |
| **Frontmatter mapping** | Remap every frontmatter key written into generated notes — and the `type` value — to your own vault schema (e.g. `kind` → `type`), consistently across transcript, PDF and description notes. Changing a key later offers a **vault-wide migration** of existing notes (per-note diff preview + double confirmation). | The plugin's default keys |

**Live stream and CORS:** the answer appears word by word only if the server allows requests from Obsidian (CORS). In LM Studio switch on **Enable CORS** in the server settings; for Ollama set `OLLAMA_ORIGINS=app://obsidian.md*`. Without it the plugin still works: it fetches the finished answer in one piece.

<img src="https://raw.githubusercontent.com/johannes-kaindl/image-to-markdown/main/docs/images/frontmatter-mapping.png" width="820" alt="The “Frontmatter mapping” section of the settings with one text field per frontmatter key and the two kind values">

**Endpoint tip:** enter the base URL **without** a trailing `/v1` — the client appends `/v1` itself. (`normalizeEndpoint` strips a trailing `/v1` and slashes, so both forms are accepted; a doubled `…/v1/v1/…` path would otherwise silently return an empty transcript.)

On the **Connection** page the settings show a **connection status** indicator with a **"Test connection"** button, and a **"Vision capability"** row with a **"Test vision"** button that confirms whether the selected model can actually read images — see the [manual reference](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/manual/reference.md#vision-capability-detection).

The same page has a folded group **"Model per function"**: pick a separate model for describing images and one for pages with embedded PDF text. No image is sent for embedded PDF text, so a text model is enough there. A model you pick applies to the endpoint you picked it for; at another endpoint the function uses the model of the plugin. Without a choice everything uses the model of the plugin.

## Command line

The plugin adds commands to Obsidian's command line interface (it has to be switched on in Obsidian's general settings; the interface exists since Obsidian 1.12.2, and this plugin needs 1.16.2 anyway). They run as `obsidian <command>`, work against the running desktop app and answer in English (an error text that comes from the model server is passed on in the language of the app). Put `vault=<name>` **in front of** the command to pick a vault: a plugin command in a vault that is not the default vault is reached only that way, without it the CLI answers `Error: Command … not found`. Add `format=json` for scripts and read `ok` in that answer: the exit code of the CLI is 0 for errors too (`obsidian-shell run` turns such an answer into exit code 20).

All commands **only read**; transcript and description notes are written in the sidebar.

| Command | Parameters | What it does |
|---|---|---|
| `image-to-markdown:status` | | Lists the commands and the settings that decide what they do (no endpoint address, no key) |
| `image-to-markdown:check-connection` | | Resolves the vision endpoint anew, like the status line of the sidebar, and says whether one answers |
| `image-to-markdown:extract-text` | `path=` or `file=` (one image: png, jpg, jpeg, webp, gif) | Returns the text the vision model reads in the image |
| `image-to-markdown:describe-image` | `path=` or `file=`; optional `language=en\|de`, `length=short\|normal\|long`, `categories=a,b` | Returns a description with category and tags |
| `image-to-markdown:fm-migration-preview` | `field=<entry of the frontmatter mapping>`, `key=<new name>` | Lists the notes a change of that entry would rewrite, and those with a key conflict |

Examples (JSON answers shortened to the fields that carry the result):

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

- **The image leaves for the configured endpoint**, as it does from the sidebar.
- **Waiting:** `extract-text` and `describe-image` wait up to 240 seconds and can end in an error (`failed`) when the model is loaded cold, that is, has to be loaded first. `check-connection` gives each entry of the endpoint list 5 seconds to answer the reachability probe; above that lies the same limit of 240 seconds for the whole command. A reply the server cut off is not marked as such.
- **Refused:** `extract-text` while **Text extraction path** is set to "Apple Shortcut"; both image commands when no endpoint is reachable. PDFs are transcribed in the sidebar.
- **Frontmatter mapping:** the command is a preview. The change itself is made, and reviewed note by note, in the settings.

## How it works

For each selected image, the plugin builds a multimodal chat-completions request — the image lives in the `content` array — to the configured OpenAI-compatible vision endpoint, and streams the Markdown back over SSE (`content` plus `reasoning_content`). It then writes one transcript note per image with a `transcribed_by` frontmatter field (the model name taken from `response.model`, because some servers such as LM Studio ignore the request's `model` field and use the loaded model instead) and replaces the image embed in the source note with an embed of the new note. The result is non-destructive and idempotent.

For PDFs, each page is rendered to a canvas by the bundled pdf.js (offline, no CDN; worker embedded as a Blob URL), converted to a PNG data URL, and sent to the same vision endpoint as a regular image. Pages stream as individual cards in the sidebar, and one transcript note is produced for the whole PDF.

The architecture and module layout are documented in [docs/internal/architecture.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/internal/architecture.md).

## Supported image formats

Sent to the model: **PNG, JPG, JPEG, WebP, GIF** and **SVG** (rendered to a bitmap first; not with the Apple Shortcut). Recognized but **skipped** (with a notice): **BMP, HEIC, HEIF.** HEIC/HEIF is the iOS default and is rejected by vision models — set iOS to "Most Compatible" ("Maximal kompatibel") or convert the image first. When an image is skipped you'll see a notice such as: *Format .heic nicht unterstützt (HEIC? iOS auf „Maximal kompatibel")*.

## Gotchas

- **A key belongs to its server:** after the address of an entry changes to another server (also through sync), the row shows "Key belongs to another server" and offers "Use it here too".
- **API keys over plain http:** a key is only sent over https, to this device, or to a server you have allowed: in the LLM Endpoint Manager, or with "Allow unencrypted in the home network" in the plugin's own endpoint list. A home network server that answers over http and needs a key otherwise fails with an access error.
- **The `/v1` footgun:** an endpoint with a trailing `/v1` used to produce `…/v1/v1/chat/completions`. LM Studio answers wrong paths with HTTP 200 plus an error body (not a real HTTP error) → `res.ok` is true, the stream is empty → a silently empty transcript. Fixed by `normalizeEndpoint()` (strips a trailing `/v1` plus slashes).
- **LM Studio ignores the request's `model` field** and uses whatever model is loaded — the model actually used is read from `response.model` and lands in the transcript note's `transcribed_by` frontmatter.
- **Vision endpoint default is `:1234` (LM Studio); an MLX server listens on `:8080`.** Only a fresh install gets the default; a saved list is never touched.

## Documentation

The full documentation follows the [Diátaxis](https://diataxis.fr) framework — start at the [documentation index](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/README.md):

- **[Getting started](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/manual/tutorial.md)** — from a local vision server to your first transcript note.
- **[Troubleshooting](https://github.com/johannes-kaindl/image-to-markdown/blob/main/docs/troubleshooting.md)** — the exact message you see, what it means, what to do.
- **How-to guides** — task-focused recipes (configuring LM Studio, handling HEIC, batch transcription).
- **Reference** — settings, commands, supported formats.
- **Explanation** — the non-destructive/idempotent design and the streaming mechanism.

See the [changelog](https://github.com/johannes-kaindl/image-to-markdown/blob/main/CHANGELOG.md) for release notes.

## Development

```bash
git clone https://git.jkaindl.de/jkaindl/image-to-markdown
cd image-to-markdown
npm install
npm run dev     # esbuild watch
npm run build   # prod bundle → main.js
npm test        # vitest
```

Contributions are welcome. Please read [CONTRIBUTING.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/CONTRIBUTING.md) for the workflow (test-driven, `main` always green, feature work in `feat/<name>`, Conventional Commits) and [AGENTS.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/AGENTS.md) for the architecture and module conventions. The canonical repository lives on [Forgejo](https://git.jkaindl.de/jkaindl/image-to-markdown); GitHub (`johannes-kaindl/image-to-markdown`) only receives the branch and tag when a release is published.

## Security

Image data (and, for PDFs with a text layer, the page text) goes to the endpoint you configure or choose: a local server, one in your network, or a hosted provider. There is no telemetry. A Claude (Anthropic API) entry from the LLM Endpoint Manager is only used when you pick it by hand. If you set **Text extraction path** to "Apple Shortcut", image transcription hands the image's vault path to your Shortcut instead of an endpoint.

Please **don't** report security vulnerabilities as a public issue — email [code@jkaindl.de](mailto:code@jkaindl.de) instead (PGP welcome). See [SECURITY.md](https://github.com/johannes-kaindl/image-to-markdown/blob/main/SECURITY.md).

## Related

**[vault-rag](https://git.jkaindl.de/jkaindl/vault-rag)** — the sister plugin, home of the RAG core (related notes, semantic search, chat). Image to Markdown was split out of vault-rag 0.2.0 on 2026-06-21 because image transcription is not RAG; the two only ever shared the SSE transport.

## License

- **Code:** [AGPL-3.0-or-later](https://github.com/johannes-kaindl/image-to-markdown/blob/main/LICENSE). A commercial dual-license is available on request if the AGPL copyleft does not fit your use case.
- **Documentation and text:** [CC BY-SA 4.0](https://github.com/johannes-kaindl/image-to-markdown/blob/main/LICENSE-DOCS).

Copyright © 2026 Johannes Kaindl.
