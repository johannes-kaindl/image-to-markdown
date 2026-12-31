# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versioning follows [SemVer](https://semver.org/).

## [Unreleased]

## [0.46.0] — 2026-12-31

### Changed

- The request history is on from the start and keeps 50 entries. A value you have already stored stays as it is, including 0 (off). The history files hold the requests and their results, so with the history on they are written to your vault. “Request” in the settings and the history folder are unchanged.
- “New” in the sidebar no longer asks when the history holds every round: the rounds are saved first, then the sidebar is cleared. It still asks when the history is off, keeps fewer entries than the session has rounds, or saving fails.
- In the “Request” settings, models with a thinking level no longer show a second field for `reasoning_effort` (a stored value keeps working and stays visible). Each field says what it does, and a locked one says why.

### Fixed

- A model you choose while a run is under way, by hand or from another device, is no longer replaced by the model the server reported for that run.

## [0.45.0] — 2026-12-30

### Security

- An API key in the plugin's endpoint list belongs to the server it was entered for on this device (scheme, host and port). If the address of an entry changes to another server, also through sync, the key is not sent there; the row says which server it was entered for and offers “Use it here too”. Endpoints that are already set up keep working: on the first start with this version, a stored key counts for the address in the settings at that moment.
- A request with a key accepts `http` and `https` addresses only. Error messages no longer repeat the address as typed, and a failed request on mobile no longer quotes a header value or a password.

### Added

- The endpoint list says when an entry uses a key that is not stored on this device, for example on a new one.
- The text of an answer and of the thoughts in the sidebar can be selected and copied.
- Changing a note that is not saved as UTF-8: the instruction field says so before anything is sent, and if a click writes nothing, the reason stands next to the buttons.
- With the LLM Endpoint Manager, requests take over the values of the model profile assigned to the model there, below the plugin's own settings; “Request” names the profile a value comes from. Without the manager or without a profile nothing changes.

### Fixed

- A note that is being edited in a Canvas card or in the page preview is written through that editor. Until now the card or preview could save its old text over a result shortly after it had been reported as written.
- If a note is open in the main window and in a window of its own, the view you are typing in saves first, so text typed there is no longer lost or doubled.
- A change is reported as done only when it is saved. If saving fails, for example on a full disk, the message names the note.
- A result written into a table is no longer reported as not saved only because Obsidian lined up the columns.
- Renaming the properties in all notes counts a note as updated only once it is saved, and a second message names up to five notes that stayed as they were. If the new names cannot be saved, no note is changed.
- Rare losses of settings are closed: changes made after a failed start, on a new device that receives a damaged `data.json`, or while another device's version arrives are no longer lost without a notice.

## [0.44.0] — 2026-12-26

### Added

- “Model per function” in the connection settings: describing images and reading embedded PDF text can each use a model of their own. No image is sent for PDF text, so a text model is enough. The choice applies to the endpoint it was made for.
- The panel names the model that answered each round, and the request history shows it next to the date.

### Changed

- If `data.json` is there but cannot be read (damaged or half synced), the plugin does not start. Until now it started with default settings. The file stays as it is. A notice names it and offers “Start over with default settings”, which keeps the damaged file under another name. As soon as a readable version arrives, for example from Obsidian Sync, the plugin starts by itself.
- A new installation starts with `http://127.0.0.1:1234` instead of `localhost`, which some local servers do not answer on macOS. Saved endpoints stay as they are.

### Fixed

- If Obsidian saves an open note at the moment the plugin writes into it, for example because you switch to another note, a result written into the note, the replaced image link and changed properties are no longer lost. Until now they could be missing from the note although they had been reported as done.
- A note that is not stored as UTF-8 text, for example in Latin-1, is no longer changed, and the message says why. Until now writing a result replaced its umlauts and other special characters for good.
- Writing a result beside a numbered list no longer changes the numbers of your own lines. Until now `24. December` could become `6. December`.
- A change that shortens the properties of an open note, or that concerns the property your cursor is in, now reaches the note.
- If the server refuses a request without an image (embedded PDF text, refining) with HTTP 400, the message no longer blames a model that cannot read images.
- If the notes were not handed over because Vault Crews cannot read its settings, a notice says so.
- If you give a file the name of a deleted file, it keeps its own earlier versions, and those of the deleted one are marked “probably an earlier file of this name”.
- An answer you export from the request history as a note stays plain text there, and a request with an open code fence no longer runs into the answer.
- An entry in the request history without a request is named after its target instead of “Untitled request”.
- If the chosen endpoint no longer exists, the line below the model says so instead of showing an internal ID.
- While the LLM Endpoint Manager is turned on but cannot read its settings, nothing is sent to an older address stored in this plugin.
- A model server that accepts the connection but never answers no longer holds up the first request for minutes.
- In a German interface, a refused or failed connection is explained in a German sentence that names the cause.
- If a settings change cannot be saved, for example on a full disk, a notice says so. Until now it was lost without a message when Obsidian closed.
- Command line: a control character in an answer can no longer clear the terminal or cover earlier lines.
- Transcripts, descriptions and the properties of the note (category, tags, model, names of image and source note) stay plain text for other plugins too. In rare places the note carries an invisible character (U+2060). Everything else is written as before.
- If the plugin changes an open note in several places at once, the cursor stays where you are typing, also in a table cell. Until now what you typed next could end up in the wrong place or get lost.
- In the list of earlier versions, the text of a row sits in the middle of the row.
- Cmd+Enter on the Mac sends the request from the instruction field. Until now nothing happened there; Enter and the button worked.
- The existing note is found again for an image whose name holds backticks.
- Two colons in an answer, as in `std::vector`, stay as they are where they mean nothing to other plugins, so a search finds them.

### Security

- Text from a model is made safe more strictly before it is shown or saved.
- What is read from an image or a PDF goes into the note as text: a picture or a diagram from the web stands there as text with its address. Links and your own pictures stay as they are. Notes written by earlier versions are not changed.
- Known limit: when an image or a PDF contains program code with web addresses, parts of that code can stand changed in the note, and an address can be missing. An exception for code follows.

## [0.43.0] — 2026-12-24

### Added

- Prompt preset “diagram → Mermaid”: the answer is checked and asked for again until it is valid; an invalid diagram is never written by itself.
- Request history, off by default: keeps earlier requests and results as files in a vault folder.
- The layout of the settings can be chosen, and the command that opens the sidebar is now called “Open sidebar”.

### Changed

- The PDF part is loaded with the first PDF instead of at startup.

### Fixed

- Stored versions of a file follow a rename or move.
- A locked key now names the reason instead of an internal code, and long options in the PDF settings no longer run off the screen on phones.

### Security

- Requests to a model server no longer follow a redirect to another address. Before, your text and the API key could be sent on to that address. A server entered as `http://` that redirects to `https://` is now refused: enter the `https://` address.
- On phones and tablets, a server that needs an API key must now allow CORS. Without a key nothing changes there.

## [0.42.6] — 2026-12-23

### Fixed

- Docs: name the Apple Shortcut path as the other way an image leaves the plugin; minimum Obsidian 1.16.2.

## [0.42.5] — 2026-12-23

### Changed

- Requires Obsidian 1.16.2 or later.

### Fixed

- Docs and plugin description now say that images go to the endpoint you choose (local by default), with the correct default port and a note on CORS for live streaming.

## [0.42.4] — 2026-12-23

### Fixed

- When the endpoint you chose is switched off, deleted or has no key, no image goes to another endpoint. Nothing is sent; the sidebar, the provider API and `check-connection` say why.
- The model row names the chosen endpoint and the reason instead of showing "Automatic" when it cannot be used.

## [0.42.3] — 2026-12-22

### Fixed

- When the server answers HTTP 400, the message now says that the chosen model probably cannot read images.

## [0.42.2] — 2026-12-17

### Security

- The endpoint key is only sent over https, to this device, or when the endpoint is allowed in the LLM Endpoint Manager.

## [0.42.1] — 2026-12-13

### Fixed

- A backslash or line break in a model, file or note name no longer breaks the frontmatter of transcript and description notes; a `$&` in a model name survives an overwrite.
- Models the LLM Endpoint Manager marks as unable to see are now also hidden in the model list on the settings page, not only in the sidebar.

## [0.42.0] — 2026-12-11

### Security

- API keys still stored as plain text in `data.json` are moved to secret storage when the plugin loads, also with the LLM Endpoint Manager.

### Added

- The help row in the settings has a new button *Request a feature*.

### Changed

- SVG files with a tiny viewBox are now sent to the model at least 512 px wide, and SVG files over 1 MB are rejected before they are read.
- The model bar in the sidebar only offers models that can read images; models the LLM Endpoint Manager marks as unable to see are hidden there.

### Fixed

- A description that is just an autolink keeps its angle brackets.

## [0.41.0] — 2026-12-10

### Added

- Command "Transcribe image under cursor".
- SVG files can be transcribed and described (not via the Apple Shortcut).
- New notes can be handed over to a Vault Crews crew (setting under Storage).

### Changed

- The vision prompt field uses the full width; leave it empty to use the shipped prompt, which then follows updates.
- The sidebar says that Describe reads only the first page of a PDF range.

### Fixed

- Markdown images with encoded paths (`a%20b.png`) are found.
- Category and tags from the model no longer break a description note's properties.
- Descriptions no longer come back wrapped in angle brackets.
- If saving the field mapping fails, the previous mapping stays active and you are told.
- If one note of a batch cannot be created, the others are still embedded in the source note.
- The task panel header shows just the note name.
- Shortcut name and timeout only appear when recognition uses the Shortcut.
- Without capability data from the server, vision support reads "not known yet" instead of a red "No vision".

## [0.40.1] — 2026-12-08

### Fixed
- The source now type-checks in a fresh clone without a build: the generated PDF worker module has a tracked type declaration. The community review had flagged an untyped value in `main.ts`. No change for users.

## [0.40.0] — 2026-12-08

### Changed
- The sidebar now uses the task window shared by this family of plugins: the images and pages of a note are cards that run one after another, with **Stop** and **Stop all**, a common thinking block, a copy button, and the write actions as buttons below the result.
- The settings page is laid out in areas with subpages. The time limit for the Apple Shortcut is entered in seconds (stored as before), and the frontmatter fields and categories are one row each. Nothing to migrate.
- Vendored from obsidian-kit 0.137.0 and code-kit 0.115.0.

### Added
- Command “Toggle thinking”.

### Removed
- The setting “Expand thinking by default”.

### Fixed
- Cards remember the note they were scanned from: switching or renaming the note while a run is in progress no longer mixes up where the result is written.
- The preview of a finished result no longer shows oversized gaps between headings, paragraphs, lists and tables.

## [0.39.0] — 2026-12-06

### Changed
- The plugin code now lives in obsidian-kit as the app `image-to-markdown` and is vendored into this repository; the plugin itself only mounts it and ships pdf.js with its worker. The plugin API v1 is unchanged.
- Overwriting an existing transcript note now opens the dialog “Review changes” (one card per change: accept, reject, comment; image cards can be refined with that feedback) instead of the line diff with checkboxes.
- Every existing note the plugin rewrites is saved as a version first, and is only written if it still contains the text that was read. A frontmatter migration is saved as one run.
- Vendored from obsidian-kit 0.131.0 and code-kit 0.109.0.

### Added
- Command “Versions of this file” and a “Versions” button in the sidebar: view and restore the versions the plugin saved.
- Commands for Obsidian's command line interface: `image-to-markdown:status`, `check-connection`, `extract-text` and `describe-image` (one image each, through the same plugin API other plugins use) and `fm-migration-preview` (which notes a change of the frontmatter mapping would rewrite). All of them only read; writing stays in the app.

## [0.38.0] — 2026-12-02

### Changed
- Image to Markdown now needs Obsidian 1.15.1 or newer (`minAppVersion` raised from 1.11.4). The settings page is drawn only from the declarative definitions, the old `display()` fallback is gone (obsidian-kit 0.116.0, code-kit 0.97.0).

### Fixed
- A PDF page that is too large to be turned into a picture at the chosen render scale now reports an error instead of sending an empty image to the model.

## [0.37.0] — 2026-12-01

### Fixed
- Two transcript or description notes created at the same moment under the same name no longer silently overwrite each other: the note path is now reserved while it is being written (obsidian-kit 0.115.0).

### Changed
- The model row explains its warning sign in a visible line below the row instead of only in a tooltip, so the reason is readable on a phone too.

## [0.36.0] — 2026-11-25

### Changed
- The provider API honours cancellation (Kit contract 0.93.0): `extractText` returns `aborted` right away when the caller's signal is already aborted, without calling a backend, and also when it is aborted during the call; the signal reaches the request.
- Transcript and description notes are created through the shared building block: a taken name now gets ` 2`, ` 3` … like the other plugins of the family (was `-2`, `-3`), and an installed Filename Sanitizer applies its rules to the name; the embed in the source note follows the final name.
- Frontmatter is detected with Obsidian's own fence rule (an empty block ends at the second fence line, a later horizontal rule stays text).
- The sidebar view is titled "Image transcription" (German "Bildtranskription") instead of "IMG → MD", and its command reads "Open image transcription" (was "Open sidebar"); the command id `open-sidebar` and any hotkey stay.
- Kit pins raised to obsidian-kit 0.111.0 and code-kit 0.91.1.

## [0.35.1] — 2026-11-24

### Security

- **A secret that a model or an OCR line glues to a word is now redacted before it is sent** (shared library code-kit 0.87.0): `key_sk-proj-…`, `my_AKIA…` and `x_Bearer …` stayed in clear text before, and an IBAN behind `_` (`iban_DE89…`) was not read as an IBAN. Ordinary words that end in `sk` (`task-…`, `risk_…`) stay untouched.

### Changed

- **Text recognition (`extractText` on the plugin API) can be cancelled** (library contract obsidian-kit 0.93.0): a caller that passes a `signal` gets `aborted` at once, without a request, when it is already cancelled, and while the model is reading or a shortcut is running; the model request is stopped, a shortcut runs on but its late result is dropped.
- **The link guard of the answer view carries the library's current version** (obsidian-kit 0.106.0); the code is unchanged.

## [0.35.0] — 2026-11-18

### Added

- **Other plugins can ask for an image description.** `describeImage(vaultPath, options)` on the plugin's `api` returns the description text, one category from a list the caller may pass, keywords and the model name; options are `language`, `length`, `categories` and an abort `signal`. It sits next to `extractText` on the same `api` object and uses the vision model of the sidebar (never the Apple shortcut); a PDF is not supported yet. The sidebar's own "Describe" prompt is unchanged.

## [0.34.1] — 2026-11-15

### Changed

- **The model row follows the endpoint manager more closely** (shared library obsidian-kit 0.93.0): when the manager is switched off or comes back, the model row notices within about two seconds and redraws, without a restart.
- **A removed `iframe`, `frame`, `object` or `embed` in a model answer stays in the page for another 250 ms as a hidden, empty shell** (link guard of code-kit 0.73.0). The error box "A JavaScript error occurred in the main process" that Obsidian could show for an `iframe` with an `app:`, relative or `file:` target no longer appears.

## [0.34.0] — 2026-11-14

### Changed

- **The model row lists the models of every endpoint, grouped by endpoint.** With the LLM Endpoint Manager installed the dropdown shows one group per endpoint (its "Default" entry, then its models) and picking a model also fixes its endpoint. A stored choice whose endpoint was switched off or deleted shows "Automatic" with a warning icon and the reason instead of silently sending the old model name to the automatic endpoint; the stored choice itself is left alone. The "Another endpoint …" entry is now "Manage endpoints …" and appears only when the manager is installed.
- **The model row and the model choice now name and bind the endpoint the manager really uses** (before: the first enabled one, even when it was unreachable). A model choice made while its endpoint is switched off or deleted now acts on the automatically chosen endpoint.
- **gpt-oss: a saved "off" is sent as `minimal` again** (0.33.x sent `low`), and the thinking dropdown lists `minimal` as its lowest level, because that is the name of the state gpt-oss cannot leave. Other model families are unchanged.

## [0.33.2] — 2026-11-14

### Security

- **Links and forms in model answers are now cut harder.** The link guard of the shared library (obsidian-kit 0.88.0, code-kit 0.68.0) removes event-handler attributes (`on*`) from every element of an answer, and `form`, `formaction`, `ping`, `commandfor`/`popovertarget` and `label for` as well; a model answer can no longer submit a form or fire a script-like attribute. Only the four guard modules moved to the new version, the rest of the shared library stays where it was. The GUI smoke has new checks that measure this in the real window.

### Changed

- **The frontmatter migration preview (when you change the field mapping) now uses the shared choice dialog of `obsidian-kit` 0.83.0.** The summary, the list of changed keys, the conflicts and the frontmatter diff per note are unchanged; the title moves into the dialog's title bar and the buttons (Cancel, Apply without migrating, Migrate & apply) sit in Obsidian's standard button row. "Migrate & apply" still asks a second time before notes are rewritten, and closing the dialog with Esc or a click outside still means Cancel: nothing is migrated and the mapping stays as it was.
- **The connection line at the top of the sidebar now uses the shared status indicator of `obsidian-kit`.** Texts, symbols, colours and the click (or Enter) that checks the connection again stay as they were. What you notice: the symbol shown while the connection is being checked now turns (it stays still when the system asks to reduce motion).

## [0.33.1] — 2026-11-03

### Fixed

- **Switching notes quickly could leave the list of the previous note in the sidebar.** When you moved on to another note while the sidebar was still scanning the one before (for example opening a transcript through "open" and going on to a note without images), the sidebar remembered the new note as already scanned although the rows belonged to the old one; the list then stayed on the old rows and the "no images" hint did not appear. The sidebar now remembers the note it actually scanned, so the next switch scans again. (The GUI smoke point B3 flickered because of this.)

### Changed

- Vendored `obsidian-kit` 0.77.1 (was 0.74.0; 0.75.0 to 0.77.0 were skipped). What you may notice:
- The levels in the thinking dropdown of the model row start with a block character that shows the level (`▄ Medium`); the closed dropdown keeps the word next to it. Below 340 px of row width it shrinks to the character alone, the brain icon stays (obsidian-kit 0.76.0, threshold raised from 260 px in 0.77.1). On a phone the sidebar row is about 280 px wide, so the row now shows the character only and leaves the room to the model name; the full name is still the tooltip of the dropdown.
- The request section in Settings draws its status line through the kit's status indicator (obsidian-kit 0.76.0): same look, the colours of the states stay as they were.
- Everything else in these kit releases does not touch this plugin: the chat window fixes (history button, copy buttons, keyboard gap), the choice dialog `askChoice` (not used yet), `block-writer` and `markChatHost`. The row "Level picker in chat" was already gone in 0.33.0.

## [0.33.0] — 2026-11-01

### Added

- **Claude (Anthropic API) as an opt-in.** If the LLM Endpoint Manager has a Claude entry, you can now pick it in the model row (and in the settings); your images then go to Anthropic as image blocks of the Messages API. **"Automatic" never picks Claude**, even when the Claude entry is first in the manager's list — without this, a Claude entry at the top would have received your images without a question. Claude model names count as "probably vision-capable". A saved thinking level "off" sends the model's own default level to Claude (more thinking, time and cost until you lower the level); Opus 4.6, Sonnet 4.6 and Opus 4.5 receive no `temperature`, `top_p` or `top_k`. The plugin only sends PNG, JPEG, GIF and WebP (the formats of the API), which are exactly the image types it already accepts; a test guards that none of them is dropped on the way.

### Changed

- **Vendored `obsidian-kit` 0.74.0 (was 0.72.0) and `code-kit` 0.40.0 (was 0.38.0).** The visible changes are in the model row of the sidebar; the other changes of these releases (the chat window and its history, `live-indexer`, `detectEol`) touch modules this plugin does not use.
- **The thinking control in the model row is now a dropdown with the levels of the chosen model, not a two-state button.** It has a brain icon in front and offers Off / Low / Medium / High (English) or Aus / Niedrig / Mittel / Hoch (German); for a Claude model the list is the one that model supports, up to Very high and Max. The old button texts ("Thinking: off", "Thinking: lowest level") are gone, and so are the German texts "Thinking: aus/niedrig/mittel/hoch". Models whose family the plugin cannot place show no dropdown, unless the server is LM Studio or Open WebUI: those get the four general levels. Before, the button was always there.
- **The setting "Level picker in chat" is gone from Settings → Request.** The model row always shows the level as a dropdown now, so the setting did nothing; a saved value stays in your data and is ignored.
- **A model that cannot be switched off (gpt-oss, Gemma 4 in LM Studio) shows its lowest level and sends it:** a saved "off" is now sent as `low` for gpt-oss (it was `minimal`), and the dropdown has no "Off" entry. A level a Claude model does not have (for example Max on Opus 4.5) becomes the next lower one.
- **The model's full name is the tooltip of the model dropdown** (unless the dropdown shows a hint such as "endpoint not reachable"), and in a narrow sidebar the name is cut with an ellipsis before the level dropdown and the reload icon give way. On mobile, the "Reload models" icon is 44 × 44 px.
- **Under Settings → Request**, Haiku 4.5 and Claude behind Open WebUI show no "Thinking level" row any more (there is nothing to set for them).

## [0.32.1] — 2026-10-26

### Fixed

- **A link the guard cut in a transcript or a refined version now looks like text.** The guard removes the target of a dangerous link (`javascript:…`, an Obsidian link) but kept its class, so it stayed coloured, underlined, with a pointer and an arrow icon and did nothing. It now has the colour of the text around it, no underline, no pointer and no icon; links with a target stay as they are.

### Changed

- **Vendored `obsidian-kit` 0.72.0 (was 0.70.0) and `code-kit` 0.38.0 (was 0.37.5).** Two things you may notice in the model row: when the thinking button is locked because the model always thinks, it is readable now (contrast 1.8:1 light and 2.3:1 dark before, 4.4:1 and 5.5:1 now), and with a Claude model and thinking off the button's tooltip names the reason once instead of adding a second sentence. The other changes of these kit releases (the new `onRefreshed` option of the model row, a quieter linear-time test probe, a Live-Indexer fix and `detectEol` in code-kit, the Anthropic wire moving into code-kit) touch modules this plugin does not use or have no visible effect here; the copy of `link-guard` has new comments only.
- **The "model loaded" icon follows the model row through its `onRefreshed` callback** instead of a wrapper around the connection. Nothing changes for you: the icon still follows every reload of the list, stays as it was when the list cannot be loaded, and a late answer after closing the view changes nothing.

## [0.32.0] — 2026-10-25

### Changed

- Vendored `obsidian-kit` 0.70.0 (was 0.63.0) and `code-kit` 0.37.5 (was 0.31.0). You will notice two things:
- **Links in rendered transcripts:** an `obsidian://` link in a transcript, a description or a refine version loses its target and stays as plain text; `file:` and `app:` targets go too. Web, mail and note links are unchanged, and Markdown images were already turned into text before.
- **Vision hint in the settings:** a model id that starts with `claude-` is now shown as "probably vision-capable" instead of unknown.
- The sidebar's model row is now the shared model row: the model dropdown, a "Reload models" icon and the thinking toggle sit in one row (the toggle moved up from the preset row), and the row wraps instead of cutting off in a narrow sidebar.
- A model you selected that is no longer loaded stays selected and is marked "(saved)". Before, the plugin silently replaced it with the first loaded model.
- "Automatic" is always in the model list and leaves the choice to the server. The status line names the model that ran.
- Reloading the models announces the count to screen readers ("2 models loaded") instead of writing it into the status line; "Model changed to …" still appears after a run that used another model than the selected one.
- The model row is locked while a run or a refine is in progress.
- A warning sign next to the dropdown says when the endpoint does not answer or returns no model list. With the LLM Endpoint Manager installed, the last entry "Other endpoint …" opens the manager's settings.

### Fixed

- The settings tab rebuilds every time it is opened (last request, deviations from the profile), not only the first time after the plugin was loaded.
- The "from" and "to" page fields of a PDF row keep the focus and the typed value when the list is redrawn, for example after a note was written. Before, the cursor jumped out of the field mid-typing.

## [0.31.5] — 2026-10-25

### Changed

- The README and CONTRIBUTING no longer call the GitHub repository a mirror: Forgejo is canonical, GitHub only receives the branch and tag when a release is published. The German README now says so too.

## [0.31.4] — 2026-10-23

### Fixed

- Switching quickly between notes could leave the sidebar showing the image list of the previous note instead of the empty state of the new one, when scanning the earlier note finished last. The sidebar now ignores a scan that a newer note switch has overtaken.

## [0.31.3] — 2026-10-18

### Changed

- Vendored `obsidian-kit` 0.63.0 (was 0.61.0) and `code-kit` 0.31.0 (was 0.28.0). You will notice three things:
- **Thinking button:** when "off" is not possible (Gemma 4 in LM Studio, Claude), the button now reads "Thinking: lowest level" (German: "Denken: niedrigste Stufe") and its tooltip explains why. It said "Thinking: always on" before.
- **Thinking and vision from the model's metadata:** with LM Studio the plugin now reads whether a model can think or see from the server's own model data instead of guessing from the name, so the thinking button can appear for more models.
- **Request section:** next to "Model family detected" there is a "Set family in the manager" button that opens the LLM Endpoint Manager settings. If the request would make LM Studio load another model and unload a running one, a warning line names the loaded models. For Claude the field reads "Thinking effort (effort)".
- Nothing else is visible: the Claude transport, the new text-field menu and the other kit changes are not used by this plugin.

## [0.31.2] — 2026-10-16

### Changed

- Vendored `obsidian-kit` 0.61.0 (was 0.60.3) and `code-kit` 0.28.0 (was 0.27.2). You will notice two things:
- With Gemma 4 in LM Studio and "thinking off" the plugin now sends the lowest thinking level, because LM Studio ignores "none" for this model. The model still thinks a little (a few more tokens and a bit more time). The transcript and the description stay clean: the thinking sits in the card's collapsible thinking block. The thinking button in the sidebar now says so ("always on") instead of offering "off", and the "Request" section in the settings shows the same note.
- A backend or model family that this version does not know yet no longer makes a request fail; the "Request" section names it and sends only the standard fields.
- Nothing else is visible: the other kit changes concern other plugins (Endpoint Manager subscription, Claude profile, index guard).

## [0.31.1] — 2026-10-14

### Fixed
- **Text extraction for other plugins no longer returns the model's thinking with Gemma 4.** 0.31.0 asked the model not to think, but `google/gemma-4-e4b` under LM Studio ignores that and writes its reasoning into the answer, ended by a `<channel|>` marker; the result began with "The user wants me to transcribe …". The kit now reads that format (obsidian-kit 0.60.3, code-kit 0.27.2) and the reasoning goes to the thinking part. Checked against the real model: the result is the Markdown only.
- **In the sidebar, text that turns out to be thinking disappears from the card** while the answer streams in (the card is cleared when the marker arrives).

## [0.31.0] — 2026-10-14

### Changed
- **A finished transcript and the refinement versions are shown as formatted Markdown** (tables, lists, bold) instead of plain text. While the answer streams in it stays plain text. Links and images in model output are neutralised first; "Copy" and "Create note" still use the raw text.
- **The migration dialog asks its second question in the kit's confirm dialog.** "Migrate & apply" now opens the standard confirmation (cancelling there still cancels the whole migration).
- **The default categories of the describe mode follow the interface language** when the settings are created (English: Photo, Diagram, Screenshot, Handwriting, Whiteboard, Table, Other). An existing list is never rewritten.
- **The default vision endpoint is now `http://localhost:1234`** (LM Studio, the reference server of the other plugins) instead of `:8080` (MLX). Only a fresh install gets it; a saved endpoint list is never changed.
- **The connection line in the sidebar has an accessible name and a tooltip** ("Check the connection again") and can be reached and triggered with the keyboard. The "Stop" button label is translated ("Stopp" in German).

### Fixed
- **Error messages name the real reason when the LLM Endpoint Manager has no endpoint for you:** a missing API key, an endpoint switched off there, an endpoint that no longer exists, or a manager that does not answer — one text each, in English and German — instead of "No vision endpoint is available (disabled)" (obsidian-kit 0.60.0).
- **The date in new transcript and description notes is the local day.** After midnight local time (for example in New Zealand) the note used to carry the previous day (UTC).
- **The warning about discarded request settings lists them sorted** instead of in the order they were stored (obsidian-kit 0.60.1, code-kit 0.27.1).
- **The thinking button has a visible gap between icon and label** and uses the theme sizes of the kit (`THINKING_CONTROL_CSS`); the "off" state is muted instead of faint, so it stays readable.
- **`extractText` of the provider API no longer returns the model's thinking.** Some backends (gemma-4 under LM Studio) write the thought process into the answer text; the provider call now asks the model not to think. The sidebar's thinking level is unchanged.

## [0.30.1] — 2026-10-12

### Changed
- **The endpoint rows keep their buttons together.** The "move up" and "remove endpoint" buttons stay together, and the address and the model ID stay fully visible at normal width; in a narrow window the block of model and buttons moves as a whole to a second line, right-aligned, so the trash can no longer end up alone (obsidian-kit 0.59.1).
- **The Request section words an unknown model family kindly.** For an endpoint whose family is not known yet it now says "Family: not detected yet · Backend: not detected yet" with a note that this is normal and the LLM Endpoint Manager records family and backend; the fields read "not sent yet — waiting for the model family" (DE: "noch nicht erkannt"). Before it read "unknown" (obsidian-kit 0.59.0).
- Vendored `obsidian-kit` 0.59.1 (was 0.56.0) and `code-kit` 0.24.0 (was 0.23.0). Besides the two changes above, the skipped kit releases only add build, test and logic pieces (`busy-guard`, `sanitizeBase`, `fetchEndpointContext`, embedding-row text for another plugin, a linearity fuzz for tests, `modelRow: false`, several classes in `cls` of a stream area this plugin does not use).
- The stored endpoint choice in `data.json` is now cleaned by the kit's `sanitizeChoice` instead of a local copy; it behaves identically (only non-empty `endpointId` and `model` strings survive).

## [0.30.0] — 2026-10-12

### Changed
- **Refining builds on the version you picked.** Before, every refinement sent the original plus all previous rounds, even after you had stepped back to an earlier version. Now the request carries only the chain behind the version you refine: pick round 1 after rounds 1 and 2 and refine, and round 2 is not sent. The new round hangs off the version you picked and becomes the active one; the earlier rounds stay in the log and can still be selected and written.
- **The endpoint row shows the model's context length again.** Under a reachable row with a model it reads "Context: loaded N · max M tokens", or "Context: max M tokens" / "Context: loaded N tokens" when the server names only one of the two; nothing is shown when it names neither. The lookup asks LM Studio first and Ollama second, and every attempt gives up after 5 s, so a server that accepts the connection and never answers no longer holds the settings.
- **The model dropdown of an endpoint row offers "— (server picks)" again.** Choosing it removes the model from that row, so the server decides (EN "— (server picks)", DE "— (Server wählt)"). In 0.29.0 a model you had set could not be cleared in the dropdown.
- **Vendored `obsidian-kit` 0.56.0 (was 0.53.0) and `code-kit` 0.23.0 (was 0.21.0).** What a user sees from the skipped releases: removing a reply's `<think>` block no longer takes seconds on degenerate answers (code-kit 0.22.0); long streamed replies render faster and leak fewer remote sources (obsidian-kit 0.54.0, the DOM guard works incrementally); an unfinished render block is no longer cut off when the sidebar closes (obsidian-kit 0.55.0). The endpoint-row texts above are in obsidian-kit 0.56.0.

## [0.29.0] — 2026-10-11

### Changed
- **The global *Vision model* setting is gone; each endpoint row carries its own model.** An existing value moves once into every row that had none (a row with its own model keeps it; a row you clear stays empty after a restart). With an installed LLM Endpoint Manager the model is still chosen there.
- With the row the settings tab loses the *Vision model* dropdown, its "Load models" button and its refresh icon: the model is chosen in the endpoint row. The "Vision capability" line follows the model of the active row.
- The sidebar's model dropdown now writes the choice into the active endpoint row instead of a global field.
- Vendored `obsidian-kit` 0.53.0 (was 0.51.3) and `code-kit` 0.21.0 (was 0.15.4). Mermaid diagrams in a reply that would load remote sources are shown as plain `text`, and the redaction masks more bearer tokens.

## [0.28.1] — 2026-10-10

### Documentation
- Re-captured the settings and thinking-toggle screenshots (shared endpoint list, request section, new "Thinking: …" control); both are now reproducible with `npm run shots`.

## [0.28.0] — 2026-10-09

### Changed

- **The LLM connection is now the shared Kit connection.** Endpoint source (LLM Endpoint Manager first, otherwise the local list), model list, request profile, transport, timeouts and the check of every answer come from one Kit component instead of a plugin-owned client. Kit pins: obsidian-kit 0.51.3, code-kit 0.15.4. Backend detection (LM Studio native probe) now sends the endpoint's API key too, so a hosted endpoint that requires authentication is recognised.
- **Minimum Obsidian version is now 1.11.4** (was 1.8.7), because API keys move into Obsidian's keychain.
- **API keys live in Obsidian's keychain.** A plain-text key from an older version moves there the first time the endpoints are resolved; `data.json` keeps only the row's `id` and `secretId`, so a synced `data.json` no longer carries the key — check the key field on each device.
- **Endpoint list and "Request" section use the Kit texts and rows.** Visible differences: the connection button reads "Test connection" / "Verbindung prüfen", each row has "Try this endpoint first", and the status lines are the Kit's ("Timed out — network unreachable.", "Answers, but is not an OpenAI-compatible endpoint."). The "Request" section now sits directly below the endpoint list, above the model row.
- **Local resolution is remembered** until the list, the model or a refresh changes it (the connection re-resolves by itself after every edit); with the LLM Endpoint Manager installed each call asks the manager again. A saved endpoint/model choice still applies only with the manager.
- **Secrets are redacted before sending.** Tokens (`Bearer …`), PEM blocks and similar secrets in text sent to the model are replaced by placeholders and restored in the answer you get back; images are never touched. The default is on.
- **A cancelled call is no longer retried, and neither is one that already streamed text** (a second run would have doubled it on the card). After any other failure the plugin still re-resolves the endpoint once and retries.
- Timeouts, the "truncated" handling (`finish_reason: length` stays a result with the existing hint) and the non-streaming calls (command "Transcribe active note", context menu, provider API) are unchanged: 120 s idle, 600 s to the first chunk, 900 s without a stream. There are no timeout settings to migrate.
- The English notice for a request deviation now ends with “Request” (curly quotes) instead of „Request“.
- New error text when no vision endpoint is available: "No vision endpoint is available (…)." / "Kein Vision-Endpunkt verfügbar (…)."

### Removed

- `src/request_text.ts` and the `request.dev.*` / `request.*` / `settings.endpoints.*` / `settings.source.*` texts (the Kit supplies them), the plugin-owned chat client wrapper and transports, and `cachedProbe` in `src/http.ts`.

## [0.27.1] — 2026-10-03

### Changed

- The changelog is now written entirely in English.
- Internal design notes moved out of the repository; the user documentation is unchanged.

## [0.27.0] — 2026-09-30

### Changed

- **Sampling profiles for the `transform` mode.** Every request now sends the temperature and family-specific sampling values (top_p, top_k, …) from the shared profile tables instead of only the thinking switch. The model family comes from the LLM Endpoint Manager or is guessed from the model name; the backend (LM Studio, Open WebUI, …) is detected once per endpoint and cached for 30 s. The new section **Settings → Request** shows what is sent and what actually takes effect, lets you override single values per model family, and lists the last request and any deviations seen this session (e.g. "the model thought although thinking is off"). A hint notes that with the verdigado setup only `verdigado-think` accepts images.
- **The thinking switch is now a four-level setting.** The sidebar button is the shared Kit control (label "Thinking: off / low / …", `aria-pressed`); "Level picker in chat" turns it into a dropdown. The always-on hint and the name-based tooltip are gone — the family now decides whether thinking can be turned off. Models that cannot turn it off show "Thinking: always on".
- **Migration.** The old `suppressThinking` flag becomes the thinking level: `true` → off, `false` (the old default, thinking ran) → "low", so nothing changes for existing installs; new installs start with the profile default "off". The field is removed from `data.json` on the next save. Deviation from recipe 3 of the sampling plan: there is no legacy temperature to migrate, because this plugin never sent one.
- The request is sent under the model's resolved name (alias applied); results still show the name the server reports.

### Removed

- `reasoning_toggle.ts` (`thinkToggleView`, `effectiveSuppress`) and the `.img2md-think-toggle` styles, replaced by the Kit control. Kit modules added: `request-section`, `request-session`, `thinking-control`, `collapsible` (Kit pin unchanged at 0.45.0).

### Fixed

- Settings tab: opening it never renders empty on first open (the refresh-on-open hook rebuilds directly instead of going through the native `update()`).

## [0.26.0] — 2026-09-30

### Added

- The GitHub release now also carries a ready-to-unpack `image-to-markdown.zip` (the plugin folder with `main.js`, `manifest.json` and `styles.css`) and a `checksums.sha256` file. For a manual install, download the zip and unpack it into `.obsidian/plugins/` instead of creating the folder and saving three files by hand.

### Changed

- Kit chat client 0.44.0 (no user-visible change).
- Kit vendoring bumped to `obsidian-kit` 0.45.0 (`shortcuts-bridge` pinned to 0.45.1): pulls in `pure/ocr-provider` and `obsidian/shortcuts-bridge` for the upcoming Apple-shortcut OCR path (no user-visible change yet — not wired in). The 0.45.1 pin fixes an upstream lint violation (`obsidianmd/prefer-window-timers`) in `shortcuts-bridge` via an injectable clock port.
- Provider API v1 (`extractText(vaultPath) → Text`, Kit contract `ocr-provider`) added as a thin adapter (`src/ocr_provider.ts`), now wired to `main.ts`/`app.plugins.plugins["image-to-markdown"].api`.

### Added

- **New text recognition path alongside the vision model: Apple Shortcuts (on-device OCR)** — settings: path choice, shortcut name (default "Extract Text (Obsidian)"), timeout (default 30 s, mandatory: a deleted shortcut never answers). v1 without PDF, no streaming, no LLM endpoint. Wired into the sidebar view: with this path the result card fills at once instead of live; errors (timeout, "busy", shortcut error) appear in the existing card error state. New how-to "Use the Apple Shortcut OCR path" (docs/manual/how-to.md) + settings reference, linking to the central guide `jkaindl.de/uplink/apple-shortcuts`.

## [0.25.0] — 2026-09-26

### Changed

- **The chat path now runs through the Kit chat client** (`createChatClient` from `obsidian-kit` 0.43.0, XHR transport with `requestUrl` as fallback) instead of the plugin's own `fetch` client. Visible consequences: (1) **A silent server is cut off**: after 2 minutes without data, and 10 minutes before the first byte (model loading, large image) — previously the request hung without any deadline. (2) **Error messages carry the reason**: instead of "Vision HTTP 400" it now reads "The endpoint answered with HTTP 400: Invalid url." (server message from the body), plus dedicated sentences for "not reachable", "stopped answering" and "input too long for the context window" (English/German). (3) **An HTTP 200 response that is neither a stream nor a completion** (such as a proxy's error page) is now an error carrying the response text instead of a silently empty transcript. (4) **Origin refusal**: if a local server rejects the stream call because of the Obsidian origin, the plugin repeats the request once without a stream (`requestUrl`) and sticks with that for this endpoint — the card then fills at once instead of live. (5) The non-streaming calls (vision test, transcription without a card) also run through the Kit client. Unchanged: message shape with image part, `suppressThinking` parameter, abort (Stop), `finish_reason: length` with or without text.
- **Kit pin `obsidian-kit` 0.43.0** (previously 0.41.1): `endpoint-list` CSS in `styles.css` brought to the 0.43.0 state (child selectors for the row frame, new classes for the key hint and extra line). `chat-client`, `chat-transport` and `clock` newly vendored; the plugin's own `sse.ts` (`streamSSE`) is gone, `think.ts` is now called `think-splitter.ts` as in the Kit.

### Added

- GUI smoke G1–G3 (with `--with-model`): streaming against a real endpoint (multiple chunks, abort via signal, HTTP error with message); endpoint and model via `I2M_SMOKE_ENDPOINT` / `I2M_SMOKE_MODEL`.

## [0.24.0] — 2026-09-26

### Changed

- **Endpoints come from the LLM Endpoint Manager when it is installed** (Kit `endpoint-source`, `obsidian-kit` 0.41.1, `code-kit` 0.7.0 newly vendored, capability `vision`). The Manager takes precedence; the local endpoint list stays as a fallback and is unchanged while the Manager is missing or off. Visible consequences: (1) With the Manager, the settings tab shows the block "Endpoints come from the LLM Endpoint Manager" (endpoint choice, model choice, import of the local endpoints into the Manager) instead of the local endpoint list; the global vision model row is then hidden, while the local list and `visionModel` stay stored. (2) New setting `choice` (`endpointId`, `model`) holds the choice against the Manager; old `data.json` files without `choice` load unchanged. With the Manager, the sidebar model picker writes to `choice.model`, otherwise still to `visionModel`. (3) If the Manager reports no endpoint, there is no local fallback — the sidebar shows "not connected". (4) **Even without the Manager, the model of an endpoint row now takes effect**: it beats the global `visionModel` (Kit rule `choice.model → row model → visionModel`); previously the row selection appeared in the UI but was not read at call time.

### Added

- **Help row at the top of the settings** with links to the documentation and the issue tracker (Kit `help-setting`, `obsidian-kit` 0.43.0, only this file vendored).
- **Export folder in the settings** — new setting with folder autocomplete for the target folder of new transcript/description notes; empty = previous behavior (next to the source note).

### Fixed

- **The thinking switch now shows its state even without color** (UI-STANDARD §8, state button) — `aria-pressed` was missing entirely, a locked (always-on thinker) switch carried only `aria-disabled` instead of a native `disabled`. Now brought up to standard: `aria-pressed` follows the state on every render, `disabled` is now the native button property, the icon switches `brain` ↔ `brain-cog` (on/off instead of always `brain`). Visible button text is unchanged (sidebar width fix from 0.10.1).
- **"Create note" did not stay the bottommost element of the card after feedback rounds** — the chat input for refinement feedback was moved behind the version history, so the write button of the last round ended up above it instead of below.
- **A removed and re-added endpoint kept showing "not reachable" in the model field**, although the server was running (the status icon was correct) — the model list cache was not invalidated when a URL was removed/re-added.

### Internal

- **Kit pin `obsidian-kit` 0.34.1 → 0.35.0** (code-kit stays 0.6.0) via `tools/sync-kit.sh` — wave 2 of the plugin orchestration. Only header stamps/`VENDOR.json` changed, no behavior change in the vendored modules; gate before/after green (521/521 tests, 0 lint errors/warnings).
- **Streaming answer area (UI-STANDARD §8) remains a deliberate in-house build** — the existing deviation declaration in `AGENTS.md` §UI-Abweichungen was switched to the key `**stream-area**` expected by the root check (`tools/ui_adoption_check.py`) (pure format fix, no change to the substance of the rationale: `img_to_md_view.ts` renders `N` simultaneously active cards, each with its own thought block/version history, a composition that `buildStreamArea` — ONE answer area per prompt — does not map).

## [0.23.0] — 2026-09-03

### Added

- **A transcript note cut off at the token limit now says so itself** — `truncated: true` in the frontmatter. The sidebar card has shown the hint since 0.20.0, but the card lives only for the session: whoever opens the note later saw an incomplete transcript that looks like a complete one. Like the other keys, the key can be renamed in the settings (frontmatter mapping) and moves along with a mapping migration.

  **The key is written only for `true`, never as `false`.** Its absence means "complete **or** unknown" — notes written before this version know nothing about their completeness, and a `false` would be a promise nobody can redeem for them. If a truncated note is transcribed again later and is then complete, the key disappears again; a leftover `true` would be worse than a gap, because it is a statement.

## [0.22.0] — 2026-09-02

### Changed

- **An endpoint that answers `/v1/models` with HTTP 200 but returns no model list is now treated as unreachable and skipped.** Previously the endpoint row in the settings correctly warned ("answers, but is not an OpenAI-compatible endpoint") — and the plugin took exactly that endpoint anyway, because the resolution used a weaker notion of "reachable" (only the HTTP status). The display thus warned about an error the plugin then committed itself: the transcription ran into a silently empty result. That is the documented LM Studio case (wrong path → HTTP 200 with an error body).

  **What this means for existing configurations:** only "HTTP 200 without a `data` array" is affected. A server without `/v1/models` (404) already counted as unreachable before, and an **empty** model list stays valid — a freshly set up MLX with no models in the cache therefore does not drop out of the selection. Measured before the change: LM Studio, Ollama, MLX and llama.cpp all return a `data` array.

## [0.21.0] — 2026-09-02

### Changed

- **The endpoint list in the settings is now the shared building block from `obsidian-kit`** instead of a plugin-specific row UI. Visibly, this brings per endpoint a **model field** (override; empty = global model), **one-click presets** for LM Studio and Ollama, a **"try first"** button, a line with the endpoint's **role** ("active" / "reachable — fallback 2" / "not reachable — skipped") and non-blocking hints for suspicious addresses (missing port, missing scheme).

### Fixed

- **An API key could end up at the wrong endpoint.** If an entry was deleted and right afterwards — before the list was redrawn — a field of another row was left, the input was booked onto the entry that had **moved up**. The window for this was real, because the redraw only comes after pinging all endpoints (seconds with a dead endpoint). The Kit building block locks the rows in the meantime.
- **The reachability icon now says what is going on** instead of just being red or green: "Connection refused", "Hostname unknown", "Access denied — key missing or invalid" or "Answers, but is not an OpenAI-compatible endpoint". The latter is the documented LM Studio case (wrong path → HTTP 200 with an error body), which previously looked like a reachable endpoint and ran into a silently empty transcript.
- **An endpoint once measured as offline no longer stays that way for the whole session.** The model lists are discarded when the settings are closed; whoever starts their LLM server and opens the settings again sees the new state.

### Behavior note

- **When opening the settings, the plugin now queries the model list of every entered endpoint**, not only on click — needed for the per-row model field. If an entry carries an API key of a hosted provider, a `/v1/models` request is thereby sent there without further action. **No images and no note contents** are transmitted. Whoever does not want that removes the entry in question from the list.

## [0.20.0] — 2026-08-30

### Fixed

- **The first click on the ribbon icon now really opens the sidebar.** If the right pane was collapsed — the normal state of a freshly set-up vault — the view was created at 0×0 pixels: the command reported success, nothing visibly happened, and only a second click opened it. The cause was a missing `revealLeaf` in the first-open path (the branch for an already existing view had it). No unit test found this, but the first run of the new GUI smoke against a real Obsidian — it is not a statement about state, but about visibility.

- **A transcript truncated at the token limit no longer ends silently.** Reasoning models sometimes spend their entire response budget on thinking and then deliver a few characters or nothing at all — measured on 2026-08-14: 921 characters of thoughts, 15 characters of transcript. The card still counted as finished, without any message; to users it looked like "the plugin recognized nothing". The server does report it (`finish_reason: "length"`), and the SSE parser already read it — the transport discarded it one level above. Now the chain carries it all the way to the sidebar: a truncated card shows "Cut off at the token limit — incomplete" and can still be created (the partial text is valid), and if no text arrived at all, the error message names the limit instead of "Empty transcript". Applies to transcribing, describing, PDF pages and the command path without the sidebar.

### Changed

- **"Copied" now appears only once copying really happened.** The success message previously came unconditionally after the write operation. If the clipboard refuses — loss of focus or missing permission, the normal case on Android and in an unfocused window —, you read "Copied" with an empty clipboard.
- **If copying fails, the plugin now says so.** Previously nothing visibly happened in this case. New message "Konnte nicht in die Zwischenablage kopieren" (EN: "Could not copy to clipboard").

### Internal

- **`diff`, `error_body` and `clipboard` now come from `obsidian-kit` 0.27.0 instead of local code.** The local `src/diff.ts` is deleted (it was the canonical source of the Kit version and byte-identical to it), `parseErrorEnvelope` in `vision_client.ts` has become a thin adapter over the Kit module. New: `tools/sync-kit.sh` (renews the vendor tree) and one `VENDOR.json` each in `src/vendor/kit/` and `src/vendor/kit-obsidian/`, which hold the pin in one place instead of per file header. Not user-visible apart from the two points above; a third, unobservable change concerns the error-message cascade (`message` now wins over `detail`, visible only with an error body containing both fields).

### Documentation

- **Image standard (2026-08-16).** Both READMEs embed with `<img width>` instead of Markdown syntax — otherwise the container determines the width, and GitHub, Forgejo and the store page differ in width. `settings.png` and `refine.png` are rightly tall (one long page per image) and appear as a 380-px preview from `docs/images/thumbs/` with a link to the full resolution. Three images carried dead whitespace from the simulated tall capture window (in `describe-mode.png` 871 px **in the middle of the image**) and were cropped; four were over or near the 400-KB budget and were recompressed (folder 3.3 → 1.9 MB). Four figures in the manual were embedded twice. Checked with `npm run shots:check` (newly wired up) as well as against GitHub and Forgejo.

- **Screenshots (CORE-META-03).** `docs/images/` now contains **all 15** assets named in the capture contract; the READMEs (EN/DE) carry hero + gallery, the manual its figures. Captured against a throwaway demo vault via Obsidian's debug port, with specially created material (two text sheets, a schema, a three-page PDF) — nothing private, nothing third-party. Two assets needed a special route: `tutorial-lmstudio.png` (window outside Obsidian, captured by hand and retouched — the LAN address replaced by `localhost`) and `diff-modal.png` (the dialog could not be triggered automatically; the note was also **not** overwritten in the process — no silent overwriter). Both have been present since 2026-08-14.
- **Capture contract corrected.** The editor entry "Image → Markdown" hangs on the `editor-menu` event: a right-click on the *rendered* image opens Obsidian's file menu and does not contain it. The cursor must be on the embed source line.

## [0.19.0] — 2026-08-08

### Added

- **API key per endpoint.** Each row of the endpoint list now carries its own, optional key (password field next to the address). This allows local and hosted providers to stand in **one** fallback chain — previously only local worked, because there was no way to set an `Authorization` header. Local servers remain untouched: without a key, no header goes out either. The key reaches **all** network paths, explicitly including the ping and the vision capability probe — otherwise a hosted endpoint would count as unreachable and be silently skipped.

### Fixed

- **Gemma models were wrongly shown as "No vision".** The name heuristic knew only the Ollama spelling `gemma3`; LM Studio's `google/gemma-3-4b-it` and the entire Gemma 4 series fell through, although both are multimodal. `google/gemma-3-1b-it` and `-270m` correctly remain text-only. The fix lives in obsidian-kit 0.25.1, newly vendored here.
- A `null` response from an endpoint made the capability probe abort with a `TypeError`, instead of simply meaning "no metadata" (likewise Kit 0.25.1).

### Internal

- Endpoint entries are `EndpointConfig` objects instead of bare strings (vendored `obsidian-kit#0.25.1` `pure/endpoint_config`). Old `data.json` states — both the ancient single field `visionEndpoint` and the string list — are migrated on load.
- `check-no-nul-bytes.mjs` is part of the test chain (drift-audit 2026-08-05, omitted back then because of a feature branch).

## [0.18.0] — 2026-08-07

### Added

- **From Obsidian 1.13 on, the settings appear in the settings search.** Anyone searching there for "PDF", "endpoint" or "frontmatter" now finds this plugin's rows directly, instead of having to scroll through the tab. On 1.13 Obsidian also renders the settings itself — visible in a real number field (with bounds 1–500) instead of a text field.

### Internal

- **Dual-track settings tab following the Kit pattern:** `getSettingDefinitions()` is from now on the only definition; for Obsidian < 1.13 (`minAppVersion` is 1.8.7) `display()` draws the same structure with the classic `Setting` API — via the vendored Kit walker `renderSettingDefinitions` (obsidian-kit 0.25.0). No second definition tree that can drift apart. Stateful rows (endpoint list with live reachability, asynchronously populated model dropdown, vision test, category list, the migration-triggering frontmatter fields) remain `render` hatches: one code that runs unchanged in both paths.

## [0.17.1] — 2026-08-07

### Internal

- **Store compliance: `prefer-create-el`.** Ten `createEl("span")` calls in the sidebar view now use `createSpan()`. The two offscreen-canvas places (PDF page render, vision test image) use the free function `createEl("canvas")` instead of `activeDocument.createElement` — the same-named *Node* method attaches the element to the node and throws `HierarchyRequestError` for a document, while the free function returns the required detached element.
- **Lint reproduces the store review completely again:** `eslint-plugin-obsidianmd` raised from 0.3.0 to 0.4.1. The older version did not know the rule, so the local run looked clean while the store scan reported warnings.

## [0.17.0] — 2026-08-07

### Changed

- **The thinking toggle recognizes more models that cannot be switched off.** Previously it knew two name patterns, now twelve model families. If you choose a model that presumably always thinks (`deepseek-r1`, `qwq`, `magistral` …), the hint "This model presumably always thinks — turning it off probably has no effect" appears in the toggle's tooltip.

  **The button remains operable:** the detection changes only the label, never the behavior. Locking still happens exclusively for `gpt-oss`/`harmony` — they actually reject the turn-off parameters, whereas the others swallow them as ineffective. A name guess should not disable a working button, especially since local models carry freely chosen names. The visible label of the button is unchanged, so the sidebar stays narrow.

### Internal

- **Capability detection now comes from `obsidian-kit`** (0.21.0) instead of a plugin-own copy: the module lives as a vendored copy under `src/vendor/kit/capabilities.ts`, `src/capabilities.ts` has shrunk to an adapter that projects out the vision axis. The same heuristic previously lay twice under the development umbrella — in `vault-rag` in full, here as a vision-only fork with byte-identical lists. No behavior change to the vision display.

## [0.16.0] — 2026-07-27

### Added

- **Rename frontmatter keys vault-wide after the fact:** If you change a key of the frontmatter mapping in the settings (e.g. `kind` → `type`), the plugin offers to carry the **existing** transcript, PDF and description notes across the whole vault along with it. Beforehand, a dialog shows a **preview per affected note** (line-by-line diff) and asks for confirmation **twice**: "Migrate & apply", "Apply without migration" (only the setting takes effect, notes stay as they are) or "Cancel" (the change is discarded). Non-destructive — foreign frontmatter fields and the note text remain untouched, notes with a key conflict are safely skipped, and a closing report states "N migrated · M failed · K conflicts". Closes the gap open since 0.13.0, where keys changed after the fact made existing notes undiscoverable (duplicate risk).

## [0.15.3] — 2026-07-26

### Changed

- **Original transcription scrolls along equally:** It is now the first block in the scrollable refinement history (instead of being pinned at the top) — same structure as the refinements, scrolls together with them.
- **Footer:** "Discard results" (grey) on the left, on the right a colored **"Apply"** button that writes the latest version.

## [0.15.2] — 2026-07-26

### Changed

- **Refinement history unified:** Each refinement is now built exactly like the original transcription — version with **[Copy]** and **[Create note]** below it. You write the version you want directly (no separate "Select" any more); the redundant "Original / Use this version" row has been removed. The feedback input field now always sits at the **bottom** (chat style), instead of in the middle of the history.

## [0.15.1] — 2026-07-25

### Changed

- **Refinement history tidied up:** Each refinement is now a clearly delimited card with a title, a collapsible thinking process and a uniform font size; the original and the selection "Use this version" are cleanly separated instead of squeezed together. The thinking process can also be expanded **while** thinking; a setting lets you choose whether it starts expanded or collapsed by default.

### Fixed

- **View "reset" on clicks in the sidebar:** A click in the sidebar (e.g. on the thinking process) could make the result cards disappear. Fixed — the view is now only rebuilt on a **real note change**, not on every focus change.

## [0.15.0] — 2026-07-25

### Changed

- **Refining as a chat history:** Each refinement is now appended at the bottom as its own entry (instead of replacing the text in place) — with a visible thinking process (Thinking) and a scrollable history. You can compare the versions and freely choose **any** of them as the version to write (replaces the previous "Back").

## [0.14.1] — 2026-07-25

### Changed

- **Clearer write buttons:** The card button is named "Update note" instead of "Create note" when it overwrites an existing note (e.g. after a refinement). The bulk button "Create all" now only appears when there are actually several notes to create — with a single result the one card button is enough (no confusing duplication).

## [0.14.0] — 2026-07-23

### Added

- **LLM feedback refinement (#7):** Iteratively refine transcript cards in the sidebar via prose feedback ("tables as GFM", "heading level wrong"). Conversational history per card (the model sees the original + previous rounds), one step can be undone; text-only, also works after writing (writing again via the existing diff gate).

### Fixed

- **Description of a PDF:** The generated description note now carries the source key `source_pdf` (instead of `source_image`) — consistent with the transcript notes. The recognition of existing descriptions was never affected.

## [0.13.0] — 2026-07-12

### Added

- **Image description mode:** Besides "Transcribe" there is now a **"Describe"** mode (switch at the top of the sidebar). Instead of extracting text from an image, it produces a **description** — ideal for images with little text (photos, diagrams, whiteboards), so that you can **find them again** via search (e.g. vault-rag) even though no text is in them. The description note is **non-destructive** (your image in the source note stays untouched), shows **image and description together** (index card) and carries a **category** (from a configurable taxonomy) plus free **tags** — both editable in the card before you save. Transcript and description of the same image can **coexist** independently.
- **Configurable frontmatter mapping:** All frontmatter keys of the generated notes (and the type value) can be adapted in the settings to your own vault schema (e.g. `kind` → `type`) — applies uniformly to transcript, PDF and description notes. *(Renaming existing notes vault-wide after the fact follows in a later release.)*

### Changed

- The former prompt preset "Describe image" has been removed — its purpose now lives as a first-class feature in the new Describe mode (old setting is automatically migrated to "Default").

## [0.12.0] — 2026-07-12

### Added

- **Results survive a note change:** A finished transcribed result in the sidebar that has not yet been accepted is no longer lost when you switch notes in between, collapse the sidebar or open another view. If you return to the source in the same session, the provisional result is back (remembered per source file). A new button **"Discard results"** explicitly clears it away; transcribing the same source again replaces it. After an Obsidian restart it is gone (the source is available anyway → transcribe again).

## [0.11.0] — 2026-07-12

### Added

- **Selective diff apply:** The overwrite dialog now shows a checkbox in front of each changed spot. By default all are ticked (confirming applies everything as before) — but you can deliberately untick individual changes to keep the old version at that spot. This way you mix the good new and the proven old lines per note, instead of just "all or nothing". If you untick every change, the note stays unchanged (nothing is written).

### Fixed

- **Shifted comparison in the overwrite dialog:** If the Obsidian Linter had inserted a blank line between frontmatter and image/PDF embed, the embed line wrongly stayed in the comparison — which shifted the entire line comparison by one line and set the wrong passages against each other. The embed is now reliably hidden regardless of such blank lines, and the comparison aligns correctly again.

## [0.10.1] — 2026-07-11

### Fixed

- **Narrower sidebar:** Model picker, preset and the Thinking toggle crowded into one row and forced the sidebar unnecessarily wide. The model picker now gets its own row (room for long model names), preset and Thinking toggle share the row below — the sidebar stays narrow.

## [0.10.0] — 2026-07-11

### Added

- **Thinking toggle in the sidebar:** A switch next to the model picker turns off the "thinking" (reasoning) of hybrid models — handy when a large reasoning model otherwise thinks for a long time and you need the result faster. The state is kept (default: on). Models that cannot be switched off (e.g. gpt-oss/harmony) show "always on" and remain unchanged.

## [0.9.1] — 2026-07-07

### Fixed

- **Diff gate no longer misses manual note edits:** If an already overwritten transcript note is edited by hand and the same source is then overwritten again in the same session, the diff dialog now appears again (instead of silently discarding the changes). To do so, the gate compares the actual note content instead of merely remembering whether the note was already touched in this session.
- **CRLF notes no longer lose frontmatter on overwrite:** Notes with Windows line endings (`\r\n`) now keep `source_image`/`source_note`/`created` on override, instead of losing them through a silent fallback.

## [0.9.0] — 2026-07-07

### Added

- **Diff before overwriting:** If a transcription overwrites an already existing transcript note (opt-in "Override"), a dialog first shows a line-by-line diff (old ↔ new) and lets you confirm or cancel — a safety net for the only operation that replaces existing notes. Cancelling leaves the old note untouched. In-session repeats (e.g. filling in failed PDF pages) continue to run without a prompt. The `+`/`-` markers in the diff are readable independent of color (accessibility for red-green color blindness).

## [0.8.0] — 2026-06-30

### Added

- **Born-digital PDFs use the embedded text:** If a PDF page has a real text layer (exported slides, papers, text PDFs), its exact text is sent to the model and formatted to Markdown — instead of OCRing a rendered image. Faster and without OCR errors. Scan/figure pages automatically fall back to the vision model. Can be switched off (setting "Use embedded PDF text").

## [0.7.0] — 2026-06-30

### Added

- **Prompt presets:** Next to the model picker in the sidebar, a preset selector — "Default" (your editable prompt) plus fixed modes for **Tables → Markdown**, **Handwriting**, **Math → LaTeX**, **Source code** and **Describe image**. The choice is kept (sticky). With a local vision model the prompt is the most important quality lever — the presets switch the mode per run without a detour through the settings.

## [0.6.1] — 2026-06-28

### Fixed

- **No more silent gaps in PDF transcripts:** If a page of a multi-page PDF failed (e.g. because the local model aborted midway), it previously vanished without a trace from the merged note — the note looked complete although pages were missing, and the `pages` value was wrong. Now a visible notice appears at that spot ("Page N — transcription failed"), and the page range in the frontmatter honestly corresponds to the transcribed range.

### Added

- **Re-transcribe failed pages:** Every failed card now has a "Retry" button; in the footer "Retry failed" appears as soon as there are errors. A page that succeeds on retry is cleanly merged into the same note on the next create (no duplicate, nothing is lost).
- **Clear error messages from the vision server:** If the local server responds with an error in the body (e.g. LM Studio: "model X is not loaded") instead of a real HTTP error, the real message is now shown instead of a generic "empty transcript".

## [0.6.0] — 2026-06-28

### Changed

- **Smoother streaming in the sidebar:** The transcription cards are now only updated incrementally while streaming instead of being completely rebuilt on every token. No more flicker and no more scroll jumps — noticeable especially on mobile devices; the thought block keeps its open/closed state.
- **Tidied-up sidebar look (theme-faithful):** The thought block now carries a `brain` icon instead of an emoji, long file names are truncated in the middle in the card header, the "Create note" button has an icon, and the spacing in the header area is calmer. The font remains determined entirely by the Obsidian theme (no font override).

## [0.5.1] — 2026-06-26

### Fixed

- **Endpoint input:** Typing into the endpoint field created a separate, incomplete entry per keystroke (`l`, `lo`, `loc`, …) instead of a single one. List editing is now applied only when the field is left (blur) — one field = one entry.

### Added

- **Delete endpoint:** Every endpoint row has its own delete button (trash can). The reachability status icon (`circle-check`/`circle-x`) on the left remains display-only.

## [0.5.0] — 2026-06-25

### Added

- **Endpoint fallback list:** instead of a single vision endpoint, an ordered list can be configured — the plugin pings it in order and automatically uses the **first reachable one** (re-resolved on sidebar refresh and, with one retry, after a failed call). This way a single synced config works across several devices and networks: e.g. `localhost:1234` (the device running LM Studio) first, then a LAN address such as `192.0.2.10:1234` (LAN IP, reachable from iPhone/iPad via WireGuard). The settings tab has a dynamic endpoint field per entry (an empty field at the end = "Add new"; clearing a field removes the entry when you leave it), each with a reachability icon per field (circle-check / circle-x / loading circle + title text). The active endpoint is highlighted. The sidebar shows **"connected via \<endpoint\>"** instead of just the status. Migration: an existing `visionEndpoint` field in `data.json` is automatically migrated to `visionEndpoints` — existing configurations keep working without manual intervention.

- **Active file as source (stage 3):** if the active file is itself an image or a PDF (i.e. not a note, but the media file displayed directly in Obsidian), the sidebar shows this file as a single entry with the label **"diese Datei"** (DE) or **"this file"** (EN) and treats it as a transcription source. PDFs: page range selectable as usual; images: a single card. The transcript note is created at the **"Default location for new notes"** (`app.fileManager.getNewFileParent`), since there is no source note next to which it could be placed. The frontmatter contains no `source_note` field (there is no source note); `source_pdf`/`source_image`, `created` and `transcribed_by` (for PDFs also `pages`) are retained. The source file is **not modified** (no embed replacement). Idempotency and override work as usual: an already transcribed file shows "✓ Transcript exists → open"; override overwrites the existing note. Sidebar only — the command "Transcribe images of the active note" and the context menu still apply only to notes with embeds.

## [0.4.2] — 2026-06-24

### Changed

Accessible status display (no change to transcription):

- Connection and model status are distinguished by icon **shape** (`circle-check` connected · `circle-x` offline · `circle-slash` model not loaded · `loader` checking) instead of by color alone — readable even with red-green color blindness (WCAG 1.4.1, redundant encoding of shape + text + color).
- `minAppVersion` remains 1.8.7.

## [0.4.1] — 2026-06-24

### Changed

Maintenance release for conformance with the Obsidian community plugin review (no user-visible functional changes):

- Settings re-render goes through a private method instead of `display()`, which has been deprecated since Obsidian 1.13 — `minAppVersion` remains 1.8.7, behavior unchanged.
- `authorUrl` in the manifest points to the author's homepage (jkaindl.de).
- Installation docs switched to the community plugins search (BRAT instructions removed, since the plugin is now listed).

## [0.4.0] — 2026-06-24

### Added

- **Model transparency:** a refresh icon next to both model pickers (sidebar + settings) reloads the model list — useful when an external process has switched the loaded model of the local backend (MLX/LM Studio). After every transcription the sidebar automatically aligns the selection with the model actually used (`response.model`). A green checkmark next to the dropdown shows whether the selection is loaded in the backend; the refresh gives visible feedback ("N models loaded").

- **Linked sources:** plain links to images/PDFs (`[[x.pdf]]`, `[text](x.pdf)` without `!`) are now also recognized as sources and transcribed; the link in the text remains unchanged (unlike embeds, which are replaced by the transcript). The sidebar marks such entries with "linked".

## [0.3.0] — 2026-06-23

### Added

- **Backlink idempotency:** The sidebar detects an already existing transcript note for a source (via backlink index + `source_pdf`/`source_image` frontmatter filter) and shows "exists → open" instead of transcribing again. Only notes whose frontmatter points to the source file via `source_pdf` / `source_image` count — a mere body embed (e.g. `![[datei.pdf]]`) is not enough (frontmatter filter is load-bearing).
- **Override option:** A checkbox in the sidebar forces a repeated transcription; the plugin then overwrites the existing transcript note and keeps the complete existing frontmatter (only `transcribed_by`/`pages` + body are replaced).

### Changed

- **PDF render scale** (`pdfRenderScale`) is now a slider (range 1.0–4.0, step 0.5) instead of a free text field — direct, bounded adjustment of the render resolution.

## [0.2.0] — 2026-06-22

### Added

- **PDF embed transcription:** embedded PDFs are transcribed page by page via the sidebar.

  Page range selectable (default: all), one transcript note per PDF, the PDF embed is replaced.

  Limits: `pdfMaxPages` (configurable) and `pdfRenderScale` (smaller on mobile, protects against OOM). Implemented via a bundled pdf.js worker (blob URL, no CDN, fully offline).
- **Configurable PDF page separator** (`pdfPageSeparator`): a dropdown selects how pages are separated in the merged transcript note — five options: "Obsidian comment %% Page N %% (hidden in reading view)" (default), "Heading ## Page N", "Horizontal rule ---", "Page break (HTML, for export)" and "None (seamless text)".
- **Localized title suffix** for transcript notes: "(transcript)" for images and "(PDF transcript)" for PDFs (follows the UI language).

## [0.1.3] — 2026-06-22

### Added

- GitHub Actions release pipeline (`.github/workflows/release.yml`): builds the plugin on a SemVer tag, generates **build provenance attestations** for `main.js`/`manifest.json`/`styles.css` and publishes the GitHub release. Runs on the GitHub mirror side (BRAT/registry).

## [0.1.2] — 2026-06-22

### Fixed

- Live streaming now uses `activeWindow.fetch` (injected stream transport) instead of the global `fetch` — satisfies the Obsidian lint rule `no-restricted-globals` without `eslint-disable` (which the community review does not allow). Behavior unchanged.
- README: "Coming soon" placeholder in the community plugins section replaced with real install instructions.

## [0.1.1] — 2026-06-22

Submission readiness for the Obsidian community registry (lint/API conformance).

### Changed

- `minAppVersion` raised to **1.8.7** (official `getLanguage()` API instead of 1.4.0 with a fallback).
- Non-streaming network calls go through Obsidian's `requestUrl` (via dependency injection; the pure core stays obsidian-free). Live streaming still uses `fetch` — `requestUrl` only returns the complete response and cannot stream token by token.

### Fixed

- Obsidian plugin lint clean: no more `no-unsupported-api` violations, `activeDocument` instead of `document`, no floating promises / unsafe `any` assignments / unnecessary type assertions.

### Development

- `eslint` + `eslint-plugin-obsidianmd` + `npm run lint` — reproduces the community review checks locally.

## [0.1.0] — 2026-06-21

First release. Split out of [vault-rag](https://git.jkaindl.de/jkaindl/vault-rag) 0.2.0.

### Added

- **Sidebar view** with image selection, live streaming transcription (thought block for reasoning models, copy button) and note creation per image or "Create all".
- **Commands** "Transcribe images of the active note" (batch) and "Open sidebar".
- **Editor context menu** "Image → Markdown" for the image under the cursor.
- Shared SSE streaming transport; `VisionClient` with `ping`/`listModels` for the model picker and connection status.
- Non-destructive & idempotent: one transcript note per image, the image embed is replaced.
- **Settings QoL:** large, resizable prompt textarea; connection status dot + "Test connection"; "Vision capability" display with an active "Test vision" button; "Load models" fallback when offline.
- **Vision capability detection** (`capabilities.ts`): name heuristic + metadata probe against Ollama (`/api/show`) and LM Studio (`/api/v1/models`, `/api/v0/models`).
- **Bilingual interface (English/German):** all user-visible strings follow the language setting of Obsidian. English is canonical, German is the translation; the language is detected once when the plugin loads, so a change takes effect after a plugin reload. The bundled default vision prompt is localized too; brand and control strings ("Image → Markdown", "IMG → MD", "Stop") remain unchanged.
- `npm run deploy` (env-controlled via `$OBSIDIAN_PLUGIN_DIR`).

### Fixed

- Sidebar view now survives a plugin reload/update (no more leaf detach in `onunload`).
