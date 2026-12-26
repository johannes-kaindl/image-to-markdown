# Screenshots — capture contract

This folder holds the screenshots referenced by [`README.md`](https://git.jkaindl.de/jkaindl/image-to-markdown/src/branch/main/README.md), [`README.de.md`](https://git.jkaindl.de/jkaindl/image-to-markdown/src/branch/main/README.de.md) and the [manual](https://git.jkaindl.de/jkaindl/image-to-markdown/src/branch/main/docs/manual/). This document is the contract for them: filenames, what each must show, and how to reproduce it.

## Status (2026-12-26)

All PNGs except `tutorial-lmstudio.png` show obsidian-kit 0.171.2 on Obsidian 1.16.2, written by `scripts/shots.ts`. `tutorial-lmstudio.png` is the one hand-captured asset (it shows LM Studio, not Obsidian). `hero-clip.webp` comes from `clipwerk`. None of the images shows a picture from the web or program code, so the rule that such text is written as text changes nothing in them.

**No model is involved in the PNGs.** Every model answer in them comes from a local stub server (`tools/obsidian-cdp/llm-stub.ts`, maintainer-local) on `http://localhost:1235` (shown as `http://127.0.0.1:1234` in the images, the default of README and manual; the recipe replaces the text on screen, not the stored setting), with texts written into the recipe to match the fixture material. The images show the user interface, not the transcription quality of any model; the model name `qwen/qwen3.6-27b` is only the label the stub reports (it determines which thinking levels the dropdown offers).

## Conventions

- PNG (except the clip), English UI, Obsidian default theme in light mode, throwaway demo vault, nothing private.
- Captured at 2x and scaled to 1200 px width (`thinking-toggle.png`: 900 px, `exists-open.png`: 1000 px).
- READMEs embed with `<img src="<absolute raw URL>" width="…" alt="…">` (relative paths break on community.obsidian.md); the hero clip is wrapped in `<p align="center">`.
- Height limit for inline images is H/W 1.6. `refine.png` is under it but long, and is embedded as a 380 px preview from `thumbs/` that links to the full file; the recipe writes the preview.
- Budget: 400 KB per PNG, 5 MB for this folder (`npm run shots:check`).

## Required assets

| Filename | Referenced by | Must show |
| --- | --- | --- |
| `hero-clip.webp` | `README.md`, `README.de.md` (top) | Animated clip from the maintainer's `clipwerk` repository (piece `plugins/image-to-markdown`), built from the captures in **Store listing** below, dark theme: a note with a picture, **"Transcribe"**, the preview, **"Create note"**, the text in the note. The model answer is real; the README caption names the measured and the shown waiting time. Not written by `shots.ts`. |
| `pdf-sidebar.png` | both READMEs (Features) | The list row for the embedded PDF with the ticked checkbox and the **"Page [1] to [3]"** range, the instruction field and the **"Transcribe"** button. |
| `pdf-streaming.png` | both READMEs (Features) | **"Refine"** / **"Stop"** / **"Stop all"**, the queue (done, running, waiting), the **"Thinking…"** block, the streamed raw Markdown and the line **"Asking … This can take minutes with local models."** |
| `sidebar-streaming.png` | both READMEs (Features) | A **finished** run: queue row **done**, **"Done: …"**, **"Preview of round 1"** with the rendered Markdown (heading, bullet list, table) and a collapsed **"Thoughts"** block, footer **"Create note"**, **"Apply"**, **"Versions"**, **"Discard"**. The name says streaming, the image shows the result; the live stream is carried by `pdf-streaming.png`. |
| `describe-mode.png` | both READMEs (Features) | **"Describe"** active, the finished description with editable category and tag fields, footer **"Save description"**. |
| `refine.png` | both READMEs (Features) | Instruction field with **"Refine"**, **"Preview of round 2"** (the list is now numbered), the **"Rounds"** list with both rounds (the second names the feedback), the footer. |
| `exists-open.png` | both READMEs (Features) | One list row: unticked checkbox, file name, **"✓ transcript exists"**, **"open"**. |
| `thinking-toggle.png` | both READMEs (Features) | The model row: model dropdown, thinking level dropdown on **Medium**, reload button. The file keeps its old name (README URLs). |
| `settings.png` | both READMEs (Configuration) | The top of the settings in the default layout “Jump menu”: **"Help"**, then **"Overview"** with **"Recognition"**, **"PDF"**, **"Frontmatter mapping"**, **"Storage"**, **"Appearance"**, **"Connection"**. |
| `frontmatter-mapping.png` | both READMEs (Configuration) | The **"Frontmatter mapping"** section with its heading, its intro text, all key fields and the two kind values. |
| `tutorial-lmstudio.png` | `docs/manual/tutorial.md` | LM Studio with a vision-capable model loaded and the server listening. |
| `tutorial-sidebar.png` | `docs/manual/tutorial.md` | The sidebar before the first run: status line, the note name **"Tutorial.md"**, model row, prompt preset, mode switch, **"Deselect all"**, two ticked images, a disabled `.heic`, instruction field, **"Transcribe"**. |
| `review-changes.png` | both READMEs (Features) | The **"Review changes"** dialog before an existing transcript is overwritten: two change cards, one **accepted**, one **rejected**, footer **"Cancel"**, **"Don't write, revise"**, **"Apply 1 of 2"**. |
| `context-menu.png` | `docs/manual/how-to.md` | The editor context menu over an embed in source mode with **"Image → Markdown"** highlighted. |
| `thinking-block.png` | `docs/manual/how-to.md` | The preview card with its **"Thoughts"** block expanded above the transcription. |

## Reproducible capture

```bash
npm run build && npm run shots -- --setup        # demo vault from docs/images/fixture/, endpoint preset to the stub
npm run shots -- --port <port>                   # all images, against a second Obsidian instance
npm run shots -- --port <port> --only refine.png # single images (comma-separated)
npm run shots -- --list
```

The driver imports the CDP bridge and the stub from the maintainer-local `tools/obsidian-cdp/`; the whole run with a fresh profile is `tools/obsidian-cdp/messlauf.sh` with `RUNNER=shots` and `SETUP_BEFEHL='npm run shots -- --setup'`. Port 1235 must be free (the stub listens there). Never capture in your regular Obsidian instance.

Things the recipe relies on:

- The vault is built from the tracked fixture; `fixture/make-assets.mjs` generates the images and the three-page PDF. Each image has its note: `Tutorial.md`, `Field notes.md` (has an existing transcript), `Trail handbook.md` (PDF), `Water cycle.md` (describe mode).
- `--setup` writes the plugin's `data.json` with the stub endpoint, so a fresh instance never contacts a real server on the default port.
- The sidebar session lives in the plugin, so every image starts with a discarded session and a reloaded plugin.
- A mid-stream state is a stub answer that stops partway and keeps the connection open.
- The context menu entry only appears with the cursor in the embed's source line. The recipe right-clicks the file name: beside it, the click selects the line break and the entry is missing. Right-clicking the rendered image opens Obsidian's own file menu.

`tutorial-lmstudio.png` is captured by hand (LM Studio, macOS screenshot). It is also retouched: the server address was a private LAN IP and was repainted to `http://localhost:1234`. Do the same when re-capturing, or bind LM Studio to localhost first.

## Strings visible in the UI (English, verbatim)

From `src/vendor/kit-app/image-to-markdown/strings.ts` and the kit modules under `src/vendor/kit-obsidian/`.

- View title **"Image transcription"** · ribbon label and context menu item **"Image → Markdown"** (icon `scan-text`)
- Top: **"connected via {endpoint}"** · **"Edit: {file}"** · **"New"** · with unwritten results on another note **"Target kept: {file} — discard to switch"**
- Mode switch **"Transcribe"** / **"Describe"** · **"Select all"** / **"Deselect all"** · while refining also **"Transcribe selection"** / **"Describe selection"**
- Send button **"Transcribe"** / **"Describe"** / **"Refine"** · instruction placeholder **"Additional hint (optional) — with a result selected: what should change"** · **"Stop"** · **"Stop all"**
- Queue states **"waiting"** / **"running"** / **"done"** / **"aborted"** / **"failed"** · **"Retry failed"**
- Labels **"Image i/n · name"** and **"name · page k/n"**
- Stream: **"Thinking…"** · **"Done: {label}"** · **"Copy answer"** · preview: **"Preview of round n"** · **"Thoughts"** · **"Copy thoughts"** · list **"Rounds"**
- Footer: **"Create note"** / **"Update note"** / **"Save description"** · **"Apply"** · **"Versions"** · **"Discard"**
- List: **"✓ transcript exists"** / **"✓ description exists"** · **"open"** · **"{name} — unsupported"** · PDF range **"Page [ ] to [ ]"**
- Commands **"Open sidebar"**, **"Transcribe images in the active note"**, **"Toggle thinking"**, **"Versions of this file"**
- Settings sections **"Recognition"**, **"PDF"**, **"Frontmatter mapping"**, **"Storage"**, **"Appearance"**, **"Connection"**

## Store listing

Raw captures for the Community Store images and the README clip, built in the maintainer's `clipwerk` repository. Written by `scripts/listing.ts` (`npm run listing`) to `out/listing/` (not tracked). Separate from the README screenshots above: **dark** default theme, and **every model answer is real**, from a vision model in LM Studio. The driver loads it, unloads only what it loaded and stops if another model is loaded. A local pass-through adds CORS headers (without them the plugin does not stream). No server address is visible in any capture. Sample data: `fixture/listing/` (two self-drawn cards, three notes) plus the handbook PDF and the water-cycle note of the screenshot vault.

```bash
npm run build && npm run shots -- --setup
npm run listing -- --port <port> --only messung        # 3 timed runs, no image; LISTING_MODELL picks the model
npm run listing -- --port <port> [--only <names>]      # captures; --list names them
```

Each still is a PNG plus JSON (size, font size, provenance) and `<name>.lage.json` (element boxes in image pixels). `-mobil` variants use Obsidian's mobile emulation, not a device.

| Capture | Must show |
|---|---|
| `vorher` | the note with the porridge card, no transcript |
| `ergebnis` | the same note after **Create note**: the card and, below it, its text as heading and list |
| `nachher` | the transcript note in source mode, scrolled to the Markdown |
| `bedienung` | the sidebar with two ticked images and **Transcribe** |
| `tabelle` | the embedded transcript of the supplies card with a rendered table |
| `seiten` | the PDF row with the page range 1 to 3 |
| `beschreibung` | Describe mode: category and tag fields of a finished description |
| `aendern` (desktop only) | a finished transcription with **Number the lines** typed and the **Refine** button |
| `transkribieren/` | sequence: note and sidebar, **Transcribe**, the streaming answer, **Create note**, the text in the note |
| `transkribieren-schmal/` | fallback, only when named: the view alone in the main area, the note opens in the same leaf |

A run that cannot find a state in the interface stops at once and writes the HTML to `LISTING_DIAGNOSE` (or `out/listing/`). A model answer that lacks the expected words is retried, never edited.

