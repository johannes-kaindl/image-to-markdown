# Security Policy

## Supported Versions

Security updates are provided for the most recently released version of Image to Markdown. Older versions do not receive backported fixes — please update to the latest release.

| Version | Supported          |
| ------- | ------------------ |
| latest release | :white_check_mark: |

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues.

Instead, report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement, and we will keep you informed as the fix progresses.

## Data Handling / Scope

Image to Markdown sends data to one place, the endpoint you choose. That is its core security property:

- **Image data is sent only to the endpoint you configure or choose.** When you transcribe an image, the plugin builds a multimodal request to the OpenAI-compatible Vision endpoint set in the plugin settings (default `http://127.0.0.1:1234`); it can be on your machine, in your network, or a hosted provider. For a PDF page with a text layer the page text is sent instead of an image. Nothing is sent anywhere else.
- **The Apple Shortcut path is the other way out, and you switch it on.** With "Text extraction path" set to "Apple Shortcut", an image (not a PDF page) is not sent to an endpoint: the plugin hands its vault path to the Shortcuts app and takes the text back. What happens to the image there is decided by the Shortcut you installed.
- **The one cloud route is opt-in and explicit.** If the LLM Endpoint Manager plugin has a Claude (Anthropic API) entry, you can choose that entry by hand in the model row or the settings; then your images go to Anthropic. "Automatic" never picks a Claude entry, even when it is first in the manager's list, and without the manager the plugin has no such route.
- **No telemetry.** The plugin does not collect usage data or phone home.
- **What is read from an image or PDF goes into your note as text.** A picture or a diagram from the web in it stands there as text with its address, so opening the note does not load it. Links stay links, and your own pictures stay. Program code with web addresses can stand changed in the note, and an address can be missing. Checked in Obsidian 1.16.2 on a Mac, in reading view and live preview; not checked on iPhone, iPad or Android. Notes written by earlier versions stay as they are.
- **Nothing goes to the cloud or to third parties unless you enter or choose such an endpoint.** No analytics, no remote logging.
- **The trust anchor is the server you point the plugin at.** The security of your data rests on that server. To keep images on your machine, run it locally (for example LM Studio, Ollama, or an MLX server).

If you have questions about the plugin's data handling beyond what is described here, the same private contact above applies.
