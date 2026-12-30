---
plugin: image-to-markdown
bereich: how-to
summary: "Each entry starts with what you see — the wording is the plugin's own English text — then the cause and what to do."
---

# Troubleshooting

Each entry starts with what you see — the wording is the plugin's own English text — then the cause and what to do. If yours is not here, see [Getting help](#getting-help).

## Vision LLM offline

> Vision LLM offline — check the settings

**Cause:** the sidebar could not reach any address under **Vision endpoints**. In the settings each row shows its own status; the wording says why:

| Row status | Meaning |
|---|---|
| Connection refused — server not running or wrong port. | The server is off, or the port in the address is wrong. |
| Unknown host — typo in the address? | The host name does not resolve. |
| Timed out — network unreachable. | The machine is not reachable from here. |
| Answers, but is not an OpenAI-compatible endpoint. | Something answers, but it does not return a model list. Check the address — LM Studio listens on `:1234`, an MLX server on `:8080`. |
| Access denied — API key missing or invalid. | The server wants an API key. Enter it on that row. |

A note below a row can say why its key is not sent:

| Note below the row | Meaning |
|---|---|
| Key belongs to another server | The address changed since the key was entered on this device. Enter the key again, or press **Use it here too** if the new server is meant to get it. |
| Key missing on this device | The entry uses a key that this device has not stored, or its keychain is locked. Enter it in that row. |

**Fix:** start the server and load a vision model, then press **Test connection** under **Settings → Image to Markdown**. Enter the base address only, for example `http://127.0.0.1:1234`, without a trailing `/v1`. A row that says "Address needs http:// or https://" or "Local LLM servers almost always need a port (e.g. :1234)" is telling you what is missing.

## The chosen endpoint cannot be used

> The chosen endpoint is switched off in the LLM Endpoint Manager. Switch it on there, or pick another one in this plugin's settings.

or that it no longer exists, or needs an API key that isn't stored yet.

**Cause:** you chose this endpoint yourself, so no other one steps in for it and no image is sent.

**Fix:** switch the endpoint on or enter its key in the LLM Endpoint Manager, or pick another one (or "Automatic") in the sidebar's model row.

## Empty transcript

> Empty transcript

or, when you transcribed from the command palette: `Empty transcript: <image>`

**Cause:** the server answered, but returned no text — usually because the loaded model cannot read images.

**Fix:** under **Vision capability** press **Test vision**. "No vision" means the model cannot see; load a vision-capable model (for example Qwen2-VL) and press **Reload models** in the sidebar's model row.

## The model spent its budget on thinking

> Token limit reached before any text — the model spent its budget on thinking

**Cause:** a reasoning model used its whole token budget on thinking before it wrote the first character.

**Fix:** lower the thinking level (**Off** or **Low**) in the dropdown next to the model picker in the sidebar. A model whose list has no **Off** entry (gpt-oss, Gemma 4 in LM Studio) cannot be switched off (the lowest available level is sent) — use another model or raise its token limit in the server.

## The transcript is cut off

> Cut off at the token limit — incomplete

**Cause:** the model hit its token limit mid-answer. The partial text is kept and marked; the note it creates carries a `truncated` frontmatter key.

**Fix:** raise the token or context limit in the server, or transcribe a smaller page range.

## Format not supported (HEIC)

> Format .heic not supported (HEIC? iOS set to “Most Compatible”): photo.heic

**Cause:** vision models reject HEIC/HEIF, the iOS default. BMP is skipped for the same reason. The sidebar shows such a row greyed out with "— unsupported".

**Fix:** set the iPhone camera to **Most Compatible** or convert the image to PNG or JPG first.

## No images in the sidebar

> No transcribable content in this note.

**Cause:** the active note embeds no supported image or PDF. The sidebar always works on the note you have open.

**Fix:** open a note with an embedded image or PDF, or open the image or PDF file itself — then the sidebar treats *this file* as the source.

## PDF messages

> PDF has 84 pages (limit 50) — narrow the page range.

**Fix:** set the **from page** and **to page** fields on the PDF row, or raise **PDF max. pages per run** in the settings.

> PDF detected (scan.pdf) — transcribe PDFs in the sidebar.

**Cause:** the command **Transcribe images in the active note** handles images only.

**Fix:** open the sidebar (**Open sidebar**) and transcribe the PDF there.

> Page 7 — transcription failed

**Cause:** one page failed while the others succeeded; the marker sits in the merged note in the page's place.

**Fix:** transcribe that page again with the page range.

## Transcription failed

> Transcription failed (photo.png): The endpoint answered with HTTP 404: model not found

**Cause:** the server answered with an error. A wrong model name or a wrong address usually shows up here. The text after the status code is the server's own message.

Other messages you can meet here: “The endpoint is not reachable” (nothing listens at the address), “The endpoint stopped responding” (no data for two minutes while a response was running, or ten minutes before the first byte) and “The input is too long for the model's context window”.

**Fix:** press **Test connection**, check the model in the endpoint row, and use the retry button on the card.

> Image not found: photo.png

**Cause:** the embed points at a file that no longer exists in the vault.

## Nothing was overwritten

> Skipped — existing note kept

**Cause:** you re-transcribed an image that already has a transcript note and closed the dialog **Review changes** without applying. Re-transcribing never overwrites without that confirmation.

**Fix:** transcribe again and apply the changes you want.

## "… was not written: The note has changed in the meantime."

**Cause:** the note was edited (by you, by sync or by another plugin) between reading it and writing. Nothing was written.

**Fix:** write again; the dialog then compares against the current text.

## Notes are not recognised after changing frontmatter keys

> Mapping applied. 12 existing notes keep the old keys and won't be recognized (duplicate risk).

**Cause:** you renamed frontmatter keys under **Frontmatter mapping** and chose **Apply without migrating**. Existing transcripts are no longer found, so the row does not show "✓ transcript exists".

**Fix:** change the mapping again and choose **Migrate & apply** to rewrite the existing notes.

## Image to Markdown does not start

> Image to Markdown has not started, because its settings file cannot be read (…).

**Cause:** the plugin's `data.json` is damaged, only half synced or held by another program. Until it can be read, the sidebar, the settings and all other commands are missing. The file stays as it is. If you closed the notice, **Image to Markdown: Check settings file** in the command palette shows it again.

**Fix:** if a sync is still running or another program is using the file, let it finish. Otherwise restore the file from a backup or from the version history of Obsidian Sync. Image to Markdown then starts by itself.

If there is no good version, press **Start over with default settings** in the notice. Before you read an image, choose again how images are read, and your endpoint. Otherwise images go to the first available endpoint, even if they were read only on this device so far. Your synced devices get the new settings too. The damaged file stays in the plugin folder as `data-unreadable-….json`. It can contain passwords or tokens, so delete it when you no longer need it.

> Image to Markdown: The damaged settings file could not be renamed, so nothing was changed (…).

**Fix:** check whether the file is write-protected or in use by another program, then run **Image to Markdown: Check settings file** and try again.

## Getting help

Open an issue at [github.com/johannes-kaindl/image-to-markdown/issues](https://github.com/johannes-kaindl/image-to-markdown/issues). Include the exact message, the Obsidian version, which server and model you use, and whether **Test connection** passes.
