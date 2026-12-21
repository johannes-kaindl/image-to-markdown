/**
 * Aufnahme-Treiber fuer `docs/images/` — faehrt den Vertrag aus `docs/images/README.md` gegen eine LAUFENDE Zweitinstanz.
 *
 * Es wird KEIN Modell geladen: die Antworten kommen vom zentralen LLM-Stub (`tools/obsidian-cdp/llm-stub.ts`) auf
 * `http://localhost:1235`, und der Endpunkt steht in den Einstellungen des Plugins. Die Bilder zeigen die Oberflaeche,
 * nie die Qualitaet einer Modellantwort. Der Modellname ist nur Beschriftung (aus ihm folgen die Denkstufen).
 *
 * Aufgenommen werden alle Bilder bis auf `tutorial-lmstudio.png` (zeigt LM Studio, nicht Obsidian).
 *
 * ## Aufruf
 *
 * Der ganze Lauf mit frischem Profil: `tools/obsidian-cdp/messlauf.sh` (Dach), davor der Lock (`--exclusive focus`),
 * mit `export REPO=image-to-markdown PORT=<port> RUNNER=shots SETUP_BEFEHL='npm run shots -- --setup'`.
 *
 * ```bash
 * npm run build && npm run shots -- --setup                    # Vault aus docs/images/fixture/ bauen
 * npm run shots -- --port <port>                               # alle Bilder (Zweitinstanz laeuft schon)
 * npm run shots -- --port <port> --only hero.png,refine.png    # einzelne nachziehen
 * npm run shots -- --list                                      # Liste der Motive
 * ```
 *
 * ## Fallstricke
 *
 * - **Die Sitzung des Auftrags-Fensters lebt im Plugin**, nicht im Fenster: vor jedem Motiv wird das Plugin neu geladen,
 *   sonst erbt ein Bild die Runden des vorigen.
 * - **Ein Lauf "mitten im Strom"** ist eine Stub-Antwort mit `haengtNach`: sie bleibt stehen, bis das Rezept abbricht.
 * - **Hohe Inhalte** (Ergebnis, Runden, Fusszeile) brauchen ein simuliert hohes Fenster (`withMetrics`), sonst rollt die
 *   Leiste und der Ausschnitt zeigt nur die obere Haelfte.
 * - **Die Einstellungen sind ein eigenes Fenster** (seit Obsidian 1.13), ihre Unterseiten werden dort angeklickt.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, exit } from "node:process";

import {
  attachTo, bereiteInstanzVor, Cdp, clearNotices, openExisting, pollUntil, rechtsklickMenue, requireUntil,
  requireVisible, schliesseEinstellungen, schliesseMenue,
} from "../../../tools/obsidian-cdp/cdp.js";
import { startLlmStub, zerlege, type Antwort, type LlmStub } from "../../../tools/obsidian-cdp/llm-stub.js";
import { boxAround, boxOf, capture, setWindowSize, withMetrics, writeShot, type Rect } from "../../../tools/obsidian-cdp/shot.js";
import { buildVault, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";

const PLUGIN_ID = "image-to-markdown";
const REPO_NAME = "image-to-markdown";
const VIEW_TYPE = "image-to-markdown-view";
const SIDEBAR = `.workspace-leaf-content[data-type='${VIEW_TYPE}']`;
const STUB_PORT = 1235;
const MODELL = "qwen/qwen3.6-27b";
const CAPTURE_WIDTH = 1200;
const THUMB_WIDTH = 380;
const FENSTER_B = 1200;
const FENSTER_H = 860;
/** Hoehe des simulierten Fensters fuer Motive, die die ganze Leiste zeigen. */
const HOCH = 2400;
const CHUNK = 10;

const q = (s: unknown): string => JSON.stringify(s);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ── Stub-Antworten (generisch, englisch, passend zum Material in docs/images/fixture/) ──────────────────────────────

const PDF_SEITEN = [
  "# Trail handbook\n\n## Before you go\n\nCheck the hut warden's board at the trailhead. It carries the only current word on the upper traverse; the printed times assume the saddle route is open.\n\nWater is reliable up to marker 7 and nowhere above it. **Carry two litres from the crossing.**",
  "## Stages and times\n\n| Stage | Distance | Time |\n| --- | --- | --- |\n| Trailhead to marker 7 | 4.2 km | 1 h 05 |\n| Marker 7 to the saddle | 2.8 km | 1 h 40 |\n| Saddle to the hut | 1.1 km | 0 h 25 |\n\nTimes are for a loaded pack in dry conditions. Add half an hour to the middle stage once the snow line drops below the saddle.",
  "## At the hut\n\nTwelve bunks, no warden outside the season. The stove works; the chimney damper sticks and needs a firm pull.\n\n- Leave the shutters closed and the door barred\n- Sign the book by the door",
];
const REZEPT = "# Trail porridge\n\nServes two, one pot.\n\n- Warm the water before the oats go in\n- Stir for four minutes over a low flame\n- Add the fruit off the heat\n\n| Ingredient | Amount |\n| --- | --- |\n| Rolled oats | 160 g |\n| Water | 500 ml |\n| Dried apricots | 60 g |\n| Salt | 1 pinch |";
const REZEPT_NEU = "# Trail porridge\n\nServes two, one pot.\n\n1. Warm the water before the oats go in\n2. Stir for four minutes over a low flame\n3. Add the fruit off the heat\n\n| Ingredient | Amount |\n| --- | --- |\n| Rolled oats | 160 g |\n| Water | 500 ml |\n| Dried apricots | 60 g |\n| Salt | 1 pinch |";
const FEEDBACK = "Number the steps";
const BESCHREIBUNG = "CATEGORY: Diagram\nTAGS: water cycle, hydrology, schematic\n---\nA schematic of the water cycle: five labelled boxes (Ocean, Evaporation, Cloud, Precipitation, Runoff) joined by arrows that show the direction of transport. A note below says the arrows do not indicate volume.";
const DENKEN_SEITE = "The page has a text layer. It lists stages with distance and time, so a GFM table is the right shape. The remark about the snow line stays a paragraph below it.";
const DENKEN_REZEPT = "A recipe card: a title, a short subtitle, three steps as a bullet list and a two-column ingredient table. I keep the wording and the units exactly as written.";
const DENKEN_NEU = "The steps are in order already, so turning the bullets into a numbered list is enough. Nothing else changes.";
const DENKEN_BILD = "This is a diagram rather than a page of text, so I describe what it shows and pick the category Diagram.";

/** Das vorhandene Transkript aus dem Fixture mit zwei getrennten Aenderungen: der Prüf-Dialog zeigt dafür zwei Karten. */
const FELDNOTIZ_NEU = "# Ridge survey — 14 August\n\nWind held from the north-west all morning. Cloud base sat well below the saddle, so the upper traverse stayed out of sight until noon.\n\n- Snow line: 1 840 m, receding\n- Stream crossing at marker 7: passable, ankle deep\n- Hut roof: two sheets lifted, needs a second look\n\n| Segment | Distance | Time |\n| --- | --- | --- |\n| Trailhead to marker 7 | 4.2 km | 1 h 05 |\n| Marker 7 to saddle | 2.8 km | 1 h 50 |\n| Saddle to hut | 1.1 km | 0 h 25 |";
const antwort = (text: string, reasoning: string): Antwort => ({ text, reasoning, laenge: CHUNK, model: MODELL });
/** Eine Antwort, die nach `anteil` des Textes stehen bleibt: der Lauf "mitten im Strom". */
function haengt(text: string, reasoning: string, anteil: number): Antwort {
  const nach = zerlege(reasoning, CHUNK).length + Math.ceil(zerlege(text, CHUNK).length * anteil);
  return { text, reasoning, laenge: CHUNK, haengtNach: nach, model: MODELL };
}

let stub: LlmStub;
let outDir = "docs/images";

// ── Zustand herstellen ──────────────────────────────────────────────────────────────────────────────────────────────

/** Plugin neu laden (die Sitzung lebt im Plugin), Endpunkt auf den Stub, Denkstufe an, Modus Transkribieren. */
async function frisch(cdp: Cdp): Promise<void> {
  await clearNotices(cdp);
  await cdp.evaluate(`
    const id = ${q(PLUGIN_ID)};
    // Erst die Sitzung verwerfen: Schliessen mit ungeschriebenen Runden oeffnet sonst die Rueckfrage "Discard them?" ueber jedem folgenden Bild.
    const alt = app.workspace.getLeavesOfType(${q(VIEW_TYPE)})[0]?.view?.desk;
    if (alt) { alt.panelHost.abortAll(); await alt.panelHost.discard(); }
    for (const l of app.workspace.getLeavesOfType(${q(VIEW_TYPE)})) l.detach();
    let p = app.plugins.plugins[id];
    p.settings.visionEndpoints = [{ url: ${q(`http://localhost:${STUB_PORT}`)}, model: ${q(MODELL)} }];
    p.settings.choice = {};
    p.settings.mode = "transcribe";
    p.settings.request.thinking = { ...(p.settings.request.thinking || {}), transform: "medium" };
    await p.saveSettings();
    await app.plugins.disablePlugin(id);
    await app.plugins.enablePlugin(id);
    await new Promise((r) => setTimeout(r, 500));
    p = app.plugins.plugins[id];
    p.llm.invalidate();
    await p.llm.resolve({ force: true });
    return true;
  `);
  stub.antworten([]);
}

async function breite(cdp: Cdp, px: number): Promise<void> {
  await cdp.evaluate(`app.workspace.leftSplit.collapse(); app.workspace.rightSplit.expand(); return true;`);
  await sleep(700);
  await cdp.evaluate(`app.workspace.rightSplit.setSize(${px}); return true;`);
  await requireUntil(cdp, `Math.abs(app.workspace.rightSplit.containerEl.getBoundingClientRect().width - ${px}) <= 2`, `Seitenleiste wird nicht ${px} px breit`, 5000, 150);
  await sleep(400);
}

/** Notiz oeffnen, Seitenleiste dazu, warten bis ihre Liste `zeilen` Eintraege hat und die Modellzeile steht. */
async function leiste(cdp: Cdp, notiz: string, px: number, zeilen: number): Promise<void> {
  if (!(await openExisting(cdp, notiz, "preview"))) throw new Error(`${notiz} liess sich nicht oeffnen`);
  await cdp.evaluate(`await app.commands.executeCommandById(${q(PLUGIN_ID + ":open-sidebar")}); return true;`);
  await breite(cdp, px);
  await requireUntil(cdp, `document.querySelectorAll(${q(`${SIDEBAR} .img2md-item`)}).length === ${zeilen}`, `${notiz}: die Liste hat nicht ${zeilen} Eintraege`, 15_000, 250);
  await requireUntil(cdp, `!!document.querySelector(${q(`${SIDEBAR} .okit-model-bar select`)}) && /connected via/.test(document.querySelector(${q(`${SIDEBAR} .img2md-status-row`)})?.textContent || "")`, "Seitenleiste ist nicht verbunden", 15_000, 250);
  await sleep(900);
}

const klick = async (cdp: Cdp, selektor: string): Promise<void> => {
  const ok = await cdp.evaluate<boolean>(`const el = document.querySelector(${q(selektor)}); if (!el || el.disabled) return false; el.click(); return true;`);
  if (!ok) throw new Error(`Nicht klickbar: ${selektor}`);
  await sleep(300);
};
const senden = (cdp: Cdp): Promise<void> => klick(cdp, `${SIDEBAR} .okit-prompt-panel-send`);

/** Haken eines Listeneintrags entfernen (Auswahl auf die uebrigen beschraenken). */
const abwaehlen = (cdp: Cdp, name: string): Promise<void> => klick(cdp, `${SIDEBAR} .img2md-check[aria-label='${name}']`);

/** Warten, bis der Lauf zu Ende ist und die Vorschau eine Karte mit `text` zeigt. */
async function fertig(cdp: Cdp, text: string): Promise<void> {
  await requireUntil(cdp, `(() => {
    const stop = document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-stop`)});
    const karte = document.querySelector(${q(`${SIDEBAR} .img2md-card .img2md-text`)});
    return !!stop && stop.classList.contains("is-hidden") && !!karte && karte.textContent.includes(${q(text)});
  })()`, `Lauf ohne Ergebnis mit „${text}“`, 20_000, 250);
  await sleep(900);
}

/** Warten, bis der Strom steht: die Stub-Antwort haengt, der laufende Absatz hat Text. */
async function steht(cdp: Cdp): Promise<void> {
  await requireUntil(cdp, `(document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-stream`)})?.textContent || "").length > 80`, "Kein Text im Strom", 20_000, 250);
  let vorher = -1;
  for (let i = 0; i < 20; i++) {
    const jetzt = await cdp.evaluate<number>(`return (document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-stream`)})?.textContent || "").length;`);
    if (jetzt === vorher) break;
    vorher = jetzt;
    await sleep(400);
  }
}

async function abbrechen(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`(document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-stop-all:not(.is-hidden)`)}) || document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-stop:not(.is-hidden)`)}))?.click(); return true;`);
  stub.trenneAlle();
  await sleep(500);
}

// ── Aufnehmen ───────────────────────────────────────────────────────────────────────────────────────────────────────

async function schreibe(cdp: Cdp, name: string, rect: Rect, opts: { thumb?: boolean } = {}): Promise<void> {
  if (await cdp.evaluate<boolean>(`return !!document.querySelector(".modal-container:not(.mod-dim-none) .modal:not(.mod-settings)");`)) {
    throw new Error(`${name} — ein Dialog liegt ueber der Oberflaeche`);
  }
  await zeigeStandardPort(cdp);
  const png = await capture(cdp, rect, 2);
  const hinweis = await writeShot(cdp, name, png, { outDir, captureWidth: CAPTURE_WIDTH, thumbWidth: THUMB_WIDTH, ...opts });
  console.log(`  ${hinweis} (${Math.round(rect.width)} x ${Math.round(rect.height)} CSS-px)`);
}

/** Der Stub hört auf :1235, README und Handbuch nennen :1234: nur in der Darstellung ersetzen, der gespeicherte Wert bleibt. */
async function zeigeStandardPort(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    const von = ${q(`localhost:${STUB_PORT}`)}, zu = "localhost:1234";
    const lauf = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = lauf.nextNode(); n; n = lauf.nextNode()) if (n.nodeValue.includes(von)) n.nodeValue = n.nodeValue.split(von).join(zu);
    for (const i of document.querySelectorAll("input")) if (i.value.includes(von)) i.value = i.value.split(von).join(zu);
    return true;
  `);
}

/** Streifen der Seitenleiste in voller Breite: von der Oberkante von `von` bis zur Unterkante von `bis`. */
async function streifen(cdp: Cdp, von: string, bis: string, rand = 10): Promise<Rect> {
  const leaf = await boxOf(cdp, SIDEBAR);
  const a = await boxOf(cdp, `${SIDEBAR} ${von}`);
  const b = await boxOf(cdp, `${SIDEBAR} ${bis}`);
  if (!leaf || !a || !b) throw new Error(`Ausschnitt nicht bestimmbar: ${von} bis ${bis} (leaf ${!!leaf}, von ${!!a}, bis ${!!b})`);
  const y = Math.max(0, a.y - rand);
  return { x: leaf.x, y, width: leaf.width, height: b.y + b.height + rand - y };
}

/** Das Fenster hoch simulieren, damit die Leiste ohne Rollen steht. */
async function hoch<T>(cdp: Cdp, fn: () => Promise<T>): Promise<T> {
  return withMetrics(cdp, FENSTER_B, HOCH, async () => {
    await sleep(900);
    return fn();
  });
}

// ── Motive ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** PDF: Seite 1 fertig, Seite 2 mitten im Strom, Seite 3 wartet. */
async function pdfLauf(cdp: Cdp, px: number): Promise<void> {
  await frisch(cdp);
  await leiste(cdp, "Trail handbook.md", px, 1);
  stub.antworten([antwort(PDF_SEITEN[0]!, DENKEN_SEITE), haengt(PDF_SEITEN[1]!, DENKEN_SEITE, 0.65), antwort(PDF_SEITEN[2]!, DENKEN_SEITE)]);
  await senden(cdp);
  await requireUntil(cdp, `document.querySelectorAll(${q(`${SIDEBAR} .img2md-queue-item.is-done`)}).length === 1 && document.querySelectorAll(${q(`${SIDEBAR} .img2md-queue-item.is-running`)}).length === 1`, "PDF-Warteschlange kommt nicht auf Seite 2", 30_000, 250);
  await steht(cdp);
}

async function hero(cdp: Cdp): Promise<void> {
  await pdfLauf(cdp, 520);
  await sleep(1200);
  const box = await boxOf(cdp, ".workspace");
  if (!box) throw new Error("hero.png — kein Workspace");
  await schreibe(cdp, "hero.png", box);
  await abbrechen(cdp);
}

async function pdfStreaming(cdp: Cdp): Promise<void> {
  await pdfLauf(cdp, 600);
  await hoch(cdp, async () => schreibe(cdp, "pdf-streaming.png", await streifen(cdp, ".okit-prompt-panel-actions", ".okit-prompt-panel-stream", 6)));
  await abbrechen(cdp);
}

async function pdfSidebar(cdp: Cdp): Promise<void> {
  await frisch(cdp);
  await leiste(cdp, "Trail handbook.md", 600, 1);
  await requireUntil(cdp, `document.querySelector(${q(`${SIDEBAR} .img2md-pdf-to`)})?.value === "3"`, "Seitenbereich des PDF fehlt", 15_000, 250);
  await schreibe(cdp, "pdf-sidebar.png", await streifen(cdp, ".img2md-mode-row", ".okit-prompt-panel-actions", 6));
}

async function existsOpen(cdp: Cdp): Promise<void> {
  await frisch(cdp);
  await leiste(cdp, "Field notes.md", 500, 2);
  await requireUntil(cdp, `!!document.querySelector(${q(`${SIDEBAR} .img2md-exists-open`)})`, "Kein vorhandenes Transkript angezeigt", 15_000, 250);
  await schreibe(cdp, "exists-open.png", await streifen(cdp, ".img2md-item", ".img2md-item", 2));
}

async function tutorialSidebar(cdp: Cdp): Promise<void> {
  await frisch(cdp);
  await leiste(cdp, "Tutorial.md", 560, 3);
  await schreibe(cdp, "tutorial-sidebar.png", await streifen(cdp, ".img2md-status-row", ".okit-prompt-panel-actions"));
}

async function thinkingToggle(cdp: Cdp): Promise<void> {
  await frisch(cdp);
  await leiste(cdp, "Tutorial.md", 470, 3);
  const zeile = await boxOf(cdp, `${SIDEBAR} .okit-model-bar`, 6);
  if (!zeile) throw new Error("thinking-toggle.png — keine Modellzeile");
  const png = await capture(cdp, zeile, 2);
  console.log(`  ${await writeShot(cdp, "thinking-toggle.png", png, { outDir, captureWidth: 900, thumbWidth: 450 })} (${Math.round(zeile.width)} x ${Math.round(zeile.height)} CSS-px)`);
}

/** Den Rezeptzettel transkribieren, fertiges Ergebnis. */
async function rezeptLauf(cdp: Cdp): Promise<void> {
  await frisch(cdp);
  await leiste(cdp, "Tutorial.md", 600, 3);
  await abwaehlen(cdp, "water-cycle.png");
  stub.antworten([antwort(REZEPT, DENKEN_REZEPT)]);
  await senden(cdp);
  await fertig(cdp, "Trail porridge");
}

async function sidebarStreaming(cdp: Cdp): Promise<void> {
  await rezeptLauf(cdp);
  await hoch(cdp, async () => schreibe(cdp, "sidebar-streaming.png", await streifen(cdp, ".okit-prompt-panel-queue", ".okit-prompt-panel-ways", 4)));
}

async function thinkingBlock(cdp: Cdp): Promise<void> {
  await rezeptLauf(cdp);
  await klick(cdp, `${SIDEBAR} .img2md-card details > summary`);
  await hoch(cdp, async () => {
    const box = await boxAround(cdp, [`${SIDEBAR} .img2md-card`], 6);
    if (!box) throw new Error("thinking-block.png — keine Karte");
    await schreibe(cdp, "thinking-block.png", box);
  });
}

async function refine(cdp: Cdp): Promise<void> {
  await rezeptLauf(cdp);
  stub.antworten([antwort(REZEPT_NEU, DENKEN_NEU)]);
  await cdp.evaluate(`const el = document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-input`)}); el.value = ${q(FEEDBACK)}; el.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
  await senden(cdp);
  await requireUntil(cdp, `(document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-rounds`)})?.textContent || "").includes(${q(FEEDBACK)})`, "Keine zweite Runde nach dem Nachbessern", 20_000, 250);
  await fertig(cdp, "Warm the water");
  await hoch(cdp, async () => schreibe(cdp, "refine.png", await streifen(cdp, ".okit-prompt-panel-input", ".okit-prompt-panel-ways"), { thumb: true }));
}

async function describeMode(cdp: Cdp): Promise<void> {
  await frisch(cdp);
  await leiste(cdp, "Water cycle.md", 600, 1);
  await cdp.evaluate(`const b = [...document.querySelectorAll(${q(`${SIDEBAR} .img2md-mode-btn`)})].find((x) => x.textContent === "Describe"); b.click(); await new Promise((r) => setTimeout(r, 600)); return true;`);
  stub.antworten([antwort(BESCHREIBUNG, DENKEN_BILD)]);
  await senden(cdp);
  await fertig(cdp, "schematic of the water cycle");
  await requireUntil(cdp, `document.querySelector(${q(`${SIDEBAR} .img2md-category`)})?.value === "Diagram"`, "Kategorie fehlt", 10_000, 250);
  await hoch(cdp, async () => schreibe(cdp, "describe-mode.png", await streifen(cdp, ".img2md-mode-row", ".okit-prompt-panel-ways", 6)));
}

async function contextMenu(cdp: Cdp): Promise<void> {
  await frisch(cdp);
  await cdp.evaluate(`app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse(); return true;`);
  await sleep(700);
  if (!(await openExisting(cdp, "Tutorial.md", "source"))) throw new Error("Tutorial.md liess sich nicht oeffnen");
  await cdp.evaluate(`const l = app.workspace.getMostRecentLeaf(app.workspace.rootSplit); const s = l.getViewState(); s.state.mode = "source"; s.state.source = true; await l.setViewState(s); return true;`);
  await sleep(900);
  // Der Menue-Eintrag erscheint nur, wenn der Cursor in der Zeile mit der Einbettung steht; ein synthetischer Rechtsklick setzt ihn nicht.
  await cdp.evaluate(`const ed = app.workspace.activeEditor.editor; const n = ed.getValue().split("\\n").findIndex((z) => z.includes("recipe-card.png")); ed.setCursor({ line: n, ch: 4 }); ed.focus(); return true;`);
  await sleep(400);
  const zeile = `.workspace-split.mod-root .cm-line[data-shot]`;
  await cdp.evaluate(`const el = [...document.querySelectorAll(".workspace-split.mod-root .cm-line")].find((e) => e.textContent.includes("recipe-card.png")); el.setAttribute("data-shot", "1"); return true;`);
  await rechtsklickMenue(cdp, zeile);
  const markiert = await cdp.evaluate<boolean>(`const it = [...document.querySelectorAll(".menu .menu-item")].find((e) => /Image → Markdown/.test(e.textContent || "")); if (!it) return false; it.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); it.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true })); it.classList.add("selected"); return true;`);
  if (!markiert) throw new Error("context-menu.png — der Eintrag „Image → Markdown“ fehlt im Menue");
  await sleep(400);
  const box = await cdp.evaluate<Rect>(`
    const leaf = document.querySelector(".workspace-split.mod-root .view-content").getBoundingClientRect();
    const menu = document.querySelector(".menu").getBoundingClientRect();
    const zeilen = [...document.querySelectorAll(".workspace-split.mod-root .cm-line")].filter((e) => e.textContent.trim());
    const erste = zeilen[0].getBoundingClientRect();
    const letzte = zeilen[zeilen.length - 1].getBoundingClientRect();
    const x = Math.max(leaf.left, erste.left - 40);
    const y = Math.min(erste.top, menu.top) - 24;
    const rechts = Math.min(leaf.right, Math.max(menu.right + 40, x + 600));
    const unten = Math.max(menu.bottom, letzte.bottom) + 24;
    return { x, y, width: rechts - x, height: unten - y };
  `);
  await schreibe(cdp, "context-menu.png", box);
  await schliesseMenue(cdp);
}

/** Der Prüf-Dialog vor dem Überschreiben eines vorhandenen Transkripts: zwei Änderungen, die zweite abgelehnt. */
async function reviewChanges(cdp: Cdp): Promise<void> {
  await frisch(cdp);
  await leiste(cdp, "Field notes.md", 560, 2);
  await klick(cdp, `${SIDEBAR} .img2md-check[aria-label='field-notes.png']`);
  stub.antworten([antwort(FELDNOTIZ_NEU, DENKEN_REZEPT)]);
  await senden(cdp);
  await fertig(cdp, "Ridge survey");
  await klick(cdp, `${SIDEBAR} .okit-prompt-panel-accept`);
  const modal = ".modal.okit-change-review-modal";
  await requireUntil(cdp, `document.querySelectorAll(${q(`${modal} .okit-review-reject`)}).length >= 2`, "Prüf-Dialog ohne zwei Änderungen", 15_000, 250);
  await cdp.evaluate(`document.querySelectorAll(${q(`${modal} .okit-review-reject`)})[1].click(); await new Promise((r) => setTimeout(r, 500)); document.activeElement?.blur(); return true;`);
  await clearNotices(cdp);
  await sleep(600);
  const box = await boxOf(cdp, modal);
  if (!box) throw new Error("review-changes.png — kein Dialog");
  await zeigeStandardPort(cdp);
  const png = await capture(cdp, box, 2);
  console.log(`  ${await writeShot(cdp, "review-changes.png", png, { outDir, captureWidth: CAPTURE_WIDTH, thumbWidth: THUMB_WIDTH })} (${Math.round(box.width)} x ${Math.round(box.height)} CSS-px)`);
  await cdp.evaluate(`document.querySelector(${q(modal)})?.parentElement?.querySelector(".modal-close-button")?.click(); await new Promise((r) => setTimeout(r, 400)); return true;`);
}

/** Einstellungen: die Uebersicht (`settings.png`) und die Unterseite „Frontmatter mapping“. */
async function einstellungen(cdp: Cdp, port: number, vault: string, nur: Set<string>): Promise<void> {
  await frisch(cdp);
  await cdp.evaluate(`app.setting.open(); app.setting.openTabById(${q(PLUGIN_ID)}); await new Promise((r) => setTimeout(r, 900)); return true;`);
  const fenster = await attachTo("settings", port, vault);
  if (!fenster) throw new Error("Kein Einstellungen-Fenster gefunden");
  const motiv = async (name: string): Promise<void> => {
    const hoehe = await fenster.evaluate<number>(`const el = document.querySelector(".vertical-tab-content"); return el ? Math.ceil(el.scrollHeight) + 120 : 0;`);
    if (!hoehe) throw new Error(`${name} — kein Inhaltsbereich`);
    await withMetrics(fenster, 1000, Math.max(hoehe, 700), async () => {
      await sleep(700);
      const box = await fenster.evaluate<Rect>(`
        const el = document.querySelector(".vertical-tab-content");
        const r = el.getBoundingClientRect();
        // Auf den Inhalt kappen: im hohen Fenster ist der Behaelter so hoch wie die Simulation.
        const unten = Math.max(...[...el.querySelectorAll(".setting-item, .setting-group")].map((k) => k.getBoundingClientRect().bottom));
        // Der Kopf der Unterseite (Zurueck, Titel) liegt ueber dem Inhaltsbereich.
        const kopf = [...document.querySelectorAll(".modal-header, .vertical-tab-header-title, .setting-page-header")]
          .map((k) => k.getBoundingClientRect()).filter((k) => k.height > 0 && k.left >= r.left - 1 && k.bottom <= r.top + 1);
        const erste = Math.min(...[...el.querySelectorAll(".setting-item, .setting-group")].map((k) => k.getBoundingClientRect().top));
        const oben = kopf.length ? Math.min(...kopf.map((k) => k.top)) : Math.max(r.top, erste - 16);
        return { x: r.x, y: oben, width: r.width, height: Math.min(unten + 20, r.bottom) - oben };
      `);
      await schreibe(fenster, name, box);
    });
  };
  try {
    await sleep(1200);
    if (nur.has("settings.png")) await motiv("settings.png");
    if (nur.has("frontmatter-mapping.png")) {
      const da = await fenster.evaluate<boolean>(`const z = [...document.querySelectorAll(".vertical-tab-content .setting-item")].find((x) => x.querySelector(".setting-item-name")?.textContent === "Frontmatter mapping"); if (!z) return false; z.click(); return true;`);
      if (!da) throw new Error("frontmatter-mapping.png — kein Eintrag „Frontmatter mapping“");
      const offen = await pollUntil<boolean>(fenster, `return /Source image key/.test(document.querySelector(".vertical-tab-content")?.textContent || "") ? true : null;`, 8000, 200);
      if (!offen) throw new Error("frontmatter-mapping.png — Unterseite ging nicht auf");
      await sleep(600);
      await motiv("frontmatter-mapping.png");
    }
  } finally {
    fenster.close();
    await schliesseEinstellungen(cdp);
  }
}

const MOTIVE: Record<string, (cdp: Cdp) => Promise<void>> = {
  "hero.png": hero,
  "pdf-sidebar.png": pdfSidebar,
  "pdf-streaming.png": pdfStreaming,
  "exists-open.png": existsOpen,
  "tutorial-sidebar.png": tutorialSidebar,
  "thinking-toggle.png": thinkingToggle,
  "sidebar-streaming.png": sidebarStreaming,
  "thinking-block.png": thinkingBlock,
  "refine.png": refine,
  "describe-mode.png": describeMode,
  "context-menu.png": contextMenu,
  "review-changes.png": reviewChanges,
};
const EINSTELLUNGS_MOTIVE = ["settings.png", "frontmatter-mapping.png"];

/** Vault aus dem getrackten Fixture herstellen. Wegwerfware: der Inhalt kommt vollstaendig aus `docs/images/fixture/`. */
function setup(): void {
  const vaultDir = stagingVaultDir(REPO_NAME);
  const log = buildVault({ repoRoot: cwd(), vaultDir, fixtureDir: "docs/images/fixture", pluginId: PLUGIN_ID, generator: "make-assets.mjs" });
  // Der Endpunkt steht VOR dem ersten Start auf dem Stub: der ausgelieferte Wert (:1234) waere ein echter Server auf diesem Rechner.
  const pluginDir = join(vaultDir, ".obsidian", "plugins", PLUGIN_ID);
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(join(pluginDir, "data.json"), JSON.stringify({ visionEndpoints: [{ url: `http://localhost:${STUB_PORT}`, model: MODELL }] }, null, 2));
  console.log(`Vault: ${vaultDir}`);
  for (const zeile of log) console.log(" ·", zeile);
}

async function main(): Promise<void> {
  const args = argv.slice(2);
  const flag = (name: string): string | undefined => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? undefined : args[i + 1];
  };
  const alle = [...Object.keys(MOTIVE), ...EINSTELLUNGS_MOTIVE];
  if (args.includes("--setup")) { setup(); return; }
  if (args.includes("--list")) { console.log(alle.join("\n")); return; }

  const port = Number(flag("port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 9222) {
    throw new Error("--port <1024-65535> ist Pflicht (Port deiner Zweitinstanz, nie 9222).");
  }
  const vault = flag("vault") ?? REPO_NAME;
  outDir = flag("out") ?? outDir;
  const nur = new Set(flag("only")?.split(",") ?? alle);
  const unbekannt = [...nur].filter((n) => !alle.includes(n));
  if (unbekannt.length) throw new Error(`Unbekanntes Motiv: ${unbekannt.join(", ")} (siehe --list)`);

  stub = await startLlmStub({ port: STUB_PORT, models: [MODELL], takt: 5, standard: { text: "Stub", model: MODELL } });
  let cdp: Cdp | null = null;
  const fehler: string[] = [];
  try {
    cdp = await Cdp.attach(port, vault);
    await requireVisible(cdp);
    const vor = await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: vault, sprache: "en" });
    console.log(`Instanz: ${vor.hinweis}`);
    await setWindowSize(cdp, FENSTER_B, FENSTER_H);

    for (const [name, motiv] of Object.entries(MOTIVE)) {
      if (!nur.has(name)) continue;
      try {
        await motiv(cdp);
      } catch (e) {
        fehler.push(`${name}: ${(e as Error).message}`);
        console.log(`  ROT ${name}: ${(e as Error).message}`);
        await abbrechen(cdp).catch(() => undefined);
      }
    }
    if (EINSTELLUNGS_MOTIVE.some((n) => nur.has(n))) {
      try {
        await einstellungen(cdp, port, vault, nur);
      } catch (e) {
        fehler.push(`Einstellungen: ${(e as Error).message}`);
        console.log(`  ROT Einstellungen: ${(e as Error).message}`);
      }
    }
    console.log(`Stub: ${q(stub.zaehler())}`);
  } finally {
    cdp?.close();
    await stub.stop();
  }
  if (fehler.length) throw new Error(`${fehler.length} Motiv(e) nicht aufgenommen:\n  ${fehler.join("\n  ")}`);
}

await main().catch((fehler: Error) => { console.error(fehler.message); exit(1); });
