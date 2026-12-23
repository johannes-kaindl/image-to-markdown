/**
 * Aufnahmen für die Store-Bilder und den README-Clip (clipwerk). Die README-Bilder bleiben bei `shots.ts` (hell, Stub).
 * Vertrag: `docs/images/README.md` § Store listing. Gemeinsame Schritte (dunkel, Fenstermaß, Herkunft, Bild samt JSON, Sequenz,
 * Durchreicher): `tools/obsidian-cdp/` im Dach.
 *
 * ## Die Antworten sind echt
 *
 * Kein Stub: das Plugin spricht mit einem Vision-Modell in LM Studio. Der Treiber lädt es und entlädt nur, was er selbst geladen
 * hat; ist ein anderes Sprachmodell geladen, bricht er ab. Dazwischen steht nur der Durchreicher auf localhost (CORS-Kopfzeilen,
 * ohne die der Strom des Plugins ausbleibt). Kein Text wird bearbeitet.
 *
 * Zwei Fehlerarten, nie vermischt: **Modell daneben** (`Error`: Text oder Lauf passt nicht, neuer Anlauf, gezählt) und
 * **Treiber erkennt den Zustand nicht** (`ErkennungsFehler`: sofort rot, Abbruch, Fensterbild und HTML nach `LISTING_DIAGNOSE`).
 *
 * ```bash
 * npm run build && npm run shots -- --setup
 * # Zweitinstanz mit eigenem Profil und Port, Lock (Dach: tools/obsidian-cdp/messlauf.sh, RUNNER=listing)
 * npm run listing -- --port <port> --only messung           # 3 Anläufe, kein Bild, messung-<modell>.json
 * npm run listing -- --port <port> [--only <namen>]         # Aufnahmen; --list nennt die Namen
 * ```
 *
 * `LISTING_MODELL` wählt das Modell (Vorgabe `google/gemma-4-31b`).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { argv, cwd, env, exit } from "node:process";

import { type Cdp, attachTo, bereiteInstanzVor, closeExtraLeaves, pollUntil, requireVisible } from "../../../tools/obsidian-cdp/cdp.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { corsDurchreicher, type CorsDurchreicher } from "../../../tools/obsidian-cdp/cors-durchreicher.js";
import { bereichSetzen, dunkelBereit, herkunftAus, nimmMotiv, schriftAn, sequenzSchrift, type Herkunft, type Motiv } from "../../../tools/obsidian-cdp/listing.js";
import type { Schritt } from "../../../tools/obsidian-cdp/sequenz.js";
import { aufnehmen, ergebnisSchreiben } from "../../../tools/obsidian-cdp/sequenz-aufnahme.js";
import { capture, type Rect } from "../../../tools/obsidian-cdp/shot.js";
import { requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { CLIP, kurzName, lageAblegen, mussLaden, schriftImClip, textFehler, type GeladenesModell, type Textart, type VorhandenesModell } from "./listing-kern.js";

const PLUGIN_ID = "image-to-markdown";
const REPO_NAME = "image-to-markdown";
const VIEW = "image-to-markdown-view";
const SIDEBAR = `.workspace-leaf-content[data-type='${VIEW}']`;
const OUT_DIR = "out/listing";
const LISTING = "docs/images/fixture/listing";
const MODELL = env.LISTING_MODELL ?? "google/gemma-4-31b";
const KONTEXTLAENGE = 16384;
const DICHTE = 2;
const DICHTE_MOBIL = 4;
/** iPhone Pro Max, wie bei den Schwester-Plugins. */
const TELEFON: Rect = { x: 0, y: 0, width: 440, height: 956 };
const LEISTE = 340;
/** Breite Fassung zuerst (Notiz links, Leiste rechts); die schmale ist der Ausweichweg und läuft nur, wenn man sie nennt. */
const BREIT = { name: "transkribieren", breite: 760, hoehe: 316 };
const SCHMAL = { name: "transkribieren-schmal", breite: LEISTE, hoehe: 408 };
const MESSUNG = "messung";
/** Ab hier beginnt kein neuer Anlauf mehr; messlauf.sh bricht bei 900 s ab. */
const BUDGET_MS = 650_000;
const FRIST_LAUF_MS = 240_000;
const FEEDBACK = "Number the lines";
const KONFIG = ["theme", "cssTheme", "showRibbon", "readableLineLength", "showInlineTitle", "livePreview", "propertiesInDocument"];

const P = `app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]`;
const DESK = `app.workspace.getLeavesOfType(${JSON.stringify(VIEW)})[0]?.view?.desk`;
const START = Date.now();
const q = (s: unknown): string => JSON.stringify(s);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const ablage = (): string => env.LISTING_DIAGNOSE ?? join(cwd(), OUT_DIR);

/** Der Treiber liest die Oberfläche falsch oder findet eine Stelle nicht: kein neuer Anlauf, das Modell ist nicht schuld. */
class ErkennungsFehler extends Error {}

async function unerkannt(cdp: Cdp, was: string): Promise<ErkennungsFehler> {
  const html = await cdp.evaluate<string>(`return (document.querySelector(".workspace") ?? document.body).outerHTML;`).catch(() => "");
  const bild = await capture(cdp).catch(() => null);
  mkdirSync(ablage(), { recursive: true });
  writeFileSync(join(ablage(), "unerkannt.html"), html);
  if (bild) writeFileSync(join(ablage(), "unerkannt.png"), bild);
  return new ErkennungsFehler(was);
}

async function warte(cdp: Cdp, ausdruck: string, was: string, ms = 15_000): Promise<void> {
  if (!(await pollUntil<boolean>(cdp, `return (${ausdruck}) ? true : null;`, ms, 150))) throw await unerkannt(cdp, was);
}

// --- Modell ---------------------------------------------------------------------

const lms = (...a: string[]): string => execFileSync(join(homedir(), ".lmstudio", "bin", "lms"), a, { encoding: "utf-8", timeout: 300_000 });
const geladene = (): GeladenesModell[] => JSON.parse(lms("ps", "--json")) as GeladenesModell[];
const verzeichnis = (): VorhandenesModell[] => JSON.parse(lms("ls", "--json")) as VorhandenesModell[];
let ladezeitS: number | null = null;

/** Lädt das Modell, wenn keines geladen ist; liefert, was am Ende zurückzunehmen ist. */
function modellBereit(): () => void {
  if (!mussLaden(MODELL, geladene(), verzeichnis())) { console.log(`Modell ${MODELL} war schon geladen`); return () => undefined; }
  const t0 = Date.now();
  lms("load", MODELL, "--identifier", MODELL, "--context-length", String(KONTEXTLAENGE), "--ttl", "1200", "-y");
  ladezeitS = Math.round((Date.now() - t0) / 1000);
  console.log(`Modell ${MODELL} geladen in ${ladezeitS} s`);
  return () => { lms("unload", MODELL); console.log(`Modell ${MODELL} entladen`); };
}

/** Vor jeder Anfrage: genau unser Modell ist geladen. Sonst lüde die Anfrage selbst eines nach (oder ein fremdes antwortete). */
function modellPruefen(): void {
  if (mussLaden(MODELL, geladene(), verzeichnis())) throw new Error(`Modell ${MODELL} ist nicht mehr geladen`);
}

// --- Vault und Plugin -------------------------------------------------------------

let endpunkt = "";
let vaultPfad = "";
/** Was vor dem Lauf im Vault stand; alles andere wird wieder entfernt. */
let bestandVorher: string[] = [];

const bestand = (): string[] => (readdirSync(vaultPfad, { recursive: true }) as string[]).filter((p) => !p.startsWith(".obsidian") && !p.startsWith(".trash")).sort();
const notizen = (): string[] => readdirSync(join(cwd(), LISTING, "notes"));
const beilagen = ["porridge.png", "supplies.png"];

async function loesche(cdp: Cdp, behalten: ReadonlySet<string>): Promise<void> {
  const weg = bestand().filter((p) => !behalten.has(p));
  await cdp.evaluate(`for (const p of ${q(weg)}) { const f = app.vault.getAbstractFileByPath(p); if (f) await app.vault.delete(f, true); } return true;`);
}

async function beispieleAnlegen(cdp: Cdp): Promise<void> {
  execFileSync("node", [join(cwd(), LISTING, "make-assets.mjs"), vaultPfad], { stdio: "inherit" });
  for (const n of notizen()) {
    await cdp.evaluate(`
      if (app.vault.getAbstractFileByPath(${q(n)})) throw new Error(${q(`${n} steht schon im Vault: erst npm run shots -- --setup`)});
      await app.vault.create(${q(n)}, ${q(readFileSync(join(cwd(), LISTING, "notes", n), "utf-8"))});
      return true;
    `);
  }
  await warte(cdp, `${q(beilagen)}.every((n) => app.vault.getAbstractFileByPath(n))`, "Obsidian sieht die erzeugten Bilder nicht");
}

/** Ausgangszustand jedes Motivs: keine Sitzung, keine erzeugten Notizen, Beispielnotizen wie angelegt, Endpunkt auf den Durchreicher. */
async function grundzustand(cdp: Cdp): Promise<void> {
  modellPruefen();
  await cdp.evaluate(`
    const desk = ${DESK};
    if (desk) { desk.panelHost.abortAll(); await desk.panelHost.discard(); }
    app.workspace.detachLeavesOfType(${q(VIEW)});
    document.querySelectorAll(".notice").forEach((n) => n.remove());
    return true;
  `);
  await loesche(cdp, new Set([...bestandVorher, ...beilagen, ...notizen()]));
  for (const n of notizen()) {
    await cdp.evaluate(`await app.vault.modify(app.vault.getAbstractFileByPath(${q(n)}), ${q(readFileSync(join(cwd(), LISTING, "notes", n), "utf-8"))}); return true;`);
  }
  await cdp.evaluate(`
    const id = ${q(PLUGIN_ID)};
    let p = app.plugins.plugins[id];
    p.settings.visionEndpoints = [{ url: ${q(endpunkt)}, model: ${q(MODELL)} }];
    p.settings.choice = {};
    p.settings.mode = "transcribe";
    p.settings.promptPreset = "default";
    p.settings.request.thinking = { ...(p.settings.request.thinking || {}), transform: "off" };
    await p.saveSettings();
    await app.plugins.disablePlugin(id);
    await app.plugins.enablePlugin(id);
    await new Promise((r) => setTimeout(r, 500));
    p = app.plugins.plugins[id];
    p.llm.invalidate();
    await p.llm.resolve({ force: true });
    app.workspace.rightSplit.collapse();
    app.workspace.leftSplit.collapse();
    return true;
  `);
  await closeExtraLeaves(cdp).catch(() => undefined);
}

/**
 * Nicht `openExisting`: das wartet auf sichtbaren TEXT, und eine Notiz, die nur ein Bild einbettet, hat keinen. Was im Blatt stehen
 * muss, prüft der Aufrufer selbst.
 */
async function oeffne(cdp: Cdp, notiz: string, mode: "preview" | "source"): Promise<void> {
  const ok = await cdp.evaluate<boolean>(`
    const f = app.vault.getAbstractFileByPath(${q(notiz)});
    if (!f) return false;
    let l = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
    if (!l || !l.parent) l = app.workspace.getLeaf(true);
    await l.openFile(f, { state: { mode: ${q(mode)} } });
    app.workspace.setActiveLeaf(l, { focus: true });
    await new Promise((r) => setTimeout(r, 600));
    return l.view.file?.path === ${q(notiz)};
  `);
  if (!ok) throw await unerkannt(cdp, `${notiz} ließ sich nicht öffnen`);
}

const verbunden = `!!document.querySelector(${q(`${SIDEBAR} .okit-model-bar select`)}) && /connected via/.test(document.querySelector(${q(`${SIDEBAR} .img2md-status-row`)})?.textContent || "")`;

/** Notiz öffnen und die Seitenleiste dazu (am Telefon die Schublade), bis die Liste `zeilen` Einträge hat. */
async function leiste(cdp: Cdp, notiz: string, zeilen: number): Promise<void> {
  await oeffne(cdp, notiz, "preview");
  await cdp.evaluate(`
    await app.commands.executeCommandById(${q(`${PLUGIN_ID}:open-sidebar`)});
    app.workspace.rightSplit.expand();
    await new Promise((r) => setTimeout(r, 700));
    if (!app.isMobile) app.workspace.rightSplit.setSize(${LEISTE});
    await new Promise((r) => setTimeout(r, 500));
    return true;
  `);
  await warte(cdp, `document.querySelectorAll(${q(`${SIDEBAR} .img2md-item`)}).length === ${zeilen}`, `${notiz}: die Liste hat nicht ${zeilen} Einträge`);
  await warte(cdp, verbunden, "Seitenleiste ist nicht verbunden", 20_000);
  await sleep(600);
}

/** Wie ein Nutzer rollen: der nächste rollende Vorfahr, bis `selektor` oben (mit `rand`) steht. */
async function rolle(cdp: Cdp, selektor: string, rand = 8): Promise<void> {
  const ok = await cdp.evaluate<boolean>(`
    const el = document.querySelector(${q(selektor)});
    if (!el) return false;
    let s = el.parentElement;
    while (s && !(s.scrollHeight > s.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    if (s) s.scrollTop += el.getBoundingClientRect().top - s.getBoundingClientRect().top - ${rand};
    return true;
  `);
  if (!ok) throw await unerkannt(cdp, `${selektor} fehlt zum Rollen`);
  await sleep(350);
}

/**
 * Für die eingebettete Notiz: warten, bis alle Bilder geladen sind und `selektor` stillsteht, dann JEDEN rollenden Vorfahren so weit
 * rollen, dass `selektor` mit `rand` oben steht. Am Ende der Notiz bleibt der Rollweg stehen, das Folgende ist dann ohnehin zu sehen.
 */
async function rolleNachOben(cdp: Cdp, selektor: string, rand = 12): Promise<void> {
  await warte(cdp, `[...document.querySelectorAll(${q(`${LESEN} img`)})].every((i) => i.complete && i.naturalWidth > 0)`, "nicht alle Bilder der Notiz sind geladen");
  const ok = await cdp.evaluate<boolean>(`
    const finde = () => document.querySelector(${q(selektor)});
    let vorher = null, ruhig = 0;
    for (let i = 0; i < 40 && ruhig < 3; i++) {
      const y = finde()?.getBoundingClientRect().y ?? null;
      ruhig = y !== null && y === vorher ? ruhig + 1 : 0;
      vorher = y;
      await new Promise((r) => setTimeout(r, 150));
    }
    const el = finde();
    if (!el || ruhig < 3) return false;
    for (let s = el.parentElement; s; s = s.parentElement) {
      if (s.scrollHeight > s.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(s).overflowY)) s.scrollTop += el.getBoundingClientRect().top - s.getBoundingClientRect().top - ${rand};
    }
    return true;
  `);
  if (!ok) throw await unerkannt(cdp, `${selektor} fehlt in der Notiz oder steht nicht still`);
  await sleep(350);
}

const rectVon = (cdp: Cdp, selektor: string): Promise<Rect | null> =>
  cdp.evaluate<Rect | null>(`const e = [...document.querySelectorAll(${q(selektor)})].find((x) => x.getBoundingClientRect().width > 1); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };`);

async function rectMuss(cdp: Cdp, selektor: string): Promise<Rect> {
  const r = await rectVon(cdp, selektor);
  if (!r) throw await unerkannt(cdp, `${selektor} ist nicht sichtbar`);
  return r;
}

async function ganzIm(cdp: Cdp, box: Rect, selektor: string): Promise<void> {
  const r = await rectMuss(cdp, selektor);
  if (r.x < box.x - 1 || r.y < box.y - 1 || r.x + r.width > box.x + box.width + 1 || r.y + r.height > box.y + box.height + 1) {
    const masse = (x: Rect): string => [x.x, x.y, x.width, x.height].map(Math.round).join(",");
    throw await unerkannt(cdp, `${selektor} steht nicht ganz im Ausschnitt (Stelle ${masse(r)}; Ausschnitt ${masse(box)}; x,y,Breite,Höhe)`);
  }
}

/** Im Ausschnitt steht keine Adresse: dort liefe die des Durchreichers, am Telefon gar keine. */
async function ohneAdresse(cdp: Cdp, box: Rect): Promise<void> {
  const fund = await cdp.evaluate<string | null>(`
    const lauf = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = lauf.nextNode(); n; n = lauf.nextNode()) {
      if (!/127\\.0\\.0\\.1|localhost/.test(n.nodeValue)) continue;
      const b = document.createRange(); b.selectNodeContents(n);
      const r = b.getBoundingClientRect();
      const el = n.parentElement;
      if (r.width > 1 && r.height > 1 && r.right > ${box.x} && r.left < ${box.x + box.width} && r.bottom > ${box.y} && r.top < ${box.y + box.height}
        && document.elementFromPoint(Math.min(Math.max(r.left + 2, 0), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1))?.contains(el)) return n.nodeValue;
    }
    return null;
  `);
  if (fund) throw await unerkannt(cdp, `im Ausschnitt steht eine Adresse: ${fund}`);
}

/**
 * Der Ausschnitt der Seitenleiste unterhalb der Statuszeile; am Telefon die Schublade bis unten. `rollen` wird NACH dem Fenstermaß
 * und VOR dem Ausschnitt ausgeführt, weil es die Statuszeile verschiebt.
 */
async function leistenBox(cdp: Cdp, hoehe: number, rollen?: { selektor: string; rand: number }): Promise<Rect> {
  const mobil = await cdp.evaluate<boolean>("return app.isMobile;");
  if (!mobil) await bereichSetzen(cdp, 900, hoehe, { umfang: "mit-leiste" });
  await sleep(400);
  if (rollen) await rolle(cdp, rollen.selektor, rollen.rand);
  const flaeche = mobil ? TELEFON : await rectMuss(cdp, `${SIDEBAR} .view-content`);
  const status = await rectVon(cdp, `${SIDEBAR} .img2md-status-row`);
  const y = Math.max(flaeche.y, status ? status.y + status.height + 2 : 0);
  const box = { x: flaeche.x, y, width: flaeche.width, height: flaeche.y + flaeche.height - y };
  await ohneAdresse(cdp, box);
  return box;
}

// --- Lauf -------------------------------------------------------------------------

interface Stand { busy: boolean; runden: { text: string; reasoning: string; model: string }[]; fehler: string[] }

const stand = (cdp: Cdp): Promise<Stand> => cdp.evaluate<Stand>(`
  const d = ${DESK};
  if (!d) return { busy: false, runden: [], fehler: ["keine Seitenleiste"] };
  return { busy: d.panelHost.busy(), runden: d.session().rounds.rounds.map((r) => ({ text: r.text, reasoning: r.reasoning, model: r.model })), fehler: [...d.errors.values()] };
`);

/** Auf „Senden“ klicken und im Renderer die Uhr mitlaufen lassen: erstes Zeichen (Denken oder Antwort) und Ende. */
async function senden(cdp: Cdp): Promise<void> {
  modellPruefen();
  const ok = await cdp.evaluate<boolean>(`
    const knopf = document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-send`)});
    if (!knopf || knopf.disabled) return false;
    const m = window.__listing = { start: performance.now(), erstes: null, antwort: null, ende: null, lief: false };
    const uhr = setInterval(() => {
      const d = ${DESK};
      const jetzt = performance.now() - m.start;
      const denken = document.querySelector(${q(`${SIDEBAR} .okit-stream-reasoning pre`)})?.textContent ?? "";
      const text = document.querySelector(${q(`${SIDEBAR} .okit-stream-tail`)})?.textContent ?? "";
      if (m.erstes === null && (denken || text)) m.erstes = Math.round(jetzt);
      if (m.antwort === null && text) m.antwort = Math.round(jetzt);
      if (d?.panelHost.busy()) m.lief = true;
      else if (m.lief || (d && d.errors.size > 0)) { m.ende = Math.round(jetzt); clearInterval(uhr); }
      if (jetzt > ${FRIST_LAUF_MS + 5000}) clearInterval(uhr);
    }, 50);
    knopf.click();
    return true;
  `);
  if (!ok) throw await unerkannt(cdp, "der Knopf zum Senden fehlt oder ist gesperrt");
}

const uhr = (cdp: Cdp): Promise<{ erstes: number | null; antwort: number | null; ende: number | null; lief: boolean }> => cdp.evaluate(`return window.__listing;`);

/** Auf das Ende warten und die Antwort prüfen. `Error`: das Modell (oder der Server) lag daneben. `ErkennungsFehler`: der Treiber. */
async function abwarten(cdp: Cdp, art: Textart): Promise<{ text: string; model: string; reasoning: string }> {
  const t0 = Date.now();
  while ((await uhr(cdp)).ende === null) {
    if (Date.now() - t0 > FRIST_LAUF_MS) {
      if (!(await uhr(cdp)).lief) throw await unerkannt(cdp, "nach dem Klick begann kein Lauf");
      throw new Error("Lauf nach 240 s nicht zu Ende");
    }
    if (Date.now() - t0 > 20_000 && !(await uhr(cdp)).lief) throw await unerkannt(cdp, "nach dem Klick begann kein Lauf");
    await sleep(200);
  }
  await sleep(700);
  const s = await stand(cdp);
  const runde = s.runden.at(-1);
  if (!runde) {
    if (s.fehler.length > 0) throw new Error(`Lauf ohne Ergebnis: ${s.fehler.join(" | ")}`);
    throw await unerkannt(cdp, "Lauf zu Ende, aber weder Runde noch Fehler");
  }
  await warte(cdp, `(document.querySelector(${q(`${SIDEBAR} .img2md-card .img2md-text`)})?.textContent ?? "").trim().length > 0`, "die Runde steht nicht in der Vorschau");
  const fehlt = textFehler(art, runde.text);
  if (fehlt) throw new Error(`Modell daneben: ${fehlt}; Antwort ${q(runde.text.slice(0, 160))}`);
  return runde;
}

/** „Create note“ klicken und warten, bis die Quellnotiz die neue Notiz einbettet; liefert deren Pfad. */
async function anlegen(cdp: Cdp, quelle: string): Promise<string> {
  const ok = await cdp.evaluate<boolean>(`const b = document.querySelector(${q(`${SIDEBAR} button.okit-prompt-panel-accept`)}); if (!b || b.disabled) return false; b.click(); return true;`);
  if (!ok) throw await unerkannt(cdp, "„Create note“ fehlt oder ist gesperrt");
  const pfad = await pollUntil<string>(cdp, `
    const t = await app.vault.read(app.vault.getAbstractFileByPath(${q(quelle)}));
    for (const m of t.matchAll(/!\\[\\[([^\\]|#]+)/g)) {
      const f = app.metadataCache.getFirstLinkpathDest(m[1], ${q(quelle)});
      if (f && f.extension === "md") return f.path;
    }
    return null;
  `, 15_000, 200);
  if (!pfad) throw await unerkannt(cdp, `${quelle} bettet nach „Create note“ keine neue Notiz ein`);
  return pfad;
}

async function transkribiert(cdp: Cdp, notiz: string, art: Textart): Promise<string> {
  await grundzustand(cdp);
  await leiste(cdp, notiz, 1);
  await senden(cdp);
  await abwarten(cdp, art);
  return anlegen(cdp, notiz);
}

async function mitAnlaeufen<T>(name: string, anlaeufe: number, lauf: (n: number) => Promise<T>): Promise<T> {
  let letzter = new Error("kein Anlauf mehr im Zeitbudget");
  for (let n = 1; n <= anlaeufe && Date.now() - START < BUDGET_MS; n++) {
    try {
      return await lauf(n);
    } catch (e) {
      // Ein Fehler mit `code` kommt vom System (Datei, Netz des Treibers), nicht vom Modell: kein neuer Anlauf.
      if (e instanceof ErkennungsFehler || (e as NodeJS.ErrnoException).code) throw e;
      letzter = e as Error;
      console.log(`      · ${name}, Anlauf ${n}: ${letzter.message}`);
    }
  }
  throw letzter;
}

// --- Standbilder ------------------------------------------------------------------

/** Die Notiz allein, ohne Leiste; am Desktop `breite` × `hoehe`, am Telefon der ganze Schirm. */
async function notizBlatt(cdp: Cdp, pfad: string, mode: "preview" | "source", breite: number, hoehe: number): Promise<Rect> {
  await cdp.evaluate(`app.workspace.rightSplit.collapse(); document.querySelectorAll(".notice").forEach((n) => n.remove()); return true;`);
  await sleep(500);
  await oeffne(cdp, pfad, mode);
  if (mode === "source") {
    await cdp.evaluate(`const l = app.workspace.getMostRecentLeaf(app.workspace.rootSplit); const s = l.getViewState(); s.state.mode = "source"; s.state.source = true; await l.setViewState(s); return true;`);
  }
  await sleep(800);
  return (await cdp.evaluate<boolean>("return app.isMobile;")) ? TELEFON : bereichSetzen(cdp, breite, hoehe);
}

const LESEN = ".workspace-split.mod-root .markdown-reading-view";
const bildGeladen = (datei: string): string =>
  `[...document.querySelectorAll(${q(`${LESEN} img`)})].some((i) => i.complete && i.naturalWidth > 0 && decodeURIComponent(i.src).includes(${q(datei)}))`;

/** Schrift IM Bild, wie sie im Fenster erscheint: die Zeilen sind mit `natur` px gezeichnet, das Bild ist verkleinert. */
const schriftImBild = (natur: number) => async (cdp: Cdp): Promise<number> => {
  const f = await cdp.evaluate<number | null>(`const i = [...document.querySelectorAll(${q(`${LESEN} img`)})].find((x) => x.getBoundingClientRect().width > 1); return i ? i.getBoundingClientRect().width / i.naturalWidth : null;`);
  if (!f) throw await unerkannt(cdp, "kein Bild in der Notiz");
  return Number((natur * f).toFixed(2));
};

interface Vorlage { name: string; hauptstelle: string; schrift?: (cdp: Cdp) => Promise<number>; anlaeufe: number; lauf(cdp: Cdp): Promise<Rect> }

const VORLAGEN: Vorlage[] = [
  {
    name: "vorher", hauptstelle: `${LESEN} img`, schrift: schriftImBild(36), anlaeufe: 1,
    async lauf(cdp) {
      await grundzustand(cdp);
      const box = await notizBlatt(cdp, "Porridge.md", "preview", 360, 260);
      await warte(cdp, bildGeladen("porridge.png"), "porridge.png ist nicht geladen");
      await ganzIm(cdp, box, `${LESEN} img`);
      return box;
    },
  },
  {
    name: "ergebnis", hauptstelle: `${LESEN} .markdown-embed li`, anlaeufe: 3,
    async lauf(cdp) {
      await transkribiert(cdp, "Porridge.md", "porridge");
      const box = await notizBlatt(cdp, "Porridge.md", "preview", 400, 440);
      await warte(cdp, `${bildGeladen("porridge.png")} && /Add the fruit/i.test(document.querySelector(${q(`${LESEN} .markdown-embed`)})?.textContent ?? "")`, "die eingebettete Transkription steht nicht in der Notiz");
      await ganzIm(cdp, box, `${LESEN} img`);
      await ganzIm(cdp, box, `${LESEN} .markdown-embed li:last-of-type`);
      return box;
    },
  },
  {
    name: "nachher", hauptstelle: ".workspace-split.mod-root .cm-content .cm-line", anlaeufe: 3,
    async lauf(cdp) {
      const pfad = await transkribiert(cdp, "Porridge.md", "porridge");
      const box = await notizBlatt(cdp, pfad, "source", 360, 260);
      // Frontmatter und Einbettung nach oben hinausrollen: gezeigt wird das Markdown.
      const ok = await cdp.evaluate<boolean>(`
        const ed = app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.editor;
        const zeilen = ed.getValue().split("\\n");
        const bild = zeilen.findIndex((z) => z.startsWith("![["));
        const n = zeilen.findIndex((z, i) => i > bild && z.trim() !== "");
        if (bild < 0 || n < 0) return false;
        const cm = ed.cm;
        cm.scrollDOM.scrollTop += cm.coordsAtPos(cm.state.doc.line(n + 1).from).top - cm.scrollDOM.getBoundingClientRect().top - 8;
        await new Promise((r) => setTimeout(r, 500));
        return true;
      `);
      if (!ok) throw await unerkannt(cdp, "die Transkript-Notiz hat nicht Einbettung und Text");
      await warte(cdp, `/Add the fruit/i.test(document.querySelector(".workspace-split.mod-root .cm-content")?.textContent ?? "")`, "der Quelltext zeigt die Liste nicht");
      return box;
    },
  },
  {
    name: "bedienung", hauptstelle: `${SIDEBAR} .img2md-name`, anlaeufe: 1,
    async lauf(cdp) {
      await grundzustand(cdp);
      await leiste(cdp, "Cards.md", 2);
      const box = await leistenBox(cdp, 520);
      await ganzIm(cdp, box, `${SIDEBAR} .img2md-list`);
      await ganzIm(cdp, box, `${SIDEBAR} .okit-prompt-panel-send`);
      return box;
    },
  },
  {
    name: "tabelle", hauptstelle: `${LESEN} .markdown-embed td`, anlaeufe: 3,
    async lauf(cdp) {
      await transkribiert(cdp, "Supplies.md", "tabelle");
      const box = await notizBlatt(cdp, "Supplies.md", "preview", 360, 420);
      await warte(cdp, `document.querySelectorAll(${q(`${LESEN} .markdown-embed table tr`)}).length >= 4`, "die eingebettete Tabelle fehlt");
      await rolle(cdp, `${LESEN} .markdown-embed table`, 60);
      await ganzIm(cdp, box, `${LESEN} .markdown-embed table`);
      return box;
    },
  },
  {
    name: "seiten", hauptstelle: `${SIDEBAR} .img2md-pdf-lbl`, anlaeufe: 1,
    async lauf(cdp) {
      await grundzustand(cdp);
      await leiste(cdp, "Trail handbook.md", 1);
      await warte(cdp, `document.querySelector(${q(`${SIDEBAR} .img2md-pdf-to`)})?.value === "3"`, "Seitenbereich des PDF fehlt");
      const box = await leistenBox(cdp, 520);
      await ganzIm(cdp, box, `${SIDEBAR} .img2md-pdf-range`);
      return box;
    },
  },
  {
    name: "beschreibung", hauptstelle: `${SIDEBAR} .img2md-category`, anlaeufe: 3,
    async lauf(cdp) {
      await grundzustand(cdp);
      await leiste(cdp, "Water cycle.md", 1);
      const ok = await cdp.evaluate<boolean>(`const b = [...document.querySelectorAll(${q(`${SIDEBAR} .img2md-mode-btn`)})].find((x) => x.textContent === "Describe"); if (!b) return false; b.click(); await new Promise((r) => setTimeout(r, 600)); return true;`);
      if (!ok) throw await unerkannt(cdp, "der Schalter „Describe“ fehlt");
      await senden(cdp);
      await abwarten(cdp, "beschreibung");
      await warte(cdp, `!!document.querySelector(${q(`${SIDEBAR} .img2md-category`)})`, "die Felder für Kategorie und Tags fehlen");
      const kategorie = await cdp.evaluate<string>(`return document.querySelector(${q(`${SIDEBAR} .img2md-category`)}).value;`);
      if (!kategorie) throw new Error("Modell daneben: keine Kategorie");
      const box = await leistenBox(cdp, 620, { selektor: `${SIDEBAR} .img2md-cat-row`, rand: 40 });
      await ganzIm(cdp, box, `${SIDEBAR} .img2md-cat-row`);
      return box;
    },
  },
  {
    name: "aendern", hauptstelle: `${SIDEBAR} .okit-prompt-panel-input`, anlaeufe: 3,
    async lauf(cdp) {
      await grundzustand(cdp);
      await leiste(cdp, "Porridge.md", 1);
      await senden(cdp);
      await abwarten(cdp, "porridge");
      await cdp.evaluate(`const el = document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-input`)}); el.value = ${q(FEEDBACK)}; el.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
      await warte(cdp, `document.querySelector(${q(`${SIDEBAR} .okit-prompt-panel-send`)})?.textContent === "Refine"`, "der Knopf heißt nicht „Refine“");
      const box = await leistenBox(cdp, 520, { selektor: `${SIDEBAR} .okit-prompt-panel-input`, rand: 60 });
      await ganzIm(cdp, box, `${SIDEBAR} .okit-prompt-panel-input`);
      await ganzIm(cdp, box, `${SIDEBAR} .okit-prompt-panel-send`);
      return box;
    },
  },
];

/** Am Telefon ohne `aendern`: die Kachel gibt es nur im Querformat (dort vier, hoch die ersten drei). */
const MOBIL = VORLAGEN.filter((v) => v.name !== "aendern");

/** Lage der Stellen in Bildpixeln neben dem Bild: daraus entstehen die Ausschnitte in clipwerk. */
async function lageSchreiben(cdp: Cdp, name: string, box: Rect, dichte: number): Promise<void> {
  const stellen = await cdp.evaluate<Record<string, number[]>>(`
    const sel = { bild: ${q(`${LESEN} img`)}, einbettung: ${q(`${LESEN} .markdown-embed-content`)}, tabelle: ${q(`${LESEN} .markdown-embed table`)}, quelltext: ".workspace-split.mod-root .cm-content",
      liste: ${q(`${SIDEBAR} .img2md-list`)}, pdf: ${q(`${SIDEBAR} .img2md-pdf-range`)}, senden: ${q(`${SIDEBAR} .okit-prompt-panel-send`)}, eingabe: ${q(`${SIDEBAR} .okit-prompt-panel-input`)},
      kategorie: ${q(`${SIDEBAR} .img2md-cat-row`)}, vorschau: ${q(`${SIDEBAR} .img2md-card`)} };
    const aus = {};
    for (const [k, s] of Object.entries(sel)) {
      const e = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width > 1);
      if (!e) continue;
      const r = e.getBoundingClientRect();
      aus[k] = [r.x - ${box.x}, r.y - ${box.y}, r.width, r.height].map((n) => Math.round(n * ${dichte}));
    }
    return aus;
  `);
  lageAblegen(join(cwd(), OUT_DIR), name, stellen);
}

const motiv = (v: Vorlage, mobil: boolean): Motiv<Cdp> => {
  const name = mobil ? `${v.name}-mobil` : v.name;
  return {
    name, mobil, hauptstelle: v.hauptstelle, ...(v.schrift ? { schrift: v.schrift } : {}),
    run: (cdp) => mitAnlaeufen(name, v.anlaeufe, async () => {
      const box = await v.lauf(cdp);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });
      await sleep(500);
      await lageSchreiben(cdp, name, box, mobil ? DICHTE_MOBIL : DICHTE);
      return box;
    }),
  };
};

// --- Sequenz ----------------------------------------------------------------------

/** Schwellen (Zeichen der Antwort), nach denen je ein Bild des Stroms entsteht; feste Zahl, damit die Marken in clipwerk stabil sind. */
const STROM = [1, 12, 24, 36, 48, 60];

/** Ursache („Transcribe“), Wartezeit (Strom), Wirkung („Create note“, Text in der Notiz). Schreibt erst, wenn jede Stufe belegt ist. */
async function sequenz(cdp: Cdp, s: typeof BREIT, herkunft: Herkunft): Promise<string> {
  const schmal = s.name === SCHMAL.name;
  return mitAnlaeufen(s.name, 3, async (anlauf) => {
    await grundzustand(cdp);
    await leiste(cdp, "Porridge.md", 1);
    let box: Rect;
    if (schmal) {
      // Die Ansicht in den Hauptbereich ziehen (kann jeder Nutzer); die Sitzung bleibt am Plugin.
      await cdp.evaluate(`
        app.workspace.rightSplit.collapse();
        app.workspace.detachLeavesOfType(${q(VIEW)});
        const l = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
        await l.setViewState({ type: ${q(VIEW)}, active: true });
        app.workspace.setActiveLeaf(l, { focus: true });
        return true;
      `);
      await warte(cdp, `document.querySelectorAll(${q(`${SIDEBAR} .img2md-item`)}).length === 1`, "die Ansicht im Hauptbereich hat ihr Ziel verloren");
      await warte(cdp, verbunden, "die Ansicht im Hauptbereich ist nicht verbunden");
      box = await bereichSetzen(cdp, s.breite, s.hoehe);
    } else {
      box = await bereichSetzen(cdp, s.breite, s.hoehe, { umfang: "mit-leiste" });
      await warte(cdp, bildGeladen("porridge.png"), "porridge.png ist nicht geladen");
    }
    await rolle(cdp, `${SIDEBAR} .okit-prompt-panel-send`, 90);
    await ganzIm(cdp, box, `${SIDEBAR} .okit-prompt-panel-send`);
    await ohneAdresse(cdp, box);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });
    await sleep(600);

    const stellen: Record<string, number[]> = {};
    const klicks: { key: string; x: number; y: number }[] = [];
    const lage = async (key: string, selektor: string): Promise<void> => {
      const r = await rectMuss(cdp, selektor);
      stellen[key] = [r.x - box.x, r.y - box.y, r.width, r.height].map((n) => Math.round(n * DICHTE));
    };
    const klick = async (key: string, selektor: string): Promise<void> => {
      const r = await rectMuss(cdp, selektor);
      await lage(key, selektor);
      klicks.push({ key, x: Number(((r.x + r.width / 2 - box.x) / box.width).toFixed(4)), y: Number(((r.y + r.height / 2 - box.y) / box.height).toFixed(4)) });
    };
    let ergebnisText = "";
    let modellName = "";
    let zeiten = { erstes: null as number | null, ende: null as number | null };

    const schritte: Schritt[] = [
      { key: "Transcribe", kind: "key", target: "knopf", halt: 0.2, aktion: async () => {
        await ganzIm(cdp, box, `${SIDEBAR} .okit-prompt-panel-send`);
        await klick("Transcribe", `${SIDEBAR} .okit-prompt-panel-send`);
        await senden(cdp);
      } },
      ...STROM.map((n, i): Schritt => ({ key: `strom-${i + 1}`, kind: "key", target: "strom", halt: 0, aktion: async () => {
        const da = await pollUntil<boolean>(cdp, `
          const denken = document.querySelector(${q(`${SIDEBAR} .okit-stream-reasoning pre`)})?.textContent ?? "";
          const text = document.querySelector(${q(`${SIDEBAR} .okit-stream-tail`)})?.textContent ?? "";
          return window.__listing.ende !== null || text.length >= ${n} || (${i} === 0 && denken.length > 0) ? true : null;
        `, FRIST_LAUF_MS, 60);
        if (!da) throw new Error("kein Strom vor Ablauf der Frist");
        // Den Gedankenblock zuklappen (Klick auf seine Zeile), sonst schiebt er die Antwort aus dem Fenster.
        await cdp.evaluate(`const d = document.querySelector(${q(`${SIDEBAR} details.okit-stream-reasoning`)}); if (d && d.open) d.querySelector("summary").click(); return true;`);
      } })),
      { key: "fertig", kind: "key", target: "vorschau", halt: 0.8, aktion: async () => {
        const runde = await abwarten(cdp, "porridge");
        ergebnisText = runde.text;
        modellName = runde.model;
        zeiten = await uhr(cdp);
        await rolle(cdp, `${SIDEBAR} .img2md-card`, 8);
        await lage("vorschau", `${SIDEBAR} .img2md-card`);
        await ganzIm(cdp, box, `${SIDEBAR} button.okit-prompt-panel-accept`);
        await ohneAdresse(cdp, box);
      } },
      { key: "Create note", kind: "key", target: "anlegen", halt: 0.3, aktion: async () => {
        await klick("Create note", `${SIDEBAR} button.okit-prompt-panel-accept`);
        const pfad = await anlegen(cdp, "Porridge.md");
        if (schmal) await oeffne(cdp, "Porridge.md", "preview");
        await warte(cdp, `/Add the fruit/i.test(document.querySelector(${q(`${LESEN} .markdown-embed`)})?.textContent ?? "") && ${bildGeladen("porridge.png")}`, `die Notiz zeigt ${pfad} nicht`);
        await cdp.evaluate(`document.querySelectorAll(".notice").forEach((n) => n.remove()); return true;`);
      } },
      { key: "Notiz", kind: "key", target: "notiz", halt: 1, aktion: async () => {
        // Bild, Einbettung und Liste passen nicht zusammen ins Fenster: die Notiz rollt wie von Hand bis zur Überschrift der Transkription.
        const embed = `${LESEN} .markdown-embed`;
        const hatUeberschrift = await cdp.evaluate<boolean>(`return !!document.querySelector(${q(`${embed} h1`)});`);
        const anfang = `${embed} ${hatUeberschrift ? "h1" : "ul"}`;
        await rolleNachOben(cdp, anfang);
        await ganzIm(cdp, box, anfang);
        await ganzIm(cdp, box, `${embed} li:last-of-type`);
        const oben = await rectMuss(cdp, anfang);
        const liste = await rectMuss(cdp, `${embed} ul`);
        stellen.notiz = [liste.x - box.x, oben.y - box.y, liste.width, liste.y + liste.height - oben.y].map((n) => Math.round(n * DICHTE));
        await ohneAdresse(cdp, box);
      } },
    ];
    const herk: Record<string, unknown> = { ...herkunft, license: "AGPL-3.0-or-later", theme: "Standard dunkel (Obsidian)", zoom: 1, inhalt: LISTING, modell: MODELL, endpunkt: "LM Studio, lokal (Durchreicher nur für CORS)", kontextlaenge: KONTEXTLAENGE, anlauf, stellen, klicks };
    const dpr = await cdp.evaluate<number>("return window.devicePixelRatio;");
    const ergebnis = await aufnehmen(cdp, s.name, schritte, { outDir: join(OUT_DIR, s.name), modus: "schritt", clip: box, scale: DICHTE / dpr, anschlag: 0.1, vorhalt: 0.8, herkunft: herk });
    Object.assign(ergebnis.herkunft, { wartezeit_ms: zeiten.ende, erstes_zeichen_ms: zeiten.erstes, antwort: ergebnisText, modell_laut_server: modellName });
    const schrift = await sequenzSchrift(cdp, `${LESEN} .markdown-embed li`, ergebnis.pixel_je_css);
    // Die kleinste Schrift, die man im Clip lesen muss, ist die der Seitenleiste (Knöpfe).
    const knopfPx = schmal ? schrift.schrift_px : await schriftAn(cdp, `${SIDEBAR} button.okit-prompt-panel-accept`);
    const imClip = schriftImClip(knopfPx * schrift.dichte, box.width * DICHTE, box.height * DICHTE);
    console.log(`      · Wartezeit ${String(zeiten.ende)} ms (erstes Zeichen ${String(zeiten.erstes)} ms), Knopfschrift im Clip ${imClip.toFixed(1)} px`);
    const ziel = ergebnisSchreiben(join(OUT_DIR, s.name), { ...ergebnis, ...schrift });
    // Die Bilder sind echt und liegen; ob die Knöpfe lesbar sind, entscheidet die Grenze.
    if (imClip < CLIP.schrift) throw new ErkennungsFehler(`Knopfschrift im Clip ${imClip.toFixed(1)} px, mindestens ${CLIP.schrift} (Sequenz liegt in ${ziel})`);
    return ziel;
  });
}

// --- Messlauf ---------------------------------------------------------------------

async function messung(cdp: Cdp): Promise<void> {
  const ergebnisse: Record<string, unknown>[] = [];
  const datei = join(ablage(), `${MESSUNG}-${kurzName(MODELL)}.json`);
  mkdirSync(ablage(), { recursive: true });
  for (let n = 1; n <= 3 && Date.now() - START < BUDGET_MS; n++) {
    const m: Record<string, unknown> = { n, ok: false, erstesZeichenS: null, ersteAntwortS: null, endeS: null, denkzeichen: 0, antwort: "", modellLautServer: "", grund: "" };
    let abbruch: ErkennungsFehler | null = null;
    try {
      await grundzustand(cdp);
      await leiste(cdp, "Porridge.md", 1);
      await senden(cdp);
      await abwarten(cdp, "porridge");
      m.ok = true;
    } catch (e) {
      m.grund = (e as Error).message;
      if (e instanceof ErkennungsFehler) abbruch = e;
    }
    const u = await uhr(cdp).catch(() => null);
    const s = await stand(cdp).catch(() => null);
    const runde = s?.runden.at(-1);
    const sek = (ms: number | null | undefined): number | null => (ms == null ? null : Math.round(ms / 100) / 10);
    Object.assign(m, { erstesZeichenS: sek(u?.erstes), ersteAntwortS: sek(u?.antwort), endeS: sek(u?.ende), denkzeichen: runde?.reasoning.length ?? 0, antwort: runde?.text ?? "", modellLautServer: runde?.model ?? "" });
    ergebnisse.push(m);
    writeFileSync(datei, `${JSON.stringify({ modell: MODELL, ladezeitS, kontextlaenge: KONTEXTLAENGE, ergebnisse }, null, 2)}\n`);
    console.log(`  ${m.ok ? "✓" : "✗"} ${n}: erstes Zeichen ${String(m.erstesZeichenS ?? "–")} s, Ende ${String(m.endeS ?? "–")} s, Denken ${String(m.denkzeichen)} Zeichen${m.grund ? ` · ${String(m.grund).slice(0, 200)}` : ""}`);
    if (abbruch) throw abbruch;
  }
  console.log(`\n${MESSUNG} ${MODELL}: ${ergebnisse.filter((m) => m.ok).length}/${ergebnisse.length} richtig · Einzelwerte ${datei}`);
}

// --- Lauf -------------------------------------------------------------------------

async function main(): Promise<void> {
  const desktop = VORLAGEN.map((v) => v.name);
  const mobile = MOBIL.map((v) => `${v.name}-mobil`);
  const aufnahmen = [...desktop, BREIT.name, ...mobile];
  const namen = [...aufnahmen, SCHMAL.name, MESSUNG];
  if (argv.includes("--list")) { console.log(namen.join("\n")); return; }
  const port = Number(flag("--port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 9222) throw new Error("--port <1024-65535> ist Pflicht (Port der eigenen Zweitinstanz, nie 9222).");
  const nur = flag("--only")?.split(",");
  const unbekannt = (nur ?? []).filter((n) => !namen.includes(n));
  if (unbekannt.length > 0) throw new Error(`Unbekanntes Motiv ${unbekannt.join(", ")}; bekannt: ${namen.join(", ")}`);
  const dran = namen.filter((n) => (nur ? nur.includes(n) : aufnahmen.includes(n)));
  const messen = dran.includes(MESSUNG);
  if (messen && dran.length > 1) throw new Error("Der Messlauf läuft allein, sonst reicht die Frist nicht.");
  vaultPfad = stagingVaultDir(REPO_NAME);
  const pluginDir = join(vaultPfad, ".obsidian", "plugins", PLUGIN_ID);
  requireEigenerBuild(join(pluginDir, "main.js"), join(cwd(), "main.js"));
  // Ein liegengebliebenes Bild eines früheren Laufs sähe nach Erfolg aus.
  for (const n of dran) for (const f of [`${n}.png`, `${n}.json`, `${n}.lage.json`, ...(n === BREIT.name || n === SCHMAL.name ? [n] : [])]) rmSync(join(cwd(), OUT_DIR, f), { recursive: true, force: true });

  const haenge = async (): Promise<Cdp> => {
    const c = await attachTo("workspace", port, REPO_NAME);
    if (!c) throw new Error(`Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.`);
    await requireVisible(c);
    console.log(`Instanz: ${(await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" })).hinweis}`);
    return c;
  };
  let cdp = await haenge();
  let entladen = (): void => undefined;
  let reicher: CorsDurchreicher | null = null;
  let fehler = 0;
  let mobil = false;
  try {
    if ((await cdp.evaluate<string>("return app.vault.adapter.basePath;")) !== vaultPfad) throw new Error(`Die Instanz auf Port ${port} hat nicht den Staging-Vault geöffnet`);
    // Der Messlauf schreibt keine Bilder; er darf auch mit unsauberem Baum laufen.
    const herkunft = messen ? null : await herkunftAus(cdp, cwd(), PLUGIN_ID);
    entladen = modellBereit();
    reicher = await corsDurchreicher({ ziel: "http://127.0.0.1:1234" });
    endpunkt = reicher.url;
    bestandVorher = bestand();
    const daten = readFileSync(join(pluginDir, "data.json"));
    const konfig = await cdp.evaluate<unknown[]>(`return ${q(KONFIG)}.map((k) => app.vault.getConfig(k) ?? null);`);
    const bereit = async (): Promise<void> => {
      await cdp.evaluate(`for (const [k, v] of [["showRibbon", false], ["readableLineLength", false], ["showInlineTitle", false], ["propertiesInDocument", "source"]]) app.vault.setConfig(k, v); return true;`);
      await dunkelBereit(cdp, { zoom: 1 });
    };
    try {
      await bereit();
      await beispieleAnlegen(cdp);
      for (const name of dran) {
        try {
          if (name === MESSUNG) await messung(cdp);
          else if (name === BREIT.name || name === SCHMAL.name) console.log(`  ✓ ${await sequenz(cdp, name === BREIT.name ? BREIT : SCHMAL, herkunft as Herkunft)}`);
          else {
            const istMobil = name.endsWith("-mobil");
            const v = VORLAGEN.find((x) => x.name === name.replace(/-mobil$/, "")) as Vorlage;
            if (istMobil && !mobil) {
              mobil = true;
              cdp = await mobilEin(cdp, haenge, { dichte: DICHTE_MOBIL, breite: TELEFON.width, hoehe: TELEFON.height });
              await bereit();
            }
            console.log(`  ✓ ${await nimmMotiv(cdp, motiv(v, istMobil), { outDir: OUT_DIR, dichte: istMobil ? DICHTE_MOBIL : DICHTE, herkunft: herkunft as Herkunft })}`);
          }
        } catch (e) {
          fehler++;
          console.log(`  ✗ ${name}: ${e instanceof ErkennungsFehler ? "Treiber erkennt den Zustand nicht: " : ""}${(e as Error).message}`);
          if (e instanceof ErkennungsFehler) break; // Die übrigen Motive läsen mit demselben Fehler.
        }
      }
    } finally {
      // Der Vault steht danach wieder so da wie nach `shots --setup`.
      await cdp.evaluate(`
        const desk = ${DESK};
        if (desk) { desk.panelHost.abortAll(); await desk.panelHost.discard(); }
        app.workspace.detachLeavesOfType(${q(VIEW)});
        return true;
      `).catch(() => undefined);
      await loesche(cdp, new Set(bestandVorher)).catch((e: Error) => { fehler++; console.log(`  ✗ Vault steht nicht wieder: ${e.message}`); });
      await cdp.evaluate(`await app.plugins.disablePlugin(${q(PLUGIN_ID)}); return true;`);
      writeFileSync(join(pluginDir, "data.json"), daten);
      await cdp.evaluate(`
        const werte = ${q(konfig)};
        ${q(KONFIG)}.forEach((k, i) => app.vault.setConfig(k, werte[i] ?? undefined));
        document.getElementById("listing-ohne-rand")?.remove();
        app.updateTheme();
        await app.plugins.enablePlugin(${q(PLUGIN_ID)});
        return true;
      `);
      if (mobil) await mobilAus(cdp);
    }
  } finally {
    await reicher?.close();
    entladen();
    cdp.close();
  }
  if (fehler > 0) throw new Error(`${fehler} Motiv(e) offen`);
  if (!messen) console.log("\nJetzt die Bilder ANSEHEN.");
}

main().then(() => exit(0), (e: Error) => { console.error(e.message); exit(1); });
