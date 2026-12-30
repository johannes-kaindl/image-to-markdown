/**
 * GUI-Smoke — die Pruefpunkte aus `docs/SMOKE.md` gegen ein LAUFENDES Obsidian.
 *
 * Warum es das gibt (CORE-TEST-02): 498 gruene Unit-Tests sagen nichts darueber, ob die
 * Sidebar im echten Workspace entsteht, ob `metadataCache` die Backlinks liefert, aus
 * denen die Idempotenz-Anzeige folgt, oder ob pdf.js mit seinem als Blob-URL
 * eingebetteten Worker im Renderer laedt. Was gegen einen Mock geprueft ist, ist
 * spezifiziert — nicht getestet.
 *
 * Die CDP-Bruecke wird IMPORTIERT, nicht kopiert: sie liegt zentral im Dach
 * (`obsidian-plugins/tools/obsidian-cdp/`). Fehlt ihr etwas, wird es DORT ergaenzt.
 *
 * ## Ablauf (Zweitinstanz, nie die laufende Instanz)
 *
 * Die laufende Obsidian-Instanz ist geteilte Infrastruktur; dieser Treiber quittet sie nicht
 * und haengt sich nicht ungefragt an sie. Er laeuft gegen eine eigene Instanz mit eigenem
 * Profil und eigenem Port (`--port` ist Pflicht, es gibt keinen Standardport):
 *
 * Lauf: `tools/obsidian-cdp/messlauf.sh` (Dach, README § Messlauf in einem Aufruf) startet die Zweitinstanz, hält den Lock (`--exclusive focus`, davor, mit `export`)
 * und räumt auf; das Rezept steht nur dort. Für diesen Treiber: `REPO=image-to-markdown SETUP_BEFEHL='npm run shots -- --setup'`.
 *
 * Weitere Läufe (als `SMOKE_ARGS`):
 *   --with-model   # + die drei Modell-Punkte
 *
 * Besonderheiten dieses Treibers (aus dem früheren Rezept übernommen):
 *   Setup über ein anderes Skript: npm run shots -- --setup   # Vault aus dem getrackten Fixture
 *   export OBSIDIAN_PLUGIN_DIR="$STAGING_VAULTS_DIR/image-to-markdown/.obsidian/plugins/image-to-markdown"
 *   npm run deploy   # PFLICHT: der Lauf misst den deployten Build
 *
 * Den Vertrauensdialog und den Restricted Mode eines frischen Profils erledigt der Treiber
 * selbst (`bereiteInstanzVor`); je Messlauf ein frischer Prozess, der erste Lauf nach der
 * Profilanlage ist ein Aufwaermlauf. `npm run deploy` ist keine Bequemlichkeit: seit dem
 * Herkunfts-Guard (`requireEigenerBuild`, s. `main()`) bricht der Lauf ab, wenn im Vault ein
 * anderer Build liegt als der gebaute Repo-Stand — eine Store-Installation etwa, die
 * dieselbe Versionsnummer traegt. Ein gruener Lauf gegen fremden Code ist schlimmer als kein
 * Lauf, weil ein gruener Punkt nicht untersucht wird.
 *
 * Der CDP-Lock ist die Eintrittskarte, nicht die Kuer: ohne ihn blockt der PreToolUse-Guard
 * jeden Zugriff. `--exclusive focus`, weil dieser Treiber das Fenster nach vorn holt.
 *
 * ## Bilanz
 *
 * Vier Zustaende (CORE-TEST-19): gruen · rot · uebersprungen · nichts gemessen. Die Soll-Liste
 * `PUNKTE` ist der Nenner. `uebersprungen` heisst „in dieser Lage nicht anwendbar" (die drei
 * Modell-Punkte ohne `--with-model`); ein Punkt, dessen Gegenstand nicht erreicht wurde (der
 * Lauf warf), ist „nichts gemessen" und setzt Exit 1. Abbruch des Treibers ist Exit 2.
 *
 * ## Warum der Kernlauf kein Modell braucht
 *
 * Ein Smoke, der einen erreichbaren Vision-Endpoint voraussetzt, misst die Laune eines
 * LLM mit und ist nicht reproduzierbar gruen. Alles, was ohne Lauf entscheidbar ist —
 * Listen-Aufbau, Idempotenz, PDF-Seitenzahl, Empty-State — steht deshalb im Kernlauf;
 * die zwei Punkte, die zwingend einen Lauf brauchen, hinter `--with-model`.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { boxAround, capture } from "../../../tools/obsidian-cdp/shot.js";
import { argv, cwd } from "node:process";

import {
  attachTo,
  beimAbbruch,
  bereiteInstanzVor,
  Cdp,
  clickReal,
  closeExtraLeaves,
  entferneFakeManager,
  installFakeManager,
  istAbgebrochen,
  messeAlleEinstellungsSeiten,
  mitAufraeumen,
  oeffnePluginEinstellungen,
  openExisting,
  pollUntil,
  requireVisible,
  schliesseEinstellungen,
  warteAufFakeManagerHoerer,
} from "../../../tools/obsidian-cdp/cdp.js";
import { echoText, startLlmStub } from "../../../tools/obsidian-cdp/llm-stub.js";
import { fakeManagerAendereMit } from "../../../tools/obsidian-cdp/fake-manager.js";
import {
  fokusAufraeumSkript,
  fokusStandSkript,
  gegenprobeErreichbarkeit,
  messeErreichbarkeit,
  messeFokusFenster,
  type PflichtTeilurteil,
} from "../../../tools/obsidian-cdp/pflichtpunkte.js";
import { createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import { requireEigenerBuild } from "../../../tools/obsidian-cdp/vault.js";
import { MODES, familyFromName } from "../src/vendor/kit/sampling-profiles";
import { MODE } from "../src/vendor/kit-app/image-to-markdown/core/request-params";

const PLUGIN_ID = "image-to-markdown";
const VIEW_TYPE = "image-to-markdown-view";
const SIDEBAR = `.workspace-leaf-content[data-type='${VIEW_TYPE}']`;

/** Notizen des Fixtures. Namen stehen hier EINMAL — ein Tippfehler soll ein roter Punkt
 *  mit Dateinamen sein, kein stilles "0 Zeilen gefunden". */
const NOTIZ = {
  bilder: "Field notes.md",
  transkript: "Field notes (transcript).md",
  pdf: "Trail handbook.md",
  leer: "Reading list.md",
};

interface Ergebnis {
  ok: boolean;
  /** Was gemessen wurde — bei Fehlschlag inklusive der Meldung, die der Pruefling selbst
   *  anzeigt. Ein roter Punkt, der nur Zahlen nennt, blockiert die Fehlersuche aktiv
   *  (CORE-TEST-14). */
  detail: string;
}

/** Verbindungsdaten des Laufs. Zwei Pruefpunkte brauchen ein ZWEITES Fenster (die
 *  Einstellungen sind ab Obsidian 1.13 ein eigenes CDP-Target); `run` bekommt aber nur
 *  das Workspace-`cdp`. Wird in `main()` gesetzt, bevor ein Punkt laeuft. */
let verbindung = { port: 0, vault: "image-to-markdown" };

/** Soll-Liste aller Pruefpunkte = der Nenner der Bilanz (CORE-TEST-19). Ein Punkt, der hier
 *  steht und nie aufgezeichnet wird, zaehlt als „nichts gemessen"; ein Tippfehler in
 *  `PRUEFPUNKTE[].key` faellt am Typ auf. */
/** Schlüsselbund-Einträge, die V10 mit einem Platzhalter angelegt hat; der Aufräum-Schritt löscht sie auch nach einem Abbruch. */
const platzhalterIds = new Set<string>();
const loeschePlatzhalter = async (cdp: Cdp): Promise<boolean> => {
  if (platzhalterIds.size === 0) return true;
  const weg = await cdp.evaluate<boolean>(`
    return ${JSON.stringify([...platzhalterIds])}.every((id) => { app.secretStorage.deleteSecret(id); return !app.secretStorage.getSecret(id); });
  `).catch(() => false);
  if (weg) platzhalterIds.clear();
  return weg;
};

/** Optional: mit `SHOT_DIR=<ordner>` nimmt der Lauf die Flaeche nach dem Gemma-Punkt auf (Sichtpruefung des Denkblocks). Aufnahmen gehoeren
 *  unter `--exclusive focus`: unter einem Port-Lock haengt `Page.captureScreenshot` bei verdecktem Fenster. */
async function haltePanelBild(cdp: Cdp, name: string, selector: string): Promise<void> {
  const dir = process.env.SHOT_DIR;
  if (dir === undefined || dir === "") return;
  try {
    mkdirSync(dir, { recursive: true });
    await cdp.evaluate(`const d = document.querySelector(".okit-stream-reasoning, .img2md-reasoning"); if (d) d.open = true; const k = document.querySelector(".img2md-card"); if (k) k.scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 400)); return true;`);
    const r = await boxAround(cdp, [selector], 4);
    const png = await capture(cdp, r ?? undefined, 1, {});
    writeFileSync(join(dir, `${name}.png`), png);
    console.log(`  · Bild: ${join(dir, `${name}.png`)}`);
  } catch (e) {
    console.log(`  · Bild ${name} nicht aufgenommen: ${(e as Error).message}`);
  }
}

/** Stellt einen Fake-Endpunkt mit dem Modell `modell` als einzige Zeile ein, laesst die offene Sidebar nachziehen und fuehrt `fn` aus; danach wird alles zurueckgestellt.
 *  Die Denk-Steuerung der Modellzeile zeigt seit Kit 0.73.0 nur etwas, wenn das Modell Stufen hat (Familie aus dem Modellnamen). */
async function mitFakeModell<T>(cdp: Cdp, modell: string, request: unknown, fn: (sicht: { url: string; bodies: unknown[] }) => Promise<T>): Promise<T> {
  // Der Fake nennt in der Antwort das Modell der Zeile: antwortet er mit einem anderen, zeigt die Sidebar eine Notice („andere Modellfamilie“) in der Ecke, und ein folgender Klick trifft sie.
  const sicht = await startFakeChat({ models: [modell], antwortModell: modell });
  const vor = await verbindungVorher(cdp);
  try {
    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.settings.visionEndpoints = [{ url: ${JSON.stringify(sicht.url)}, model: ${JSON.stringify(modell)} }];
      p.settings.request = ${JSON.stringify(request)};
      p.settings.choice = {};
      p.llm.invalidate();
      await p.llm.resolve({ force: true });
      for (const l of app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})) { l.view.refreshThinking(); }
      await new Promise((x) => setTimeout(x, 600));
      return true;
    `);
    return await fn(sicht);
  } finally {
    await sicht.close();
    await stelleVerbindungWieder(cdp, vor);
  }
}

const CL_MANAGER_ID = "llm-endpoint-manager";
const CL_MODELL = "claude-haiku-5-5";
const CL_SCHLUESSEL = "sk-ant-smoke-image-to-markdown";
const CL_ANTWORT = "Claude-Transkript";
/** Fake-Manager mit zwei Eintraegen, der Claude-Eintrag VORN (so waere er der Treffer von „Automatisch“ ohne den Opt-in „explicit“), dahinter ein lokaler
 *  Endpunkt; Gegenstellen sind der Claude-Stub (Messages-API) und ein lokaler Fake. Alles wird zurueckgestellt. Ein echter Manager im Vault bricht den Punkt ab. */
async function mitClaudeManager<T>(cdp: Cdp, fn: (c: { claudeUrl: string; lokalUrl: string; claude: Awaited<ReturnType<typeof startLlmStub>> }) => Promise<T>): Promise<T> {
  const echt = await cdp.evaluate<boolean>(`const m = app.plugins.plugins[${JSON.stringify(CL_MANAGER_ID)}]; return !!m && !m.__fakeManager;`);
  if (echt) throw new Error("das echte Plugin llm-endpoint-manager ist im Vault aktiv — der Fake wuerde es ersetzen");
  const claude = await startLlmStub({
    anbieter: "anthropic",
    schluessel: CL_SCHLUESSEL,
    models: [{ id: CL_MODELL, capabilities: { effort: { supported: true }, thinking: { types: { adaptive: { supported: true } } } } }],
    standard: { text: CL_ANTWORT, model: CL_MODELL },
  });
  const lokal = await startFakeChat();
  const vor = await verbindungVorher(cdp);
  try {
    await installFakeManager(cdp, {
      pluginId: CL_MANAGER_ID,
      endpunkte: [
        { id: "cl-claude", label: "Claude API", url: claude.url, models: [CL_MODELL], defaultModel: CL_MODELL, capabilities: ["chat", "vision"],
          provider: "anthropic", backend: "anthropic", apiKey: CL_SCHLUESSEL, hasSecret: true, transport: "anthropic" },
        { id: "cl-lokal", label: "Lokal", url: lokal.url, models: ["google/gemma-4-e4b"], defaultModel: "google/gemma-4-e4b", capabilities: ["chat", "vision"] },
      ],
      invalidiere: [PLUGIN_ID],
    });
    return await fn({ claudeUrl: claude.url, lokalUrl: lokal.url, claude });
  } finally {
    await entferneFakeManager(cdp, { pluginId: CL_MANAGER_ID, invalidiere: [PLUGIN_ID] }).catch(() => undefined);
    await lokal.close(); await claude.stop();
    await stelleVerbindungWieder(cdp, vor);
  }
}

/** Nur mit `I2M_VORHER_MAIN=<main.js eines früheren Baus>`: Median der Ladezeit (Plugin aus/ein, 9 Läufe) und Größe, vorher und jetzt. Ohne die Variable leer. */
async function messeLadezeit(cdp: Cdp): Promise<string> {
  const vorherPfad = process.env.I2M_VORHER_MAIN;
  if (!vorherPfad) return "";
  const basis = await cdp.evaluate<string>(`return app.vault.adapter.basePath + "/" + app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/main.js";`);
  const jetzt = readFileSync(basis);
  const messe = async (): Promise<number> => cdp.evaluate<number>(`
    const zeiten = [];
    for (let i = 0; i < 9; i++) {
      await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
      const t = performance.now();
      await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
      zeiten.push(performance.now() - t);
    }
    return zeiten.sort((a, b) => a - b)[4];
  `);
  try {
    writeFileSync(basis, readFileSync(vorherPfad));
    const a = await messe();
    writeFileSync(basis, jetzt);
    const b = await messe();
    return ` · Ladezeit (Median aus 9): vorher ${a.toFixed(1)} ms (${readFileSync(vorherPfad).length} Byte), jetzt ${b.toFixed(1)} ms (${jetzt.length} Byte)`;
  } finally {
    writeFileSync(basis, jetzt);
    await cdp.evaluate(`await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)}); await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)}); return true;`);
  }
}

/** Welle 50: Aufbau der Einstellungsseite (Gestalt `jump`): Menü, Zeile „Settings layout“, ein Sprung bewegt die Rollposition. */
async function messeAufbau(cdp: Cdp): Promise<Ergebnis> {
  const e = await oeffnePluginEinstellungen(cdp, PLUGIN_ID);
  try {
    const r = await e.sicht.evaluate<{ menu: number; zeile: string | null; wert: string | null; vor: number; nach: number; fokus: string | null }>(`
      const w = document.querySelector(".modal.mod-settings") ?? document.body;
      const menu = [...w.querySelectorAll(".okit-overview-jump")];
      const name = (el) => el.querySelector(".setting-item-name")?.textContent?.trim() ?? "";
      const zeile = [...w.querySelectorAll(".setting-item")].find((x) => /^(Settings layout|Aufbau der Einstellungen)$/.test(name(x)));
      let roll = (menu.at(-1) ?? w).parentElement;
      while (roll && !(roll.scrollHeight > roll.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(roll).overflowY))) roll = roll.parentElement;
      const vor = roll ? roll.scrollTop : -1;
      menu.at(-1)?.click();
      await new Promise((x) => setTimeout(x, 1000));
      return { menu: menu.length, zeile: zeile ? name(zeile) : null, wert: zeile?.querySelector("select")?.value ?? null, vor, nach: roll ? roll.scrollTop : -1,
        fokus: (activeDocument.activeElement?.textContent ?? "").trim().slice(0, 60) };
    `);
    return { ok: r.menu >= 2 && r.zeile !== null && r.wert === "jump" && r.nach > r.vor, detail: `Menüzeilen ${r.menu} · Zeile ${r.zeile} = ${r.wert} · Rollposition ${r.vor} → ${r.nach} · Fokus „${r.fokus}“` };
  } finally {
    await e.schliessen();
  }
}

/** Welle 50: ein Bild mit dem Preset „mermaid“ über den Befehl transkribieren; `gueltig` sagt, ob eine Notiz entstehen soll. Alles Angelegte wird gelöscht. */
async function messeDiagramm(cdp: Cdp, antwort: string, gueltig: boolean): Promise<Ergebnis> {
  const stub = await startFakeChat({ content: antwort });
  const vor = await verbindungVorher(cdp);
  const notiz = "Smoke diagram.md";
  let vorhanden: string[] = [];
  try {
    await setzeFakeEndpunkt(cdp, stub.url, "google/gemma-4-e4b");
    vorhanden = await cdp.evaluate<string[]>(`return app.vault.getFiles().map((f) => f.path);`);
    const embed = await cdp.evaluate<string>(`const t = await app.vault.adapter.read(${JSON.stringify(NOTIZ.bilder)}); return (t.match(/!\\[\\[[^\\]]+\\.(png|jpe?g|webp)[^\\]]*\\]\\]|!\\[[^\\]]*\\]\\([^)]+\\.(png|jpe?g|webp)\\)/i) ?? [""])[0];`);
    if (!embed) throw new Error("kein Bild-Embed in der Fixture-Notiz");
    await cdp.evaluate(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; p.settings.promptPreset = "mermaid"; await app.vault.create(${JSON.stringify(notiz)}, ${JSON.stringify("# Diagram\n\n")} + ${JSON.stringify(embed)} + "\\n"); return true;`);
    await openExisting(cdp, notiz, "source");
    await cdp.evaluate(`document.querySelectorAll(".notice").forEach((n) => n.remove()); app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":transcribe-active-note")}); return true;`);
    const fertig = await pollUntil<string>(cdp, `const t = [...document.querySelectorAll(".notice")].map((n) => n.textContent).join(" | "); return /Transcribed|transcribed|could not be read|skipped/.test(t) ? t : null;`, 60_000, 250);
    await new Promise((r) => setTimeout(r, 800));
    const stand = await cdp.evaluate<{ neu: string[]; inhalt: string; quelle: string }>(`
      const alt = new Set(${JSON.stringify(vorhanden)});
      const neu = app.vault.getFiles().map((f) => f.path).filter((p) => !alt.has(p) && p !== ${JSON.stringify(notiz)});
      let inhalt = ""; for (const p of neu) inhalt += await app.vault.adapter.read(p);
      return { neu, inhalt, quelle: await app.vault.adapter.read(${JSON.stringify(notiz)}) };
    `);
    const meldung = String(fertig ?? "(keine Meldung)");
    const anfragen = stub.bodies.length;
    const ok = gueltig
      ? stand.neu.length === 1 && stand.inhalt.includes("```mermaid\nflowchart TD") && anfragen === 1
      : stand.neu.length === 0 && stand.quelle.includes(embed) && /Mermaid diagram could not be read/.test(meldung) && anfragen === 3;
    return { ok, detail: `${anfragen} Anfrage(n) · neue Dateien ${JSON.stringify(stand.neu)} · Meldung: ${meldung.slice(0, 220)}` };
  } finally {
    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; p.settings.promptPreset = "default";
      const alt = new Set(${JSON.stringify(vorhanden)});
      if (alt.size) for (const f of app.vault.getFiles()) if (!alt.has(f.path)) await app.vault.delete(f);
      return true;
    `).catch(() => undefined);
    await stub.close();
    await stelleVerbindungWieder(cdp, vor);
  }
}

const PUNKTE = [
  "A1", "A2", "B1", "B2", "C1", "C2", "B3", "D1", "E1", "E2", "E3", "F1", "F2", "F3", "CL1", "CL2", "CL3",
  "N1", "N2", "N3", "N4", "N5", "N6", "ML1", "ML2", "ML3", "ML4", "ML5", "ML6", "ML7", "ML8", "ML9", "ML10", "LK1", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8", "V9", "V10", "R1", "P1", "P1b", "P2", "P2b", "G1", "G2", "G3",
  "DG1", "DG2", "HI1", "MF1", "PD1", "NB1", "SM1", "SM2",
] as const;
type PunktName = (typeof PUNKTE)[number];

/** Befund von `bereiteInstanzVor` (Vertrauensdialog, Restricted Mode) — gehoert in A1. */
let instanzHinweis = "";

interface Pruefpunkt {
  key: PunktName;
  titel: string;
  /** true = braucht einen erreichbaren Vision-Endpoint (nur mit --with-model). */
  modell?: boolean;
  run(cdp: Cdp): Promise<Ergebnis>;
}

/** Sichtbarer Meldungstext des Prueflings — fuer die Diagnose eines roten Punktes.
 *  Bewusst ueber die plugin-eigenen Anker, nicht ueber Obsidians globalen `.notice`:
 *  in den schreiben alle Plugins des Vaults. */
async function meldungen(cdp: Cdp): Promise<string> {
  return await cdp.evaluate<string>(`
    const wurzel = document.querySelector(${JSON.stringify(SIDEBAR)});
    if (!wurzel) return "(Sidebar nicht im DOM)";
    const texte = [...wurzel.querySelectorAll(".img2md-error, .img2md-error-msg, .img2md-empty")]
      .map((e) => e.textContent.trim()).filter(Boolean);
    return texte.length ? texte.join(" | ") : "(keine Meldung sichtbar)";
  `);
}

/** Notiz oeffnen und warten, bis die Sidebar sie verarbeitet hat.
 *  `openExisting`, nicht `openNote`: letzteres UEBERSCHREIBT die Datei mit dem
 *  uebergebenen Body — an Fixture-Notizen ist das fatal (gemessen 2026-08-15 in
 *  3d-codeblocks: drei Fixture-Notizen auf 0 Bytes). */
async function zeigeNotiz(cdp: Cdp, pfad: string): Promise<void> {
  // ⚠️ Das Oeffnen kann im ersten Lauf nach Deploy und frischem Prozess ins Leere gehen
  // (gemessen 2026-10-18, Welle 24: `Reading list.md` wurde in 10 s nicht aktiv, B3 stand
  // auf „nichts gemessen", in den Folgelaeufen am selben Prozess nie). Die Mutation
  // (Oeffnen) wird deshalb bis zu dreimal wiederholt, jeweils mit eigener Wartephase;
  // die Meldung nennt am Ende, WAS stattdessen aktiv war.
  // Hat die Seitenleiste noch Ergebnisse eines früheren Punktes, hält das Auftrags-Fenster sein Ziel fest („Target kept“) und folgt der neuen Notiz nicht: erst verwerfen.
  await cdp.evaluate(`
    const desk = app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0]?.view?.desk;
    if (desk && !desk.panelHost.busy()) desk.panelHost.discard();
    return true;
  `);

  const VERSUCHE = 3;
  let aktiv: string | null = null;
  for (let versuch = 1; versuch <= VERSUCHE && !aktiv; versuch++) {
    await openExisting(cdp, pfad, "preview");

    // ⚠️ Nicht auf "Liste ODER Empty-State steht" warten: beides steht schon von der
    // VORHERIGEN Notiz da, die Bedingung ist also sofort erfuellt und die Messung greift
    // den alten Zustand ab. Gemessen am 2026-08-30 beim ersten Lauf — die Zeilenliste kam
    // leer zurueck, obwohl die Sidebar zwei Zeilen zeigte. Das ist die Falle "der
    // Pruefpunkt wartet auf eine andere Bedingung, als er behauptet", und sie ist teurer
    // als ein dauerhaft roter Punkt, weil sie nur manchmal zuschlaegt.
    aktiv = await pollUntil<string>(cdp, `
      const f = app.workspace.getActiveFile();
      return f && f.path === ${JSON.stringify(pfad)} ? f.path : null;
    `, 5_000, 200);
  }
  if (!aktiv) {
    const stattdessen = await cdp.evaluate<string>(`
      const f = app.workspace.getActiveFile();
      return \`aktiv ist "\${f?.path ?? "(keine)"}", Datei im Vault: \${app.vault.getAbstractFileByPath(${JSON.stringify(pfad)}) ? "ja" : "nein"}\`;
    `);
    throw new Error(`"${pfad}" wurde nach ${VERSUCHE} Oeffnungsversuchen nicht zur aktiven Datei (${stattdessen})`);
  }

  // Und dann auf den Marker der VIEW warten, nicht auf einen DOM-Zustand: `aktive Datei`
  // wechselt, bevor die View reagiert hat, und ein blosses "Liste steht still" ist in
  // dieser Luecke ebenfalls erfuellt — die alte Liste steht ja still. Genau so meldete
  // B3 am 2026-08-30 "1 Zeile" fuer eine Notiz ohne Bilder: gemessen wurde die
  // Transkript-Notiz des vorherigen Punktes.
  //
  // `desk.sourcePath()` ist der Zustand, der sagt "ich habe DIESE Datei
  // verarbeitet" — deshalb wird er gefragt und nicht das DOM. Auf den erwarteten INHALT
  // zu warten waere der andere Fehler: ein Punkt, der auf sein eigenes Soll wartet, kann
  // nicht mehr rot werden.
  const verarbeitet = await pollUntil<string>(cdp, `
    const blatt = app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0];
    const gesehen = blatt?.view?.desk?.sourcePath?.() ?? null;
    return gesehen === ${JSON.stringify(pfad)} ? gesehen : null;
  `, 15_000, 250);
  if (!verarbeitet) {
    const gesehen = await cdp.evaluate<string>(`
      const blatt = app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0];
      return String(blatt?.view?.desk?.sourcePath?.() ?? "(keine View)");
    `);
    throw new Error(`Sidebar verarbeitete "${pfad}" nicht — sie steht auf "${gesehen}"`);
  }
}

/** Pflichtpunkte (Welle 26, §3a): ein Urteil der Bruecken-Bausteine wird zum Ergebnis dieses Treibers. „nichts gemessen"
 *  wirft, der Hauptlauf zaehlt den Wurf als „nichts gemessen" (nicht rot). */
function ausUrteil(u: PflichtTeilurteil): Ergebnis {
  if (u.urteil === "nichts-gemessen") throw new Error(`Messung ungueltig: ${u.detail}`);
  return { ok: u.urteil === "gruen", detail: u.detail };
}

const PDF_VON = `${SIDEBAR} .img2md-pdf-from`;
const KARTEN = `${SIDEBAR} .okit-prompt-panel-rounds`;
const ROLLBEREICH = `${SIDEBAR} .view-content`;
const FUSS_KNOEPFE = [`${SIDEBAR} .okit-prompt-panel-accept`, `${SIDEBAR} .okit-prompt-panel-discard`];

/** Renderer-Vorspann: die Seitenleiste ist das Auftrags-Fenster des Kits, Bild-Auswahl (`desk.list`) und Sitzung (`desk.session()`) liegen am Desk der View. `lauf()` startet die Auswahl und wartet auf das Ende der Warteschlange. */
const DESK = `
  const view = app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0].view;
  const desk = view.desk;
  const ruhe = async () => { await new Promise((r) => setTimeout(r, 50)); for (let i = 0; i < 600 && desk.panelHost.busy(); i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 150)); };
  const lauf = async () => { if (!desk.startBatch()) throw new Error("Lauf nicht gestartet (nichts gewählt oder besetzt)"); await ruhe(); };
  const leeren = () => { desk.panelHost.discard(); };
  const waehleEins = () => {
    const bild = desk.list.items.find((i) => i.supported);
    if (!bild) throw new Error("kein unterstuetztes Bild in der Liste");
    for (const i of desk.list.items) if (i.supported && desk.list.isSelected(i.link) !== (i === bild)) desk.list.toggle(i.link);
    return bild;
  };
  const runden = () => desk.session().rounds.rounds;
`;

/** Stellt den Zustand her, den die Fussknoepfe brauchen: fertige Karten (Stub statt Modell, Rezept von R1). Gibt zurueck, wie viele
 *  Karten fertig sind; die Stubs sind beim Rueckkehren wieder ausgebaut. */
async function stelleFertigeKartenHer(cdp: Cdp): Promise<number> {
  await zeigeNotiz(cdp, NOTIZ.bilder);
  return await cdp.evaluate<number>(`
    ${DESK}
    const deps = view.deps;
    const orig = deps.transcribeStream;
    const model = deps.getModel();
    deps.transcribeStream = async (_pfad, _item, onContent) => { onContent("T0"); return { content: "T0", reasoning: "", model }; };
    try {
      leeren();
      for (const i of desk.list.items) if (i.supported && !desk.list.isSelected(i.link)) desk.list.toggle(i.link);
      await lauf();
      return runden().length;
    } finally {
      deps.transcribeStream = orig;
    }
  `);
}

/** Die Mutation fuer ein Zahlenfeld: `fokusMutationSkript` der Bruecke ruft `setSelectionRange`, das bei `type=number` wirft. Hier:
 *  Fokus setzen, Feld markieren, Ziffer tippen. Misst danach, ob der Fokus im Feld LIEGT, sonst ist die Probe gegenstandslos. */
async function fokusInZahlenfeld(cdp: Cdp, selector: string, text: string): Promise<PflichtTeilurteil | null> {
  const stand = await cdp.evaluate<{ da: boolean; treffer: boolean; wert: string | null }>(`
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return { da: false, treffer: false, wert: null };
    el.focus();
    if (el.select) el.select();
    document.execCommand("insertText", false, ${JSON.stringify(text)});
    const a = document.activeElement;
    return { da: true, treffer: a === el, wert: el.value };
  `);
  if (!stand.da) return { urteil: "nichts-gemessen", detail: `kein Feld ${selector} im DOM` };
  if (!stand.treffer || stand.wert !== text) {
    return { urteil: "nichts-gemessen", detail: `die Vorbedingung fehlt: nach dem Tippen liegt der Fokus ${stand.treffer ? "im Feld" : "nicht im Feld"}, value=${JSON.stringify(stand.wert)} (erwartet ${JSON.stringify(text)})` };
  }
  return null;
}

/** NB1. Der Bildserver läuft auf diesem Rechner und zählt, was Obsidian abruft; ins Netz geht nichts. Die Kontrolle ist eine Notiz, die denselben Text roh enthält: Sie muss in beiden
 *  Ansichten laden, sonst sagt eine Null an der Transkript-Notiz nichts aus. */
async function messeNetzbild(cdp: Cdp): Promise<Ergebnis> {
  const abrufe: string[] = [];
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const server = createServer((req, res) => {
    abrufe.push(req.url ?? "");
    res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store", "access-control-allow-origin": "*" });
    res.end(png);
  });
  await new Promise<void>((ok, fehler) => { server.once("error", fehler); server.listen(0, "127.0.0.1", ok); });
  const basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const text = (wer: string): string => `Anfang ![Turm](${basis}/${wer}-md.png) Mitte [Seite](https://example.org/seite)\n\n<img src="${basis}/${wer}-html.png">\n\nEnde`;
  const QUELLE = "Netzbild Quelle.md", BILD = "netzbild-quelle.png", KONTROLLE = "Netzbild Kontrolle.md";
  const angelegt = [QUELLE, BILD, KONTROLLE];
  /** Öffnet die Notiz in einer Ansicht und nennt die Abrufe seitdem. Der Server merkt sich nichts und verbietet das Zwischenspeichern. */
  const abrufeIn = async (pfad: string, ansicht: "preview" | "live"): Promise<string[]> => {
    const ab = abrufe.length;
    const steht = await cdp.evaluate<boolean>(`
      const leaf = app.workspace.getLeaf("tab");
      await leaf.openFile(app.vault.getAbstractFileByPath(${JSON.stringify(pfad)}), { state: ${ansicht === "preview" ? '{ mode: "preview" }' : '{ mode: "source", source: false }'} });
      await new Promise((r) => setTimeout(r, 2500));
      const da = leaf.view.containerEl.textContent.includes("Ende");
      leaf.detach();
      return da;
    `);
    if (!steht) throw new Error(`${pfad} zeigt in der Ansicht ${ansicht} ihren Text nicht`);
    return abrufe.slice(ab);
  };
  return await mitAufraeumen(async () => {
    await cdp.evaluate(`
      const vorlage = app.vault.getFiles().find((f) => f.name === "field-notes.png");
      if (!vorlage) throw new Error("field-notes.png fehlt im Vault");
      await app.vault.createBinary(${JSON.stringify(BILD)}, await app.vault.readBinary(vorlage));
      await app.vault.create(${JSON.stringify(QUELLE)}, "![[${BILD}]]\\n");
      await app.vault.create(${JSON.stringify(KONTROLLE)}, ${JSON.stringify(text("roh"))});
      return true;
    `);
    const kontrolle = { lese: await abrufeIn(KONTROLLE, "preview"), live: await abrufeIn(KONTROLLE, "live") };
    if (kontrolle.lese.length < 2 || kontrolle.live.length < 2) throw new Error(`die Kontrolle mit dem rohen Text lädt nicht (Leseansicht ${kontrolle.lese.length}, Live-Vorschau ${kontrolle.live.length} Abrufe, soll je mindestens 2)`);
    await zeigeNotiz(cdp, QUELLE);
    await pollUntil<boolean>(cdp, `const d = app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0].view.desk; return d.list.items.some((i) => i.supported) ? true : null;`, 10_000, 200);
    const pfad = await cdp.evaluate<string>(`
      ${DESK}
      const deps = view.deps, orig = deps.transcribeStream, model = deps.getModel(), text = ${JSON.stringify(text("notiz"))};
      const davor = new Set(app.vault.getMarkdownFiles().map((f) => f.path));
      deps.transcribeStream = async (_pfad, _item, onContent) => { onContent(text); return { content: text, reasoning: "", model }; };
      try { leeren(); waehleEins(); await lauf(); await desk.writeAll(); } finally { deps.transcribeStream = orig; }
      const neu = app.vault.getMarkdownFiles().map((f) => f.path).filter((p) => !davor.has(p));
      if (neu.length !== 1) throw new Error("neue Notizen: " + JSON.stringify(neu));
      return neu[0];
    `);
    angelegt.push(pfad);
    await zeigeNotiz(cdp, NOTIZ.leer);
    const notiz = { lese: await abrufeIn(pfad, "preview"), live: await abrufeIn(pfad, "live") };
    const roh = await cdp.evaluate<string>(`return await app.vault.adapter.read(${JSON.stringify(pfad)});`);
    const adressen = [`${basis}/notiz-md.png`, `${basis}/notiz-html.png`].filter((a) => roh.includes(a)).length;
    const link = roh.includes("[Seite](https://example.org/seite)");
    // Auch das Schreiben und die Seitenleiste zählen: über den ganzen Lauf darf kein Bild der Notiz abgerufen worden sein.
    const gesamt = abrufe.filter((u) => u.includes("notiz-")).length;
    return { ok: gesamt === 0 && adressen === 2 && link,
      detail: `Abrufe an der Notiz: Leseansicht ${notiz.lese.length}, Live-Vorschau ${notiz.live.length}, insgesamt ${gesamt} · Kontrolle mit rohem Text: ${kontrolle.lese.length} und ${kontrolle.live.length} · Adressen als Text ${adressen} von 2, Link ${link ? "bleibt" : "FEHLT"}` };
  }, async () => {
    await cdp.evaluate(`
      ${DESK}
      leeren();
      for (const p of ${JSON.stringify(angelegt)}) { const f = app.vault.getAbstractFileByPath(p); if (f) await app.vault.delete(f); }
      return true;
    `).catch(() => undefined);
    server.closeAllConnections();
    await new Promise<void>((ok) => { server.close(() => { ok(); }); });
  }, "Netzbild-Probe abräumen");
}

const PRUEFPUNKTE: Pruefpunkt[] = [
  {
    key: "A1",
    titel: "Plugin geladen, deployte Version gelesen",
    async run(cdp) {
      const roh = await cdp.evaluate<string>(`
        const aktiv = app.plugins.enabledPlugins.has(${JSON.stringify(PLUGIN_ID)});
        // Die Version aus plugin.manifest ist der Stand vom APP-START, nicht der
        // deployte — Obsidian liest die Manifeste beim Start und aktualisiert sie bei
        // enablePlugin NICHT. Eine Zahl, die genau dann irrefuehrt, wenn man ihr glaubt
        // (gemessen 2026-08-22, json_viewer).
        const pfad = app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/manifest.json";
        let deployt = null;
        try { deployt = JSON.parse(await app.vault.adapter.read(pfad)).version; } catch (e) { deployt = "(" + e.message + ")"; }
        return JSON.stringify({ aktiv, deployt, speicher: app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.manifest?.version ?? null });
      `);
      const d = JSON.parse(roh) as { aktiv: boolean; deployt: string; speicher: string | null };
      return {
        // `speicher === null`: Obsidian kennt das Plugin, hat es aber nicht geladen (frisches
        // Profil im Restricted Mode). Ohne diese Bedingung stand A1 gruen, waehrend alle
        // folgenden Punkte ins Leere griffen.
        ok: d.aktiv && d.speicher !== null && /^\d+\.\d+\.\d+/.test(d.deployt),
        detail: `aktiv=${d.aktiv} · deployt=${d.deployt} · im Speicher=${d.speicher} · ${instanzHinweis}`,
      };
    },
  },
  {
    key: "A2",
    titel: "Sidebar oeffnet beim ERSTEN Aufruf sichtbar",
    async run(cdp) {
      // Die Ausgangslage eines frisch installierten Plugins herstellen: KEINE View, und
      // der rechte Split zu (so steht ein neuer Vault da). Ohne das misst der Punkt den
      // ZWEITEN Aufruf — und der nimmt einen anderen Zweig (`revealLeaf` statt
      // `setViewState`) und ist immer gruen. Ein Punkt, der den einzigen brechenden Pfad
      // gar nicht betritt, ist gruen am Falschen.
      await cdp.evaluate(`
        app.workspace.detachLeavesOfType(${JSON.stringify(VIEW_TYPE)});
        await new Promise((r) => setTimeout(r, 400));
        app.workspace.rightSplit.collapse();
        await new Promise((r) => setTimeout(r, 400));
        return true;
      `);
      await cdp.evaluate(`
        await app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":open-sidebar")});
        await new Promise((r) => setTimeout(r, 900));
        return true;
      `);
      // getClientRects statt querySelector: ein Banner, das nur `hidden` ist, haengt
      // weiter im DOM — Existenz ist kein Beleg fuer Sichtbarkeit (json_viewer 2026-08-22).
      const roh = await cdp.evaluate<string>(`
        const el = document.querySelector(${JSON.stringify(SIDEBAR)});
        if (!el) return JSON.stringify({ da: false });
        const r = el.getBoundingClientRect();
        return JSON.stringify({ da: true, rects: el.getClientRects().length, w: Math.round(r.width), h: Math.round(r.height), collapsed: app.workspace.rightSplit.collapsed });
      `);
      const d = JSON.parse(roh) as { da: boolean; rects?: number; w?: number; h?: number; collapsed?: boolean };
      if (!d.da) return { ok: false, detail: "Blatt mit data-type='image-to-markdown-view' nicht im DOM" };
      const sichtbar = (d.rects ?? 0) > 0 && (d.w ?? 0) > 50 && (d.h ?? 0) > 50;
      // Fuer die FOLGENDEN Punkte ausklappen, egal wie dieser ausging: sie messen an
      // einer sichtbaren View (Empty-State ueber getClientRects), und ein zugeklappter
      // Split wuerde sie alle rot faerben — mit einer Ursache, die nicht ihre ist.
      await cdp.evaluate(`app.workspace.rightSplit.expand(); await new Promise((r) => setTimeout(r, 500)); return true;`);
      return {
        ok: sichtbar,
        detail: sichtbar
          ? `${d.w}x${d.h} px, ${d.rects} Rect(s)`
          : `View entstand (${d.w}x${d.h} px), blieb aber unsichtbar — rechter Split `
            + `${d.collapsed ? "zugeklappt" : "offen"}. Fuer den Nutzer: Klick aufs `
            + `Ribbon-Icon tut sichtbar nichts, erst der zweite Klick oeffnet.`,
      };
    },
  },
  {
    key: "B1",
    titel: "Quellen der Notiz erkannt (PNG + HEIC)",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.bilder);
      const roh = await cdp.evaluate<string>(`
        const wurzel = document.querySelector(${JSON.stringify(SIDEBAR)});
        const namen = [...wurzel.querySelectorAll(".img2md-item .img2md-name")].map((e) => e.textContent.trim());
        return JSON.stringify(namen);
      `);
      const namen = JSON.parse(roh) as string[];
      const ok = namen.length === 2
        && namen.some((n) => n.includes("field-notes.png"))
        && namen.some((n) => n.includes("photo.heic"));
      return {
        ok,
        detail: ok ? namen.join(", ") : `erwartet 2 (field-notes.png, photo.heic), bekam ${namen.length}: [${namen.join(", ")}] · ${await meldungen(cdp)}`,
      };
    },
  },
  {
    key: "B2",
    titel: "HEIC angezeigt, aber nicht auswaehlbar",
    async run(cdp) {
      const roh = await cdp.evaluate<string>(`
        const wurzel = document.querySelector(${JSON.stringify(SIDEBAR)});
        const zeilen = [...wurzel.querySelectorAll(".img2md-item")].map((zeile) => ({
          name: zeile.querySelector(".img2md-name")?.textContent.trim() ?? "?",
          // :scope > erzwingt die direkte Kindschaft — ein querySelector im Container
          // findet Nachfahren beliebiger Tiefe und mischt sonst fremde Zeilen (json_viewer)
          deaktiviert: zeile.querySelector(":scope > .img2md-check")?.disabled ?? null,
        }));
        return JSON.stringify(zeilen);
      `);
      const zeilen = JSON.parse(roh) as { name: string; deaktiviert: boolean | null }[];
      const heic = zeilen.find((z) => z.name.includes(".heic"));
      const png = zeilen.find((z) => z.name.includes(".png"));
      return {
        ok: heic?.deaktiviert === true && png?.deaktiviert === false,
        detail: zeilen.map((z) => `${z.name}: ${z.deaktiviert === null ? "keine Checkbox" : z.deaktiviert ? "deaktiviert" : "aktiv"}`).join(" · "),
      };
    },
  },
  {
    key: "C1",
    titel: "Vorhandenes Transkript erkannt (Backlink + Frontmatter)",
    async run(cdp) {
      const roh = await cdp.evaluate<string>(`
        const wurzel = document.querySelector(${JSON.stringify(SIDEBAR)});
        const zeile = [...wurzel.querySelectorAll(".img2md-item")]
          .find((z) => (z.querySelector(".img2md-name")?.textContent ?? "").includes("field-notes.png"));
        if (!zeile) return JSON.stringify({ zeile: false });
        return JSON.stringify({
          zeile: true,
          badge: zeile.querySelector(".img2md-exists")?.textContent.trim() ?? null,
          link: zeile.querySelector(".img2md-exists-open")?.textContent.trim() ?? null,
        });
      `);
      const d = JSON.parse(roh) as { zeile: boolean; badge?: string | null; link?: string | null };
      if (!d.zeile) return { ok: false, detail: "keine Zeile fuer field-notes.png" };
      return {
        ok: Boolean(d.badge) && Boolean(d.link),
        detail: d.badge
          ? `Badge "${d.badge}", Link "${d.link}"`
          : `kein Badge — findExistingTranscript fand die Notiz "${NOTIZ.transkript}" nicht (Frontmatter source_image? kind?)`,
      };
    },
  },
  {
    key: "C2",
    titel: "\"open\" springt zur Transkript-Notiz",
    async run(cdp) {
      const geklickt = await clickReal(cdp, `
        [...document.querySelectorAll(${JSON.stringify(SIDEBAR)} + " .img2md-item")]
          .find((z) => (z.querySelector(".img2md-name")?.textContent ?? "").includes("field-notes.png"))
          ?.querySelector(".img2md-exists-open")
      `);
      if (!geklickt) return { ok: false, detail: "Link .img2md-exists-open nicht klickbar" };
      const aktiv = await pollUntil<string>(cdp, `
        const f = app.workspace.getActiveFile();
        return f && f.path === ${JSON.stringify(NOTIZ.transkript)} ? f.path : null;
      `, 8_000, 200);
      const jetzt = await cdp.evaluate<string>(`return app.workspace.getActiveFile()?.path ?? "(keine)";`);
      return {
        ok: aktiv === NOTIZ.transkript,
        detail: aktiv ? `aktiv: ${aktiv}` : `erwartet "${NOTIZ.transkript}", aktiv ist "${jetzt}"`,
      };
    },
  },
  {
    key: "B3",
    titel: "Empty-State bei einer Notiz ohne Bilder",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.leer);
      // `zeigeNotiz` wartet nur auf `desk.sourcePath() === pfad` (der Marker "ich habe DIESE
      // Datei angenommen"), nicht auf den fertigen Render. Zwischen dem Setzen des Markers
      // und dem tatsaechlichen DOM-Update (Empty-State einblenden, alte Zeilen abraeumen)
      // liegt eine eigene, unbewachte Luecke — ein einzelner `evaluate` direkt danach traf
      // deshalb mal den alten, mal den neuen Zustand (gemessen 2026-09-17, Welle 5: B3
      // wechselte identisch auf zwei Staenden die Farbe, also unabhaengig vom Toggle-Umbau).
      // Mutation (zeigeNotiz) und Wartephase (dieser Poll) sind jetzt getrennt, Muster aus
      // paperless-storage/scripts/gui-smoke.ts:201.
      const auswertung = `
        const wurzel = document.querySelector(${JSON.stringify(SIDEBAR)});
        const leer = wurzel.querySelector(".img2md-empty");
        const info = {
          text: leer?.textContent.trim() ?? null,
          sichtbar: leer ? leer.getClientRects().length > 0 : false,
          zeilen: wurzel.querySelectorAll(".img2md-item").length,
        };
        return info;
      `;
      const roh = await pollUntil<string>(cdp, `
        const info = (() => { ${auswertung} })();
        return info.sichtbar && info.zeilen === 0 && info.text ? JSON.stringify(info) : null;
      `, 8_000, 200);
      if (roh) {
        const d = JSON.parse(roh) as { text: string; sichtbar: boolean; zeilen: number };
        return { ok: true, detail: `"${d.text}" (${d.zeilen} Zeilen)` };
      }
      // Timeout: Endzustand fuer die Meldung holen, unabhaengig davon, ob der Poll ihn als
      // Erfolg gewertet haette — sonst nennt eine rote Meldung nur "null" statt des Befunds.
      const abschluss = await cdp.evaluate<string>(`
        const info = (() => { ${auswertung} })();
        return JSON.stringify(info);
      `);
      const d = JSON.parse(abschluss) as { text: string | null; sichtbar: boolean; zeilen: number };
      return {
        ok: false,
        detail: d.text ? `"${d.text}" (${d.zeilen} Zeilen)` : `kein Empty-State, ${d.zeilen} Zeilen`,
      };
    },
  },
  {
    key: "D1",
    titel: "PDF geladen, Seitenzahl aus pdf.js",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.pdf);
      // Die Seitenzahl kommt aus pdfPageCount — der Punkt prueft damit die
      // Worker-Blob-Strategie mit, an der das ganze Bundling haengt.
      const roh = await pollUntil<string>(cdp, `
        const wurzel = document.querySelector(${JSON.stringify(SIDEBAR)});
        const zeile = wurzel.querySelector(".img2md-item");
        const von = zeile?.querySelector(".img2md-pdf-from");
        const bis = zeile?.querySelector(".img2md-pdf-to");
        if (!von || !bis || !bis.value) return null;
        return JSON.stringify({
          name: zeile.querySelector(".img2md-name")?.textContent.trim() ?? "?",
          von: von.value, bis: bis.value, max: bis.max || null,
        });
      `, 20_000, 400);
      if (!roh) {
        return { ok: false, detail: `kein Seitenbereich erschienen · ${await meldungen(cdp)}` };
      }
      const d = JSON.parse(roh) as { name: string; von: string; bis: string; max: string | null };
      return {
        ok: d.von === "1" && d.bis === "3",
        detail: `${d.name}: Seite ${d.von}–${d.bis} (max ${d.max ?? "—"})`,
      };
    },
  },
  {
    key: "E1",
    titel: "Einstellungen: Kit-Endpunkt-Editor rendert, inkl. seiner CSS-Haelfte",
    async run(cdp) {
      // Bis 2026-08-30 zaehlte dieser Punkt nur `input`-Felder. Das war zu grob, um etwas
      // zu bemerken: die gesamte Endpunkt-UI wurde auf den Kit-Baustein umgestellt, und
      // weder er noch ein Unit-Test schlug an — er haette weitergemessen (Stolperstelle 3
      // des koda-Umzugs). Jetzt misst er die Grammatik des Bausteins UND ob dessen
      // sichtbare Haelfte in styles.css angekommen ist. Letzteres ist der inhaltliche
      // Gegenpart zu `tools/ui_adoption_check.py`, der nur die Regelmenge vergleicht:
      // eine Regel kann in der Datei stehen und trotzdem nicht greifen.
      // ⚠️ Ab Obsidian 1.13 sind die Einstellungen ein EIGENES CDP-Target. Die frühere
      // Fassung dieses Punktes maß deshalb im Workspace-Fenster ins Leere und meldete
      // „von hier nicht messbar" — als GRUENEN Punkt. Ein gruener Punkt, der nichts misst,
      // ist schlimmer als ein roter: er wird beim Zitieren zu behaupteter Abdeckung.
      // Deshalb wird hier ans Einstellungen-Fenster angedockt (`attachTo("settings", …)`
      // aus der zentralen Bruecke) und dort gemessen.
      const tab = await cdp.evaluate<string | null>(`
        app.setting.open();
        app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
        await new Promise((r) => setTimeout(r, 900));
        return app.setting.activeTab?.id ?? null;
      `);

      // `attachTo` liefert null, wenn kein Einstellungen-Fenster am Port haengt — das ist
      // ein MESSERGEBNIS (die Einstellungen gingen nicht auf), kein Infrastrukturfehler.
      const sicht = await attachTo("settings", verbindung.port, verbindung.vault)
        .catch(() => null);
      if (!sicht) {
        await schliesseEinstellungen(cdp);
        return {
          ok: false,
          detail: `Tab "${tab}", aber am Port haengt kein Einstellungen-Fenster — Einstellungen gingen nicht auf`,
        };
      }

      try {
        await oeffneUnterseite(sicht, SEITE_VERBINDUNG);
        const roh = await sicht.evaluate<string>(`
          const wurzel = document.querySelector(".modal.mod-settings") ?? document.body;
          const zeile = wurzel.querySelector(".okit-ep-row");
          const info = zeile ? zeile.querySelector(".setting-item-info") : null;
          return JSON.stringify({
            zeilen: wurzel.querySelectorAll(".okit-ep-row").length,
            status: wurzel.querySelectorAll(".okit-ep-status").length,
            felder: wurzel.querySelectorAll("input[type=text], input[type=password]").length,
            // Wirkt die uebernommene CSS-Haelfte? Der Baustein blendet den Info-Block der
            // Zeile aus, damit die drei Felder die volle Breite bekommen. Fehlt die Regel
            // in styles.css, steht hier "block" — sichtbar als gequetschte Felder. Genau
            // diese Datei war im Staging-Vault nie deployt, ohne dass es auffiel.
            infoDisplay: info ? getComputedStyle(info).display : null,
          });
        `);
        const d = JSON.parse(roh) as {
          zeilen: number; status: number; felder: number; infoDisplay: string | null;
        };
        const cssGreift = d.infoDisplay === "none";
        return {
          ok: tab === PLUGIN_ID && d.zeilen > 0 && d.status > 0 && cssGreift,
          detail: `Tab "${tab}", ${d.zeilen} Kit-Zeilen (.okit-ep-row), ${d.status} Status-Icons, `
            + `${d.felder} Eingabefelder, .setting-item-info display=${d.infoDisplay ?? "—"}`
            + `${cssGreift ? "" : " — CSS-Haelfte greift NICHT (styles.css gegen ENDPOINT_LIST_CSS pruefen)"}`,
        };
      } finally {
        sicht.close?.();
        await schliesseEinstellungen(cdp);
      }
    },
  },
  {
    key: "E2",
    titel: "Einstellungen: Hilfe-Zeile steht als erste Zeile des Tabs (UI-STANDARD §8), mit Doku-Knopf und Bug-Icon",
    async run(cdp) {
      await cdp.evaluate(`
        app.setting.open();
        app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
        await new Promise((r) => setTimeout(r, 900));
        return true;
      `);
      const sicht = await attachTo("settings", verbindung.port, verbindung.vault).catch(() => null);
      if (!sicht) {
        await schliesseEinstellungen(cdp);
        throw new Error("kein Einstellungen-Fenster am Port");
      }
      try {
        const roh = await sicht.evaluate<string>(`
          const wurzel = document.querySelector(".modal.mod-settings") ?? document.body;
          const erste = wurzel.querySelector(".vertical-tab-content .setting-item");
          return JSON.stringify({
            name: erste?.querySelector(".setting-item-name")?.textContent?.trim() ?? null,
            knoepfe: erste ? [...erste.querySelectorAll("button")].map((b) => b.textContent.trim()) : [],
            bug: erste ? erste.querySelectorAll(".clickable-icon svg.lucide-bug, .clickable-icon svg.bug").length : 0,
          });
        `);
        const d = JSON.parse(roh) as { name: string | null; knoepfe: string[]; bug: number };
        const ok = (d.name === "Help" || d.name === "Hilfe") && d.knoepfe.length === 1 && d.bug === 1;
        return { ok, detail: `erste Zeile "${d.name ?? "—"}", Knoepfe ${JSON.stringify(d.knoepfe)}, Bug-Icon: ${d.bug}` };
      } finally {
        sicht.close?.();
        await schliesseEinstellungen(cdp);
      }
    },
  },
  {
    key: "E3",
    titel: "Einstellungen: jedes Oeffnen zeichnet die Zusatz-Zeilen neu, auch das zweite und dritte",
    async run(cdp) {
      // Floor 1.15.1, kein `display()`: der Host zeichnet aus den Definitionen und laesst beim erneuten Zeigen die `render`-Hatches neu laufen ("Letzte Anfrage"
      // und Abweichungen sind dann aktuell). Gezaehlt wird ein Hatch (`renderConnection`) ueber einen Zaehler auf der Instanz: drei Mal oeffnen und
      // schliessen, der Zaehler muss bei jedem Oeffnen steigen.
      const zaehler: number[] = [];
      try {
        for (let i = 1; i <= 3; i++) {
          const roh = await cdp.evaluate<string>(`
            app.setting.open();
            app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
            await new Promise((r) => setTimeout(r, 900));
            const tab = app.setting.activeTab;
            if (!tab || tab.id !== ${JSON.stringify(PLUGIN_ID)}) return JSON.stringify({ fehler: "Tab ging nicht auf" });
            if (!tab.__w27Aufbauten) {
              tab.__w27Aufbauten = 0;
              const orig = tab.renderConnection.bind(tab);
              tab.renderConnection = (s) => { tab.__w27Aufbauten++; return orig(s); };
            }
            return JSON.stringify({ n: tab.__w27Aufbauten });
          `);
          // Der Hatch läuft erst, wenn die Unterseite gezeigt wird.
          const sicht = await attachTo("settings", verbindung.port, verbindung.vault);
          if (!sicht) return { ok: false, detail: `Oeffnen ${i}: kein Einstellungen-Fenster am Port` };
          try { await oeffneUnterseite(sicht, SEITE_VERBINDUNG); } finally { sicht.close?.(); }
          const nachSeite = await cdp.evaluate<number>(`return app.setting.activeTab?.__w27Aufbauten ?? 0;`);
          const d = JSON.parse(roh) as { n?: number; fehler?: string };
          if (d.fehler) return { ok: false, detail: `Oeffnen ${i}: ${d.fehler}` };
          zaehler.push(nachSeite);
          await schliesseEinstellungen(cdp);
        }
      } finally {
        await schliesseEinstellungen(cdp).catch(() => undefined);
      }
      // Der Zaehler haengt nach dem ersten Aufbau ein: gezaehlt werden die Aufbauten ab dem zweiten Oeffnen, jedes muss ihn erhoehen.
      const ok = zaehler.length === 3 && zaehler[1]! > zaehler[0]! && zaehler[2]! > zaehler[1]!;
      return { ok, detail: `Aufbauten nach dem 1./2./3. Oeffnen: ${zaehler.join(" / ")} (Hatch-Laeufe, je Oeffnen muss er steigen)` };
    },
  },
  {
    key: "F1",
    titel: "Endpunkt-Quelle: Manager an — Settings zeigen den Baustein statt der lokalen Liste, keine eigene Modell-Zeile",
    async run(cdp) {
      await installiereManager(cdp);
      try {
        const m = await messeEinstellungen(cdp);
        if (!m) throw new Error("kein Einstellungen-Fenster am Port");
        return {
          ok: m.baustein && m.zeilen === 0 && m.modellZeilen === 0,
          detail: `Baustein ${m.baustein ? "da" : "FEHLT"} · ${m.zeilen} lokale Zeile(n) sichtbar · eigene Modell-Zeilen: ${m.modellZeilen} (Modell-Zeilen sichtbar: ${m.modellSichtbar}, davon eine im Baustein)`,
        };
      } finally {
        await entferneManager(cdp);
      }
    },
  },
  {
    key: "F2",
    titel: "Endpunkt-Quelle: Manager an — Aufloesung nimmt Manager-Endpunkt und Default-Modell",
    async run(cdp) {
      const lokal = await aufloesung(cdp);
      await installiereManager(cdp);
      try {
        const r = await aufloesung(cdp);
        return {
          ok: r.url === MGR_URL && r.model === MGR_MODEL && lokal.url !== MGR_URL,
          detail: `${r.url} · Modell ${r.model} (ohne Manager: ${lokal.url} · ${lokal.model || "—"})`,
        };
      } finally {
        await entferneManager(cdp);
        await aufloesung(cdp);
      }
    },
  },
  {
    key: "F3",
    titel: "Endpunkt-Quelle: Manager aus — lokale Liste zurueck, weiterhin keine eigene Modell-Zeile (Gegenprobe zu F1/F2)",
    async run(cdp) {
      const m = await messeEinstellungen(cdp);
      if (!m) throw new Error("kein Einstellungen-Fenster am Port");
      const r = await aufloesung(cdp);
      return {
        ok: !m.baustein && m.zeilen > 0 && m.modellZeilen === 0 && r.url !== MGR_URL,
        detail: `Baustein ${m.baustein ? "DA (ohne Manager!)" : "nicht da"} · ${m.zeilen} lokale Zeile(n) · eigene Modell-Zeilen: ${m.modellZeilen} · Aufloesung ${r.url}`,
      };
    },
  },
  // ── N: Sampling-Profil (Modus transform) — Abschnitt „Anfrage“, Denk-Steuerung, gesendeter Body ──
  // Kein Modell noetig: alles hier ist DOM-Zustand bzw. ein Fake-Server im Node-Prozess. N2 faehrt
  // ZWEI Edits hintereinander (setzen, zuruecksetzen) — der Einklapp-Fehler des Piloten war im
  // gruenen Smoke unsichtbar, weil kein Punkt zwei Edits nacheinander fuhr (Plan-Nachtrag 6).
  // ── CL: Claude (Anthropic-API) über den LLM Endpoint Manager — Opt-in `transports.anthropic: "explicit"` (Welle 29) ──────────────────
  {
    key: "CL1",
    titel: "Claude-Opt-in: „Automatisch“ nimmt Claude nie (auch wenn der Eintrag vorn steht), die ausdrückliche Wahl nimmt ihn (Backend anthropic, Familie claude)",
    async run(cdp) {
      return mitClaudeManager(cdp, async (c) => {
        // Kontrolle am Fake: der Filter existiert (ohne transports kein Claude, mit beiden ja), sonst misst der Punkt den Fake statt das Plugin.
        const r = await cdp.evaluate<string>(`
          const api = app.plugins.plugins[${JSON.stringify(CL_MANAGER_ID)}].api;
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const kontrolle = { ohne: api.list({ capability: "vision" }).length, mit: api.list({ capability: "vision", transports: ["http", "anthropic"] }).length };
          // Gegenprobe zur Aufstellung: fragte das Plugin den Manager nach beiden Transporten (Opt-in true), waere der Claude-Eintrag der Treffer.
          const wuerde = await api.resolve("vision", { transports: ["http", "anthropic"] });
          const orig = api.resolve;
          const gefragt = [];
          api.resolve = async (cap, opts) => { gefragt.push(opts && opts.transports ? [...opts.transports] : null); return orig(cap, opts); };
          p.settings.choice = {};
          p.llm.invalidate();
          const auto = await p.llm.resolve({ force: true });
          const autoQuelle = p.llm.source();
          api.resolve = orig;
          p.settings.choice = { endpointId: "cl-claude", model: ${JSON.stringify(CL_MODELL)} };
          p.llm.invalidate();
          const wahl = await p.llm.resolve({ force: true });
          const wahlQuelle = p.llm.source();
          return JSON.stringify({ kontrolle, wuerde: wuerde.id, gefragt,
            auto: { url: auto.config ? auto.config.url : null, backend: autoQuelle.backend, familie: autoQuelle.family },
            wahl: { url: wahl.config ? wahl.config.url : null, backend: wahlQuelle.backend, familie: wahlQuelle.family, modell: wahlQuelle.model } });
        `);
        const d = JSON.parse(r) as { kontrolle: { ohne: number; mit: number }; wuerde: string; gefragt: Array<string[] | null>; auto: { url: string | null; backend: string; familie: string | null }; wahl: { url: string | null; backend: string; familie: string | null; modell: string } };
        const nurHttp = d.gefragt.length > 0 && d.gefragt.every((g) => g !== null && g.length === 1 && g[0] === "http");
        const ok = d.kontrolle.ohne === 1 && d.kontrolle.mit === 2 && d.wuerde === "cl-claude" && nurHttp
          && d.auto.url === c.lokalUrl && d.auto.backend !== "anthropic"
          && d.wahl.url === c.claudeUrl && d.wahl.backend === "anthropic" && d.wahl.familie === "claude" && d.wahl.modell === CL_MODELL;
        return { ok, detail: `Kontrolle am Fake: list() ohne transports ${d.kontrolle.ohne}, mit beiden ${d.kontrolle.mit}; resolve mit beiden Transporten wuerde "${d.wuerde}" nehmen (Gegenprobe: Claude steht vorn) · Automatisch fragte den Manager mit ${JSON.stringify(d.gefragt)} und nahm: ${d.auto.url} (erwartet lokal ${c.lokalUrl}), Backend ${d.auto.backend} · ausdrückliche Wahl: ${d.wahl.url} (erwartet Claude ${c.claudeUrl}), Backend ${d.wahl.backend}, Familie ${d.wahl.familie}, Modell ${d.wahl.modell}` };
      });
    },
  },
  {
    key: "CL2",
    titel: "Claude-Opt-in: ein Bild geht als Bildblock (base64, image/png) an die Messages-API, mit Schlüssel und ohne temperature; der Text der Antwort kommt zurück",
    async run(cdp) {
      return mitClaudeManager(cdp, async (c) => {
        await cdp.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.choice = { endpointId: "cl-claude", model: ${JSON.stringify(CL_MODELL)} };
          p.llm.invalidate();
          await p.llm.resolve({ force: true });
          return true;
        `);
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const deps = p.makeImgViewDeps();
          const items = await deps.scan(${JSON.stringify(NOTIZ.bilder)});
          const item = items.find((i) => i.supported && i.kind === "image");
          if (!item) return JSON.stringify({ fehler: "kein unterstuetztes Bild in der Fixture-Notiz" });
          try {
            const out = await deps.transcribeStream(${JSON.stringify(NOTIZ.bilder)}, item, () => {}, () => {}, new AbortController().signal);
            return JSON.stringify({ ok: true, text: out.content });
          } catch (e) { return JSON.stringify({ fehler: String(e && e.message || e) }); }
        `);
        const d = JSON.parse(r) as { ok?: boolean; text?: string; fehler?: string };
        const anfrage = c.claude.anfragen().filter((a) => a.route === "messages").at(-1);
        if (!anfrage) return { ok: false, detail: `der Claude-Stub sah keine Messages-Anfrage (${d.fehler ?? "kein Fehler gemeldet"})` };
        const body = anfrage.json as { model?: string; messages?: Array<{ role: string; content: unknown }>; temperature?: unknown } | null;
        const inhalt = body?.messages?.[0]?.content;
        const bloecke = Array.isArray(inhalt) ? (inhalt as Array<{ type?: string; source?: { type?: string; media_type?: string; data?: string } }>) : [];
        const bild = bloecke.find((b) => b.type === "image");
        const schluessel = String(anfrage.header["x-api-key"] ?? "");
        const ok = !!bild && bild.source?.type === "base64" && bild.source.media_type === "image/png" && (bild.source.data ?? "").length > 100
          && schluessel === CL_SCHLUESSEL && body?.model === CL_MODELL && body.temperature === undefined && d.ok === true && (d.text ?? "").includes(CL_ANTWORT);
        return { ok, detail: `Bildblock ${bild ? `${bild.source?.type}/${bild.source?.media_type}, ${(bild.source?.data ?? "").length} Zeichen` : "FEHLT"} · Blöcke ${JSON.stringify(bloecke.map((b) => b.type))} · Schlüssel ${schluessel === CL_SCHLUESSEL ? "ok" : "falsch"} · Modell ${String(body?.model)} · temperature ${String(body?.temperature)} · Antwort "${(d.text ?? d.fehler ?? "").slice(0, 60)}"` };
      });
    },
  },
  {
    key: "CL3",
    titel: "Claude mit Stufe xhigh: die Anfrage OHNE Stream traegt max_tokens 16000, die mit Stream 64000 (Gegenprobe); der Schalter stream steht im Body",
    async run(cdp) {
      return mitClaudeManager(cdp, async (c) => {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.choice = { endpointId: "cl-claude", model: ${JSON.stringify(CL_MODELL)} };
          p.settings.request = { overrides: {}, thinking: { ${JSON.stringify(MODE)}: "xhigh" }, lastOnLevel: {}, levelPickerInChat: false };
          p.llm.invalidate();
          await p.llm.resolve({ force: true });
          const deps = p.makeImgViewDeps();
          const items = await deps.scan(${JSON.stringify(NOTIZ.bilder)});
          const item = items.find((i) => i.supported && i.kind === "image");
          if (!item) return JSON.stringify({ fehler: "kein unterstuetztes Bild in der Fixture-Notiz" });
          const datei = app.metadataCache.getFirstLinkpathDest(item.link, ${JSON.stringify(NOTIZ.bilder)});
          if (!datei) return JSON.stringify({ fehler: "Bild " + item.link + " nicht aufgeloest" });
          const out = {};
          try {
            // Ohne Stream: derselbe Weg wie der Befehl „Transcribe active note“ (io.transcribe → callLlm mit stream false).
            const io = p.makeImgIO();
            await io.transcribe(await io.readImageDataUrl(datei.path, datei.extension));
            out.ohne = true;
          } catch (e) { out.fehlerOhne = String(e && e.message || e); }
          try {
            // Gegenprobe mit Stream: dieselbe Stufe, derselbe Endpunkt, die Karte der Seitenleiste.
            await deps.transcribeStream(${JSON.stringify(NOTIZ.bilder)}, item, () => {}, () => {}, new AbortController().signal);
            out.mit = true;
          } catch (e) { out.fehlerMit = String(e && e.message || e); }
          return JSON.stringify(out);
        `);
        const d = JSON.parse(r) as { fehler?: string; ohne?: boolean; mit?: boolean; fehlerOhne?: string; fehlerMit?: string };
        const alle = c.claude.anfragen().filter((a) => a.route === "messages");
        const ohne = alle.filter((a) => a.stream === false).at(-1);
        const mit = alle.filter((a) => a.stream === true).at(-1);
        const feld = (a: typeof ohne): { max?: unknown; stream?: unknown; effort?: unknown; thinking?: unknown } => {
          const b = (a?.json ?? {}) as { max_tokens?: unknown; stream?: unknown; output_config?: { effort?: unknown }; thinking?: unknown };
          return { max: b.max_tokens, stream: b.stream, effort: b.output_config?.effort, thinking: b.thinking };
        };
        const o = feld(ohne), m = feld(mit);
        const ok = !!ohne && !!mit && d.ohne === true && d.mit === true && o.max === 16000 && m.max === 64000 && o.effort === "xhigh" && m.effort === "xhigh";
        return { ok, detail: `Anfragen am Claude-Stub: ${alle.length} (ohne Stream ${alle.filter((a) => a.stream === false).length}, mit Stream ${alle.filter((a) => a.stream === true).length}) · OHNE Stream: max_tokens ${String(o.max)} (soll 16000), stream ${String(o.stream)}, effort ${String(o.effort)}, thinking ${JSON.stringify(o.thinking)} · MIT Stream (Gegenprobe): max_tokens ${String(m.max)} (soll 64000), effort ${String(m.effort)}${d.fehler ? ` · ${d.fehler}` : ""}${d.fehlerOhne ? ` · Fehler ohne Stream: ${d.fehlerOhne}` : ""}${d.fehlerMit ? ` · Fehler mit Stream: ${d.fehlerMit}` : ""}` };
      });
    },
  },
  {
    key: "N1",
    titel: "Anfrage: Abschnitt „Anfrage“/„Request“ in den Einstellungen klappt auf und wieder zu",
    async run(cdp) {
      const sicht = await oeffneEinstellungen(cdp, SEITE_VERBINDUNG);
      if (!sicht) throw new Error("kein Einstellungen-Fenster am Port");
      try {
        // Der Auf/Zu-Zustand lebt im Prozess (Kit-Fallback ohne `collapsedStorage`) und ueberlebt
        // das Schliessen der Einstellungen — der Ausgangszustand ist also nicht vorhersagbar.
        // Gemessen wird deshalb der WECHSEL in beide Richtungen, nicht ein fester Zielzustand.
        const r = await sicht.evaluate<string>(`
          const warte = (ms) => new Promise((x) => setTimeout(x, ms));
          const wurzel = document.querySelector(".modal.mod-settings") ?? document.body;
          const kopf = [...wurzel.querySelectorAll(".okit-collapsible-header")].find((h) => /Anfrage|Request/.test(h.textContent || ""));
          if (!kopf) return JSON.stringify({ da: false });
          const body = kopf.closest(".okit-collapsible").querySelector(".okit-collapsible-body");
          const offen = () => !body.classList.contains("is-collapsed");
          const s0 = offen(); kopf.click(); await warte(150);
          const s1 = offen(); kopf.click(); await warte(150);
          const s2 = offen();
          return JSON.stringify({ da: true, s0, s1, s2 });
        `);
        const d = JSON.parse(r) as { da: boolean; s0: boolean; s1: boolean; s2: boolean };
        return { ok: d.da && d.s1 === !d.s0 && d.s2 === d.s0, detail: d.da ? `offen: ${d.s0} → ${d.s1} → ${d.s2}` : "kein .okit-collapsible-header mit „Anfrage“/„Request“ gefunden" };
      } finally { await schliesseEinstellungenMitSicht(cdp, sicht); }
    },
  },
  {
    key: "N2",
    titel: "Anfrage: Wert ueberschreiben, dann zuruecksetzen — der Abschnitt bleibt dabei aufgeklappt (zwei Edits hintereinander)",
    async run(cdp) {
      const vorher = await cdp.evaluate<string>(`return JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.request);`);
      const sicht = await oeffneEinstellungen(cdp, SEITE_VERBINDUNG);
      if (!sicht) throw new Error("kein Einstellungen-Fenster am Port");
      try {
        const r = await sicht.evaluate<string>(`
          const warte = (ms) => new Promise((x) => setTimeout(x, ms));
          const wurzel = () => document.querySelector(".modal.mod-settings") ?? document.body;
          const kopf = [...wurzel().querySelectorAll(".okit-collapsible-header")].find((h) => /Anfrage|Request/.test(h.textContent || ""));
          if (!kopf) return JSON.stringify({ da: false });
          if (kopf.closest(".okit-collapsible").querySelector(".okit-collapsible-body").classList.contains("is-collapsed")) kopf.click();
          await warte(200);
          const offen = () => {
            const k = [...wurzel().querySelectorAll(".okit-collapsible-header")].find((h) => /Anfrage|Request/.test(h.textContent || ""));
            return !!k && !k.closest(".okit-collapsible").querySelector(".okit-collapsible-body").classList.contains("is-collapsed");
          };
          const feld = () => wurzel().querySelector('input[data-field="temperature"]');
          const f1 = feld();
          if (!f1) return JSON.stringify({ da: true, feld: false });
          f1.value = "0.9"; f1.dispatchEvent(new Event("blur"));
          await warte(400);
          const nachSetzen = { eigen: !!feld() && feld().classList.contains("okit-request-own"), offen: offen(), wert: feld() ? feld().value : null };
          const reset = feld() ? feld().closest(".setting-item").querySelector(".clickable-icon") : null;
          if (reset) reset.click();
          await warte(400);
          const nachReset = { eigen: !!feld() && feld().classList.contains("okit-request-own"), offen: offen(), wert: feld() ? feld().value : null };
          return JSON.stringify({ da: true, feld: true, nachSetzen, nachReset, reset: !!reset });
        `);
        const d = JSON.parse(r) as { da: boolean; feld?: boolean; reset?: boolean; nachSetzen?: { eigen: boolean; offen: boolean; wert: string | null }; nachReset?: { eigen: boolean; offen: boolean; wert: string | null } };
        if (!d.da || !d.feld || !d.nachSetzen || !d.nachReset) return { ok: false, detail: `Abschnitt/Feld nicht gefunden: ${r}` };
        const ok = d.nachSetzen.eigen && d.nachSetzen.offen && d.nachSetzen.wert === "0.9" && d.reset === true && !d.nachReset.eigen && d.nachReset.offen;
        return { ok, detail: `nach Setzen: eigener Wert=${d.nachSetzen.eigen}, Wert=${d.nachSetzen.wert}, offen=${d.nachSetzen.offen} · nach Zuruecksetzen: eigener Wert=${d.nachReset.eigen}, offen=${d.nachReset.offen}` };
      } finally {
        await schliesseEinstellungenMitSicht(cdp, sicht);
        await cdp.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.request = JSON.parse(${JSON.stringify(vorher)});
          await p.saveSettings();
          return true;
        `).catch(() => undefined);
      }
    },
  },
  {
    key: "N3",
    titel: "Anfrage: die Denkstufe in der Modellzeile ist ein Dropdown mit den Stufen des Modells, die Wahl wird gespeichert und das Dropdown zeigt sie",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.bilder);
      return mitFakeModell(cdp, "google/gemma-4-e4b", { overrides: {}, thinking: {}, lastOnLevel: {} }, async () => {
        const lies = `(() => { const s = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar .okit-thinking-control select:not(.is-measuring)")}); return s ? JSON.stringify({ wert: s.value, optionen: [...s.options].map((o) => o.value), name: s.getAttribute("aria-label"), knopf: !!document.querySelector(${JSON.stringify(SIDEBAR + " .okit-thinking-toggle")}) }) : null; })()`;
        const davor = await cdp.evaluate<string | null>(`return ${lies};`);
        if (!davor) return { ok: false, detail: "kein Denk-Dropdown in der Modellzeile der Sidebar" };
        const a = JSON.parse(davor) as { wert: string; optionen: string[]; name: string; knopf: boolean };
        const ziel = a.optionen.includes("high") && a.wert !== "high" ? "high" : a.optionen.find((o) => o !== a.wert) ?? a.wert;
        await cdp.evaluate(`
          const s = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar .okit-thinking-control select:not(.is-measuring)")});
          s.value = ${JSON.stringify(ziel)}; s.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        `);
        const danach = await pollUntil<string>(cdp, `const r = ${lies}; return r && JSON.parse(r).wert === ${JSON.stringify(ziel)} ? r : null;`, 5000, 200);
        const gespeichert = await cdp.evaluate<string>(`return String(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.request.thinking.transform);`);
        const b = danach ? (JSON.parse(danach) as { wert: string; name: string }) : null;
        return { ok: a.optionen.length >= 3 && !a.knopf && b !== null && gespeichert === ziel,
          detail: `Stufen ${JSON.stringify(a.optionen)}, kein Zwei-Zustands-Knopf: ${!a.knopf}; vorher "${a.wert}" → Wahl "${ziel}" → Dropdown ${b ? `"${b.wert}" (Name "${b.name}")` : "unveraendert"}, gespeichert: ${gespeichert}` };
      });
    },
  },
  {
    key: "N4",
    titel: "Anfrage: die Stufe ist in der Modellzeile IMMER ein Dropdown, auch mit levelPickerInChat aus oder an (Falle 13: die Einstellung ist wirkungslos und wird nicht mehr angeboten)",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.bilder);
      return mitFakeModell(cdp, "google/gemma-4-e4b", { overrides: {}, thinking: {}, lastOnLevel: {}, levelPickerInChat: false }, async () => {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const wurzel = document.querySelector(${JSON.stringify(SIDEBAR)});
          const lies = () => { const s = wurzel.querySelector(".okit-thinking-control select:not(.is-measuring)"); return { dd: !!s, optionen: s ? [...s.options].map((o) => o.value) : [], knopf: !!wurzel.querySelector(".okit-thinking-toggle") }; };
          const aus = lies();
          await p.saveRequestSettings({ ...p.settings.request, levelPickerInChat: true });
          await new Promise((x) => setTimeout(x, 300));
          const an = lies();
          return JSON.stringify({ aus, an });
        `);
        const d = JSON.parse(r) as { aus: { dd: boolean; optionen: string[]; knopf: boolean }; an: { dd: boolean; optionen: string[]; knopf: boolean } };
        return { ok: d.aus.dd && d.an.dd && !d.aus.knopf && !d.an.knopf && JSON.stringify(d.aus.optionen) === JSON.stringify(d.an.optionen),
          detail: `Schalter aus: Dropdown=${d.aus.dd} ${JSON.stringify(d.aus.optionen)}, Knopf=${d.aus.knopf} · Schalter an: Dropdown=${d.an.dd} ${JSON.stringify(d.an.optionen)}, Knopf=${d.an.knopf} (gleich = der Schalter wirkt nicht)` };
      });
    },
  },
  {
    key: "N5",
    titel: "Anfrage: der GESENDETE Body traegt das Profil des Modus transform (Temperatur aus den Kit-Tabellen, kein max_tokens)",
    async run(cdp) {
      const erwartet = MODES.transform.temperature.value;
      const sicht = await startFakeChat();
      const vor = await cdp.evaluate<string>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        return JSON.stringify({ eps: p.settings.visionEndpoints, request: p.settings.request, choice: p.settings.choice });
      `);
      try {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.visionEndpoints = [{ url: ${JSON.stringify(sicht.url)}, model: "google/gemma-4-e4b" }];
          p.settings.request = { overrides: {}, thinking: {}, lastOnLevel: {}, levelPickerInChat: false };
          p.llm.invalidate();
          const deps = p.makeImgViewDeps();
          const items = await deps.scan(${JSON.stringify(NOTIZ.bilder)});
          const item = items.find((i) => i.supported && i.kind === "image");
          if (!item) return JSON.stringify({ fehler: "kein unterstuetztes Bild in der Fixture-Notiz" });
          try { await deps.transcribeStream(${JSON.stringify(NOTIZ.bilder)}, item, () => {}, () => {}, new AbortController().signal); }
          catch (e) { return JSON.stringify({ fehler: String(e && e.message || e) }); }
          return JSON.stringify({ ok: true });
        `);
        const d = JSON.parse(r) as { ok?: boolean; fehler?: string };
        const body = sicht.bodies.at(-1) as Record<string, unknown> | undefined;
        if (!body) return { ok: false, detail: `der Fake-Server sah keinen POST (${d.fehler ?? "kein Fehler gemeldet"})` };
        const ok = body.temperature === erwartet && !("max_tokens" in body) && !("chat_template_kwargs" in body) && !("reasoning_budget" in body);
        return { ok, detail: `Server sah temperature=${String(body.temperature)} (Erwartung aus MODES.transform: ${erwartet}), Schluessel ${JSON.stringify(Object.keys(body).filter((k) => k !== "messages"))}, Modell ${String(body.model)}, Familie aus dem Namen: ${String(familyFromName("google/gemma-4-e4b"))}` };
      } finally {
        await sicht.close();
        await cdp.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const v = JSON.parse(${JSON.stringify(vor)});
          p.settings.visionEndpoints = v.eps; p.settings.request = v.request; p.settings.choice = v.choice;
          await p.saveSettings();
          p.llm.invalidate();
          return true;
        `).catch(() => undefined);
      }
    },
  },
  {
    key: "N6",
    titel: "Anfrage: ein gespeichertes „aus“ bei gpt-oss (kein Aus-Schalter) sendet die niedrigste Stufe minimal (code-kit 0.65.0, vorher low), und das Dropdown zeigt sie",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.bilder);
      return mitFakeModell(cdp, "openai/gpt-oss-20b", { overrides: {}, thinking: { transform: "off" }, lastOnLevel: {}, levelPickerInChat: false }, async (sicht) => {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const s = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar .okit-thinking-control select:not(.is-measuring)")});
          const deps = p.makeImgViewDeps();
          const items = await deps.scan(${JSON.stringify(NOTIZ.bilder)});
          const item = items.find((i) => i.supported && i.kind === "image");
          if (!item) return JSON.stringify({ fehler: "kein unterstuetztes Bild in der Fixture-Notiz" });
          try { await deps.transcribeStream(${JSON.stringify(NOTIZ.bilder)}, item, () => {}, () => {}, new AbortController().signal); }
          catch (e) { return JSON.stringify({ fehler: String(e && e.message || e) }); }
          return JSON.stringify({ ok: true, dd: s ? { wert: s.value, optionen: [...s.options].map((o) => o.value) } : null });
        `);
        const d = JSON.parse(r) as { ok?: boolean; fehler?: string; dd?: { wert: string; optionen: string[] } | null };
        const body = sicht.bodies.at(-1) as Record<string, unknown> | undefined;
        if (!body) return { ok: false, detail: `der Fake-Server sah keinen POST (${d.fehler ?? "kein Fehler gemeldet"})` };
        return { ok: body.reasoning_effort === "minimal" && !!d.dd && d.dd.wert === "minimal" && !d.dd.optionen.includes("off"),
          detail: `Server sah reasoning_effort=${JSON.stringify(body.reasoning_effort)} (erwartet "minimal"), Modell ${String(body.model)} · Dropdown ${d.dd ? `${JSON.stringify(d.dd.optionen)} zeigt "${d.dd.wert}"` : "fehlt"}` };
      });
    },
  },
  // ── ML: Modellzeile (Kit model-bar, Welle 27) — am echten DOM, gegen einen Fake-Endpunkt mit zwei Modellen ──────
  {
    key: "ML1",
    titel: "Modellzeile: eine Zeile in der Sidebar, das Dropdown traegt „Automatisch“ und BEIDE Modelle des Endpunkts, hat einen Namen; Neu laden sagt die Zahl an",
    async run(cdp) {
      const A = "i2m-fake-a", B = "i2m-fake-b";
      const zwei = await startFakeChat({ models: [A, B] });
      const eins = await startFakeChat({ models: [A] });
      const vor = await verbindungVorher(cdp);
      try {
        await zeigeNotiz(cdp, NOTIZ.bilder);
        await setzeFakeEndpunkt(cdp, zwei.url, A);
        const z2 = await ladeModelleNeu(cdp, 2);
        const modelle = (st: ZeilenStand): number => st.optionen.filter((o) => o.includes("i2m-fake-")).length;
        const ok2 = z2.zeilen === 1 && modelle(z2) === 2 && z2.optionen.some((o) => /^(Automatic|Automatisch)/.test(o)) && !!z2.label && /^2 (models? loaded|Modelle? geladen)/.test(z2.ansage.trim());
        // Gegenprobe: derselbe Messweg gegen einen Endpunkt mit EINEM Modell darf die Bedingung „zwei Modelle“ nicht erfuellen.
        await setzeFakeEndpunkt(cdp, eins.url, A);
        const z1 = await ladeModelleNeu(cdp, 1);
        const gegenprobe = modelle(z1) === 1;
        return { ok: ok2 && gegenprobe,
          detail: `zwei Modelle: ${z2.zeilen} Zeile, Eintraege ${JSON.stringify(z2.optionen)}, Name "${z2.label}", Ansage "${z2.ansage.trim()}"; Gegenprobe (ein Modell): ${modelle(z1)} Modell(e) im Dropdown, Ansage "${z1.ansage.trim()}"` };
      } finally {
        await zwei.close(); await eins.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "ML2",
    titel: "Modellzeile: der Wechsel wirkt — modelInUse() meldet das gewaehlte Modell, und die NAECHSTE Anfrage am Endpunkt traegt es",
    async run(cdp) {
      const A = "i2m-fake-a", B = "i2m-fake-b";
      const fake = await startFakeChat({ models: [A, B] });
      const vor = await verbindungVorher(cdp);
      const sende = (): Promise<string> => cdp.evaluate<string>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const deps = p.makeImgViewDeps();
        const items = await deps.scan(${JSON.stringify(NOTIZ.bilder)});
        const item = items.find((i) => i.supported && i.kind === "image");
        if (!item) return JSON.stringify({ fehler: "kein unterstuetztes Bild in der Fixture-Notiz" });
        try { await deps.transcribeStream(${JSON.stringify(NOTIZ.bilder)}, item, () => {}, () => {}, new AbortController().signal); }
        catch (e) { return JSON.stringify({ fehler: String(e && e.message || e) }); }
        return JSON.stringify({ ok: true });
      `);
      try {
        await zeigeNotiz(cdp, NOTIZ.bilder);
        await setzeFakeEndpunkt(cdp, fake.url, A);
        await ladeModelleNeu(cdp, 2);
        await sende();
        const erste = (fake.bodies.at(-1) as { model?: string } | undefined)?.model;
        // Die Wahl im Dropdown: Wert setzen und "change" ausloesen, wie der Browser es bei einer Auswahl tut.
        await cdp.evaluate(`
          const sel = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar select")});
          sel.value = ${JSON.stringify(B)};
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        `);
        const gewaehlt = await pollUntil<string>(cdp, `
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return p.llm.modelInUse() === ${JSON.stringify(B)} ? p.llm.modelInUse() : null;
        `, 5_000, 150);
        await sende();
        const zweite = (fake.bodies.at(-1) as { model?: string } | undefined)?.model;
        const st = await messeModellzeile(cdp);
        return { ok: !!gewaehlt && erste === A && zweite === B && st.wert === B,
          detail: `Anfrage vor dem Wechsel "${erste}" (Gegenprobe: das Modell A), nach dem Wechsel "${zweite}"; modelInUse ${gewaehlt ? `"${gewaehlt}"` : "nicht gewechselt"}, Dropdown zeigt "${st.wert}"` };
      } finally {
        await fake.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "ML3",
    titel: "Modellzeile: die Denk-Steuerung (Dropdown) steht IN der Zeile (kein zweiter Knopf, kein alter Host in der Preset-Zeile)",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.bilder);
      return mitFakeModell(cdp, "google/gemma-4-e4b", { overrides: {}, thinking: {}, lastOnLevel: {} }, async () => {
        const r = await cdp.evaluate<{ inZeile: number; gesamt: number; inPreset: number; alterHost: number; knopf: number; zeilen: number; blaetter: number }>(`
          const w = document.querySelector(${JSON.stringify(SIDEBAR)});
          return {
            inZeile: w.querySelectorAll(".okit-model-bar .okit-thinking-control select:not(.is-measuring)").length,
            gesamt: w.querySelectorAll(".okit-thinking-control select:not(.is-measuring)").length,
            inPreset: w.querySelectorAll(".img2md-preset-row .okit-thinking-control").length,
            alterHost: w.querySelectorAll(".img2md-think").length,
            knopf: w.querySelectorAll(".okit-thinking-toggle").length,
            zeilen: w.querySelectorAll(".okit-model-bar").length,
            blaetter: document.querySelectorAll(${JSON.stringify(SIDEBAR)}).length,
          };
        `);
        // Gegenprobe: derselbe Selektor an einer Stelle, an der die Steuerung frueher stand (Preset-Zeile), findet nichts.
        return { ok: r.inZeile === 1 && r.gesamt === 1 && r.inPreset === 0 && r.alterHost === 0 && r.knopf === 0,
          detail: `Denk-Dropdown in der Zeile: ${r.inZeile} (Modellzeilen ${r.zeilen}, Sidebars ${r.blaetter}), in der Sidebar insgesamt: ${r.gesamt}, in der Preset-Zeile (Gegenprobe, soll 0): ${r.inPreset}, alter Host .img2md-think: ${r.alterHost}, Zwei-Zustands-Knopf: ${r.knopf}` };
      });
    },
  },
  {
    key: "ML4",
    titel: "Modellzeile: waehrend eines Laufs gesperrt (Dropdown und Neu laden), danach wieder frei",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.bilder);
      const roh = await cdp.evaluate<string>(`
        ${DESK}
        const deps = view.deps;
        const orig = deps.transcribeStream;
        const model = deps.getModel();   // das aktive Modell zurueckmelden: sonst gleicht die View die Einstellungen an
        const zeile = () => {
          const w = document.querySelector(${JSON.stringify(SIDEBAR)});
          const sel = w.querySelector(".okit-model-bar select"), btn = w.querySelector(".okit-model-bar-refresh");
          return { dropdown: !!(sel && sel.disabled), neuLaden: !!(btn && btn.disabled) };
        };
        let waehrend = null;
        deps.transcribeStream = async (_pfad, _item, onContent) => {
          await new Promise((r) => setTimeout(r, 400));
          waehrend = zeile();
          onContent("T"); return { content: "T", reasoning: "", model };
        };
        try {
          leeren();
          waehleEins();
          const davor = zeile();
          await lauf();
          return JSON.stringify({ davor, waehrend, danach: zeile() });
        } finally {
          deps.transcribeStream = orig;
        }
      `);
      const d = JSON.parse(roh) as { davor: { dropdown: boolean; neuLaden: boolean }; waehrend: { dropdown: boolean; neuLaden: boolean } | null; danach: { dropdown: boolean; neuLaden: boolean } };
      const ok = !d.davor.dropdown && !d.davor.neuLaden && !!d.waehrend && d.waehrend.dropdown && d.waehrend.neuLaden && !d.danach.dropdown && !d.danach.neuLaden;
      return { ok, detail: `gesperrt (Dropdown/Neu laden) vor dem Lauf ${d.davor.dropdown}/${d.davor.neuLaden} (Gegenprobe: frei), waehrend ${d.waehrend ? `${d.waehrend.dropdown}/${d.waehrend.neuLaden}` : "nicht gemessen"}, danach ${d.danach.dropdown}/${d.danach.neuLaden}` };
    },
  },
  {
    key: "LK1",
    titel: "Link-Waechter: ein gekappter Link im Transkript sieht aus wie Text (Farbe, Unterstrich, Zeiger, Icon), ein Link mit Ziel bleibt ein Link",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.bilder);
      const roh = await cdp.evaluate<string>(`
        ${DESK}
        const deps = view.deps;
        const orig = deps.transcribeStream;
        const model = deps.getModel();
        const text = "Vorher [gekappt](javascript:alert(1)) und [Ziel](https://example.org/x) danach.";
        deps.transcribeStream = async (_pfad, _item, onContent) => { onContent(text); return { content: text, reasoning: "", model }; };
        try {
          leeren();
          waehleEins();
          await lauf();
          await new Promise((r) => setTimeout(r, 1200));
          const w = document.querySelector(${JSON.stringify(SIDEBAR)});
          const zone = w.querySelector(".img2md-text");
          const werte = (a) => { const s = getComputedStyle(a); return { href: a.getAttribute("href"), text: a.textContent, color: s.color, deko: s.textDecorationLine, zeiger: s.cursor, bild: s.backgroundImage, rechts: s.paddingRight }; };
          return JSON.stringify({ eltern: zone ? getComputedStyle(zone).color : null, links: zone ? [...zone.querySelectorAll("a")].map(werte) : [] });
        } finally {
          deps.transcribeStream = orig;
        }
      `);
      const d = JSON.parse(roh) as { eltern: string | null; links: { href: string | null; text: string; color: string; deko: string; zeiger: string; bild: string; rechts: string }[] };
      const gekappt = d.links.find((l) => l.text === "gekappt");
      const ziel = d.links.find((l) => l.text === "Ziel");
      if (!gekappt || !ziel || d.eltern === null) return { ok: false, detail: `NICHT GEMESSEN: Links im Transkript ${JSON.stringify(d.links.map((l) => l.text))}, Textzone ${d.eltern === null ? "fehlt" : "da"}` };
      const wieText = gekappt.href === null && gekappt.color === d.eltern && gekappt.deko === "none" && gekappt.zeiger !== "pointer" && gekappt.bild === "none" && gekappt.rechts === "0px";
      const bleibtLink = ziel.href !== null && (ziel.deko !== "none" || ziel.color !== d.eltern || ziel.zeiger === "pointer");
      return { ok: wieText && bleibtLink, detail: `gekappt (href ${gekappt.href}): Farbe ${gekappt.color} (Text ${d.eltern}), Linie ${gekappt.deko}, Zeiger ${gekappt.zeiger}, Icon ${gekappt.bild === "none" ? "keins" : "DA"}, Abstand ${gekappt.rechts} · mit Ziel (Gegenprobe): Farbe ${ziel.color}, Linie ${ziel.deko}, Zeiger ${ziel.zeiger}` };
    },
  },
  {
    key: "ML5",
    titel: "Modellzeile: der Post-Sync nach dem Lauf (response.model) — eine konkrete Wahl folgt dem Modell, das der Server nennt, „Automatisch“ bleibt Automatisch",
    async run(cdp) {
      const A = "i2m-fake-a", B = "i2m-fake-b";
      const ECHT = "google/gemma-4-e4b";   // so antwortet der Stub immer (`response.model`), egal was die Anfrage verlangt
      const fake = await startFakeChat({ models: [A, B] });
      const vor = await verbindungVorher(cdp);
      const lauf = (wahl: string): Promise<string> => cdp.evaluate<string>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        ${DESK}
        await p.llm.setModel(${JSON.stringify(wahl)});
        view.refreshThinking();
        leeren();
        waehleEins();
        await lauf();
        const sel = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar select")});
        return JSON.stringify({ danach: p.llm.modelInUse(), karte: runden()[0] ? runden()[0].model : null, dropdown: sel ? sel.value : null });
      `);
      try {
        await zeigeNotiz(cdp, NOTIZ.bilder);
        await setzeFakeEndpunkt(cdp, fake.url, A);
        await ladeModelleNeu(cdp, 2);
        const konkret = JSON.parse(await lauf(A)) as { danach?: string; karte?: string | null; dropdown?: string | null; fehler?: string };
        const auto = JSON.parse(await lauf("")) as { danach?: string; karte?: string | null; dropdown?: string | null; fehler?: string };
        const ok = !konkret.fehler && konkret.karte === ECHT && konkret.danach === ECHT && !auto.fehler && auto.karte === ECHT && auto.danach === "";
        return { ok,
          detail: `Wahl "${A}", Server antwortet "${konkret.karte ?? "?"}" → Wahl danach "${konkret.danach ?? "?"}" (folgt dem Server, erwartet "${ECHT}"); Wahl "Automatisch" (""), Server antwortet "${auto.karte ?? "?"}" → Wahl danach "${auto.danach ?? "?"}" (erwartet "" — Automatisch bleibt Automatisch, Dropdown "${auto.dropdown ?? "?"}")` };
      } finally {
        await fake.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  // ── V: Verbindungs-Tausch (Welle 15) — Schluessel, Schluesselbund, Nicht-Stream, Schwaerzung ─────
  // Alle gegen den Fake-Endpunkt im Node-Prozess; kein Modell noetig. Der Schluessel ist ein Fake-Wert.
  {
    key: "ML6",
    titel: "Modellzeile mit Manager: je Endpunkt eine Gruppe, der nicht erreichbare mit gesperrtem Hinweis, und die Wahl unter dem zweiten Endpunkt bindet Endpunkt und Modell",
    async run(cdp) { return (await gruppenSitzung(cdp))[0]!; },
  },
  {
    key: "ML7",
    titel: "Modellzeile: verwaiste Wahl — ist der gewaehlte Endpunkt abgeschaltet, nennt die Zeile ihn mit Grund und Warnzeichen (nicht „Automatisch“, es springt niemand ein) und die gespeicherte Wahl bleibt (Gegenprobe: wieder an, die Wahl zeigt wieder)",
    async run(cdp) { return (await gruppenSitzung(cdp))[1]!; },
  },
  {
    key: "ML8",
    titel: "Modellzeile: eine Wahl von aussen (llm.setChoice an der Verbindung, nicht die Zeile) erscheint ohne Bedienung im Dropdown",
    async run(cdp) { return (await gruppenSitzung(cdp))[2]!; },
  },
  {
    key: "ML9",
    titel: "Modellzeile, Gegenprobe: ohne Manager zeigt dieselbe Zeile keine Gruppen, sondern die Modelle des lokalen Endpunkts als flache Liste",
    async run(cdp) {
      const stub = await startFakeChat({ models: ["i2m-lokal-a", "i2m-lokal-b"] });
      const vor = await verbindungVorher(cdp);
      try {
        await zeigeNotiz(cdp, NOTIZ.bilder);
        await setzeFakeEndpunkt(cdp, stub.url, "i2m-lokal-a");
        // Das Entfernen des Managers meldet das Kit-Abo nicht (offene Kit-Task): die Zeile zeigt sonst noch die Liste des Managers. Der Nutzer-Weg dagegen ist „Neu laden“.
        await ladeModelleNeu(cdp, 2);
        const z = await warteGruppen(cdp, `z.gruppen.length === 0 && [...s.options].some((o) => o.textContent === "i2m-lokal-b")`);
        const st = await messeModellzeile(cdp);
        return { ok: z !== null, detail: `ohne Manager: ${z ? z.gruppen.length : "?"} Gruppen, Optionen ${JSON.stringify(st.optionen)} (soll: keine Gruppe, die lokalen Modelle i2m-lokal-a/b)` };
      } finally {
        await stub.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "ML10",
    titel: "Ausgefallener gewaehlter Endpunkt (abgeschaltet, ohne Schluessel, geloescht): kein Bild geht hinaus, Transkript, Anbieter-API und Statuszeile nennen den Grund; Automatisch bleibt",
    async run(cdp) { return (await gruppenSitzung(cdp))[3]!; },
  },
  {
    key: "V1",
    titel: "Verbindung: der Schluessel geht als Bearer an Ping, Backend-Probe UND Chat — auch der Vision-Test der Einstellungen laeuft mit Schluessel",
    async run(cdp) {
      const fake = await startFakeChat();
      const vor = await verbindungVorher(cdp);
      const KEY = "sk-v1-fake-schluessel-0123456789";
      try {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.visionEndpoints = [{ url: ${JSON.stringify(fake.url)}, apiKey: ${JSON.stringify(KEY)}, model: "google/gemma-4-e4b" }];
          p.settings.choice = {};
          p.llm.invalidate();
          const src = await p.llm.resolve({ force: true });
          let testFehler = null;
          try { await p.testVision("google/gemma-4-e4b", "data:image/png;base64,AAAA"); } catch (e) { testFehler = String(e && e.message || e); }
          return JSON.stringify({ url: src.config ? src.config.url : null, schluesselInConfig: src.config ? src.config.apiKey === ${JSON.stringify(KEY)} : false, testFehler });
        `);
        const d = JSON.parse(r) as { url: string | null; schluesselInConfig: boolean; testFehler: string | null };
        const auth = (rq: FakeRequest): string => String(rq.headers.authorization ?? "");
        // Seit obsidian-kit 0.51.3 traegt auch die Backend-Erkennung (`/api/v1/models`, LM-Studio-Nativ-Probe)
        // den Schluessel; bis 0.51.2 ging sie ohne raus (wie vorher `cachedProbe`). Sie MUSS vorkommen,
        // sonst haette die Bedingung nichts gemessen.
        const ping = fake.requests.filter((q) => q.url.startsWith("/v1/models"));
        const probe = fake.requests.filter((q) => q.url.startsWith("/api/v1/models"));
        const chat = fake.requests.filter((q) => q.method === "POST");
        const ok = d.url === fake.url && d.schluesselInConfig && ping.length > 0 && chat.length > 0 && probe.length > 0
          && [...ping, ...probe, ...chat].every((q) => auth(q) === `Bearer ${KEY}`) && d.testFehler === null;
        return { ok, detail: `Config traegt den Schluessel: ${d.schluesselInConfig} · Ping ${ping.length}x, Chat ${chat.length}x, Bearer ueberall: ${[...ping, ...probe, ...chat].every((q) => auth(q) === `Bearer ${KEY}`)} (${fake.requests.map((q) => `${q.method} ${q.url}: ${auth(q) === `Bearer ${KEY}` ? "Bearer" : auth(q) === "" ? "OHNE" : "anderer"}`).join(", ")}) · Vision-Test ${d.testFehler ?? "ohne Fehler"}` };
      } finally {
        await fake.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "V2",
    titel: "Verbindung: ein Klartext-Schluessel wandert beim ersten Aufloesen in den Schluesselbund — data.json traegt keinen apiKey mehr",
    async run(cdp) {
      const fake = await startFakeChat();
      const vor = await verbindungVorher(cdp);
      const KEY = "sk-v2-fake-schluessel-9876543210";
      try {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.visionEndpoints = [{ url: ${JSON.stringify(fake.url)}, apiKey: ${JSON.stringify(KEY)} }];
          p.settings.choice = {};
          await p.saveSettings();
          p.llm.invalidate();
          await p.llm.resolve({ force: true });
          await new Promise((x) => setTimeout(x, 600));
          const roh = await app.vault.adapter.read(".obsidian/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json");
          const eintrag = p.settings.visionEndpoints[0];
          return JSON.stringify({ imRoh: roh.includes(${JSON.stringify(KEY)}), apiKeyFeld: roh.includes('"apiKey"'), secretId: !!(eintrag && eintrag.secretId), imBund: eintrag && eintrag.secretId ? app.secretStorage.getSecret(eintrag.secretId) === ${JSON.stringify(KEY)} : false });
        `);
        const d = JSON.parse(r) as { imRoh: boolean; apiKeyFeld: boolean; secretId: boolean; imBund: boolean };
        return { ok: !d.imRoh && !d.apiKeyFeld && d.secretId && d.imBund, detail: `Schluessel in data.json: ${d.imRoh} · Feld "apiKey" in data.json: ${d.apiKeyFeld} · secretId gesetzt: ${d.secretId} · Wert im Schluesselbund: ${d.imBund}` };
      } finally {
        await fake.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "V3",
    titel: "Verbindung: der Nicht-Stream-Weg (Befehl, Kontextmenue, Anbieter-API) sendet stream:false und liefert den Text",
    async run(cdp) {
      const fake = await startFakeChat({ content: "Volltext ohne Stream" });
      const vor = await verbindungVorher(cdp);
      try {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.visionEndpoints = [{ url: ${JSON.stringify(fake.url)}, model: "google/gemma-4-e4b" }]; p.settings.choice = {};
          p.llm.invalidate();
          const io = p.makeImgIO();
          const out = await io.transcribe("data:image/png;base64,AAAA");
          return JSON.stringify({ content: out.content, model: out.model });
        `);
        const d = JSON.parse(r) as { content: string; model: string };
        const body = fake.bodies.at(-1) as Record<string, unknown> | undefined;
        return { ok: !!body && body.stream === false && d.content === "Volltext ohne Stream", detail: `Server sah stream=${String(body?.stream)} · Ergebnis "${d.content}" · Modell ${d.model}` };
      } finally {
        await fake.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "V4",
    titel: "Verbindung: ein Token im Prompt geht als Platzhalter an den Server und kommt im Ergebnis im Original zurueck (Schwaerzung, Textpfad)",
    async run(cdp) {
      const fake = await startFakeChat({ echo: true });
      const vor = await verbindungVorher(cdp);
      const TOKEN = "Bearer abcdefghijklmnopqrstuvwx1234";
      try {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.visionEndpoints = [{ url: ${JSON.stringify(fake.url)}, model: "google/gemma-4-e4b" }]; p.settings.choice = {};
          p.llm.invalidate();
          const out = await p.callLlm([{ role: "user", content: "Notiz mit Zugang: ${TOKEN} Ende" }], { stream: false });
          return JSON.stringify({ content: out.content });
        `);
        const d = JSON.parse(r) as { content: string };
        const body = fake.bodies.at(-1) as { messages?: { content: unknown }[] } | undefined;
        const gesendet = JSON.stringify(body?.messages ?? []);
        const ok = !gesendet.includes("abcdefghijklmnopqrstuvwx1234") && /redacted|\[/.test(gesendet) && d.content.includes(TOKEN);
        return { ok, detail: `Server sah: ${gesendet.slice(0, 120)} · Ergebnis im Original: ${d.content.includes(TOKEN)}` };
      } finally {
        await fake.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "V5",
    titel: "Einstellungen: der Anfrage-Abschnitt bietet die „Stufenwahl im Chat“ nicht mehr an (Falle 13) — in einem Host, ohne den Tab zu leeren",
    async run(cdp) {
      const lies = async (seite?: string): Promise<string[]> => {
        const sicht = await oeffneEinstellungen(cdp, seite);
        if (!sicht) throw new Error("kein Einstellungen-Fenster am Port");
        try {
          return JSON.parse(await sicht.evaluate<string>(`
            const wurzel = document.querySelector(".modal.mod-settings") ?? document.body;
            return JSON.stringify([...wurzel.querySelectorAll(".vertical-tab-content .setting-item-name, .setting-page .setting-item-name, .setting-item-name")].filter((n) => n.offsetParent !== null).map((n) => n.textContent.trim()));
          `)) as string[];
        } finally { await schliesseEinstellungenMitSicht(cdp, sicht); }
      };
      const start = await lies();
      const verbindungsSeite = await lies(SEITE_VERBINDUNG);
      const erkennung = await lies(SEITE_ERKENNUNG);
      const stufenwahl = [...verbindungsSeite, ...erkennung].some((n) => /Stufenwahl|Level picker/i.test(n));
      const hilfeErste = start.some((n) => /^(Help|Hilfe)$/.test(n));
      const prompt = erkennung.some((n) => /Prompt/i.test(n));
      return { ok: !stufenwahl && hilfeErste && prompt, detail: `Stufenwahl-Zeile (soll fehlen): ${stufenwahl} · Hilfe-Zeile auf der Übersicht: ${hilfeErste} · Prompt-Zeile auf „Erkennung“: ${prompt} · Zeilen Verbindung ${verbindungsSeite.length}` };
    },
  },
  {
    key: "V6",
    titel: "Welle 17: ein Altwert visionModel in data.json steht nach dem Laden in der Zeile (zweiter Lauf ändert nichts), die Zeile „Vision model“ fehlt",
    async run(cdp) {
      const pfad = `.obsidian/plugins/${PLUGIN_ID}/data.json`;
      const vor = await cdp.evaluate<string | null>(`return (await app.vault.adapter.exists(${JSON.stringify(pfad)})) ? await app.vault.adapter.read(${JSON.stringify(pfad)}) : null;`);
      const ladeNeu = `await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)}); await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)}); await new Promise((r) => setTimeout(r, 800));`;
      try {
        const r = await cdp.evaluate<string>(`
          const roh = ${JSON.stringify(vor)};
          const alt = { ...(roh ? JSON.parse(roh) : {}), visionEndpoints: [{ url: "http://127.0.0.1:1", id: "v6a" }, { url: "http://127.0.0.1:2", id: "v6b", model: "eigenes-modell" }], visionModel: "alt-modell" };
          delete alt.choice;
          await app.vault.adapter.write(${JSON.stringify(pfad)}, JSON.stringify(alt));
          ${ladeNeu}
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const platte = JSON.parse(await app.vault.adapter.read(${JSON.stringify(pfad)}));
          return JSON.stringify({ zeilen: p.settings.visionEndpoints.map((e) => e.model ?? null), speicher: "visionModel" in p.settings, platte: "visionModel" in platte });
        `);
        const d = JSON.parse(r) as { zeilen: Array<string | null>; speicher: boolean; platte: boolean };
        // Zweiter Lauf: ohne den Schluessel aendert das Laden nichts (eine geleerte Zeile bliebe leer).
        const zweiter = await cdp.evaluate<string>(`
          ${ladeNeu}
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return JSON.stringify(p.settings.visionEndpoints.map((e) => e.model ?? null));
        `);
        const z2 = JSON.parse(zweiter) as Array<string | null>;
        const m = await messeEinstellungen(cdp);
        if (m === null) throw new Error("kein Einstellungen-Fenster am Port");
        const zeileOk = d.zeilen[0] === "alt-modell" && d.zeilen[1] === "eigenes-modell" && !d.speicher && !d.platte && JSON.stringify(z2) === JSON.stringify(d.zeilen);
        return {
          ok: zeileOk && m.modellZeilen === 0,
          detail: `Zeilen-Modelle: ${JSON.stringify(d.zeilen)} (erwartet ["alt-modell","eigenes-modell"]) · visionModel im Speicher: ${d.speicher}, auf der Platte: ${d.platte} · zweiter Lauf gleich: ${JSON.stringify(z2) === JSON.stringify(d.zeilen)} · Zeile „Vision model“: ${m.modellZeilen}`,
        };
      } finally {
        await cdp.evaluate(`
          const roh = ${JSON.stringify(vor)};
          if (roh === null) { if (await app.vault.adapter.exists(${JSON.stringify(pfad)})) await app.vault.adapter.remove(${JSON.stringify(pfad)}); }
          else await app.vault.adapter.write(${JSON.stringify(pfad)}, roh);
          ${ladeNeu}
          return true;
        `).catch(() => undefined);
      }
    },
  },
  {
    key: "V7",
    titel: "Anbieter-API: extractText liefert nur den Text, auch wenn gemma-4 „none“ ignoriert und sein Denken mit `<channel|>` in den Inhalt schreibt (Stub)",
    async run(cdp) {
      // Der Stub spielt gemma-4-e4b unter LM Studio nach, wie es am 2026-10-14 gemessen wurde: `reasoning_effort: "none"`
      // wird IGNORIERT, der Denktext steht im Inhalt, ohne oeffnendes Tag und mit `<channel|>` als Ende. Gelesen wird die Antwort
      // erst mit dem Gemma-Kanalformat im think-splitter (code-kit 0.27.2); mit der alten Fassung ist dieser Punkt rot.
      const stub = await startLlmStub({
        models: ["google/gemma-4-e4b"],
        antwort: () => ({
          text: "The user wants me to transcribe the image into Markdown.\nI will proceed with the transcription.<channel|>Sauberer Text",
          model: "google/gemma-4-e4b",
        }),
      });
      const vor = await verbindungVorher(cdp);
      const methode = await cdp.evaluate<string>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.ocrMethod;`);
      try {
        const r = await cdp.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.ocrMethod = "vision";
          p.settings.visionEndpoints = [{ url: ${JSON.stringify(stub.url)}, model: "google/gemma-4-e4b" }]; p.settings.choice = {};
          p.settings.request = { ...p.settings.request, thinking: { ...p.settings.request.thinking, transform: "low" } };
          p.llm.invalidate();
          const out = await p.api.extractText("field-notes.png");
          return JSON.stringify({ out });
        `);
        const d = JSON.parse(r) as { out: unknown };
        const effort = (stub.anfragen().filter((a) => a.route === "chat").at(-1)?.json as { reasoning_effort?: unknown } | null)?.reasoning_effort;
        return { ok: d.out === "Sauberer Text", detail: `Ergebnis ${JSON.stringify(d.out)} · Server sah reasoning_effort=${JSON.stringify(effort)} (Nutzerstufe low)` };
      } finally {
        await stub.stop();
        await cdp.evaluate(`app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.ocrMethod = ${JSON.stringify(methode)}; return true;`).catch(() => undefined);
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "V8",
    titel: "Anzeige: bei gemma-4 steht nach dem Kanal-Ende nur die Antwort auf der Karte, der Denktext im Denkblock (Stub, Strom bleibt offen)",
    async run(cdp) {
      // Wie V7, aber gemessen wird der ANZEIGETEXT der Karte, waehrend der Aufruf noch laeuft: der Stub haelt den Strom nach der Antwort
      // offen (`nachlaufMs`). Am Ende zeichnet die Karte ohnehin das Ergebnis; ohne `onContentReset` stuende der Denktext bis dahin
      // als Antwort auf der Karte. Gegenprobe: das Abklemmen von `resetContent` in der View macht diesen Punkt rot.
      const stub = await startLlmStub({
        models: ["google/gemma-4-e4b"],
        standard: { text: "The user wants me to transcribe the image into Markdown.\nI will proceed.<channel|>Sauberer Text", laenge: 14, takt: 120, nachlaufMs: 6000, model: "google/gemma-4-e4b" },
      });
      const vor = await verbindungVorher(cdp);
      const methode = await cdp.evaluate<string>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.ocrMethod;`);
      try {
        await zeigeNotiz(cdp, NOTIZ.bilder);
        await cdp.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.ocrMethod = "vision";
          p.settings.visionEndpoints = [{ url: ${JSON.stringify(stub.url)}, model: "google/gemma-4-e4b" }]; p.settings.choice = {};
          p.llm.invalidate();
          ${DESK}
          leeren();
          waehleEins();
          window.__i2mLauf = lauf();
          return true;
        `);
        const m = await pollUntil<{ text: string; denk: string }>(cdp, `
          const t = document.querySelector(${JSON.stringify(SIDEBAR + " .img2md-card .img2md-text")});
          const text = t ? (t.textContent || "").trim() : "";
          const d = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-stream-reasoning")});
          return text.includes("Sauber") ? { text, denk: d ? (d.textContent || "") : "" } : null;`, 20_000, 100);
        if (m === null) return { ok: false, detail: "die Antwort nach dem Kanal-Ende erschien nicht auf der Karte (20 s)" };
        await haltePanelBild(cdp, "gemma-denkblock", SIDEBAR + " .img2md-card");
        const sauber = !m.text.includes("The user wants") && !m.text.includes("<channel");
        const imBlock = m.denk.includes("The user wants");
        return { ok: sauber && imBlock, detail: `Karte ${JSON.stringify(m.text.slice(0, 60))} · Denkblock ${imBlock ? "traegt das Denken" : "LEER oder ohne Denken"} (${m.denk.length} Zeichen)` };
      } finally {
        await cdp.evaluate(`
          const view = app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0]?.view;
          if (view?.desk?.panelHost.busy()) view.desk.panelHost.abortAll();
          try { await window.__i2mLauf; } catch { /* abgebrochen */ }
          delete window.__i2mLauf;
          return true;
        `).catch(() => undefined);
        await stub.stop();
        await cdp.evaluate(`app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.ocrMethod = ${JSON.stringify(methode)}; return true;`).catch(() => undefined);
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "V9",
    titel: "Anzeige: nach dem Lauf (Erfolg und Abbruch) heißt der Denkblock „Thoughts“, nicht mehr „Thinking…“ (Stub)",
    async run(cdp) {
      // Kit-Teil 6f3e9aa2/b25a9920 (obsidian-kit prompt-panel `reasoningDone`). Gegenprobe: ohne `setReasoningSummary` im vendorten Panel bleibt die Beschriftung „Thinking…“.
      const arme: string[] = [];
      let ok = true;
      for (const abbruch of [false, true]) {
        const stub = await startLlmStub({
          models: ["google/gemma-4-e4b"],
          // Abbruch-Arm: der Denktext kommt langsam in seinem eigenen Feld, abgebrochen wird MITTEN im Denken (vor dem ersten Antwortzeichen).
          standard: { reasoning: "The user wants me to transcribe the image into Markdown. ".repeat(4), reasoningFeld: "reasoning_content", text: "Sauberer Text", laenge: 8, takt: abbruch ? 300 : 20, model: "google/gemma-4-e4b" },
        });
        const vor = await verbindungVorher(cdp);
        const methode = await cdp.evaluate<string>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.ocrMethod;`);
        try {
          await zeigeNotiz(cdp, NOTIZ.bilder);
          await cdp.evaluate(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            p.settings.ocrMethod = "vision";
            p.settings.visionEndpoints = [{ url: ${JSON.stringify(stub.url)}, model: "google/gemma-4-e4b" }]; p.settings.choice = {};
            p.llm.invalidate();
            ${DESK}
            leeren();
            waehleEins();
            window.__i2mLauf = lauf();
            return true;
          `);
          let davor = "";
          if (abbruch) {
            const da = await pollUntil<{ name: string }>(cdp, `
              const e = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-stream-reasoning-label")});
              return e ? { name: (e.textContent || "").trim() } : null;`, 20_000, 100);
            if (da === null) return { ok: false, detail: "Abbruch-Arm: kein Denkblock (20 s)" };
            davor = da.name;
            await cdp.evaluate(`const view = app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0].view; view.desk.panelHost.abortAll(); return true;`);
          }
          const namen = await cdp.evaluate<string[]>(`
            try { await window.__i2mLauf; } catch { /* abgebrochen */ }
            await new Promise((r) => setTimeout(r, 300));
            return [...document.querySelectorAll(${JSON.stringify(SIDEBAR + " .okit-stream-reasoning-label")})].map((e) => (e.textContent || "").trim());
          `);
          await haltePanelBild(cdp, abbruch ? "denkblock-nach-abbruch" : "denkblock-fertig", SIDEBAR);
          // Im Abbruch-Arm muss vorher „Thinking…“ dagestanden haben, sonst misst er den Wechsel nicht.
          const gut = namen.length > 0 && namen.every((n) => n === "Thoughts") && (!abbruch || davor.startsWith("Thinking"));
          ok &&= gut;
          arme.push(`${abbruch ? `Abbruch (davor ${JSON.stringify(davor)})` : "Erfolg"}: ${JSON.stringify(namen)}`);
        } finally {
          await cdp.evaluate(`delete window.__i2mLauf; return true;`).catch(() => undefined);
          await stub.stop();
          await cdp.evaluate(`app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.ocrMethod = ${JSON.stringify(methode)}; return true;`).catch(() => undefined);
          await stelleVerbindungWieder(cdp, vor);
        }
      }
      return { ok, detail: arme.join(" · ") };
    },
  },
  // ── P: Pflichtpunkte (Welle 26, UI-STANDARD §8 / `tools/obsidian-cdp/pflichtpunkte.ts`) ─────────────────────────────────────
  // Dieses Plugin hat keinen Kit-Strom, aber waechst: Karten in `.img2md-cards` (Flex-Kind ueber dem Fuss) und ein Neuaufbau der Liste
  // (`renderList`, `el.empty()`), der ein Eingabefeld der Liste ersetzt. Die Messungen laufen ueber die Bausteine der Bruecke; die
  // Gegenproben stehen als eigene Punkte (P1b, P2b), damit ein Befund und eine blinde Messung nicht denselben Punkt rot faerben.
  {
    key: "P1",
    titel: "Fokus-Erhalt: das Seitenfeld der PDF-Zeile behaelt den Fokus, wenn die Liste neu aufgebaut wird (rescan -> renderList)",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.pdf);
      const da = await pollUntil<boolean>(cdp, `return !!document.querySelector(${JSON.stringify(PDF_VON)});`, 20_000, 400);
      if (!da) throw new Error(`kein ${PDF_VON} erschienen · ${await meldungen(cdp)}`);
      try {
        // Seitenzahl-Feld ist type=number: getippt wird eine Ziffer, die der Neuaufbau NICHT zuruecksetzt, wenn das Feld bleibt.
        const vorbedingung = await fokusInZahlenfeld(cdp, PDF_VON, "2");
        if (vorbedingung) return ausUrteil(vorbedingung);
        // Die Mutation, die den Defekt ausloest: derselbe Neuaufbau wie nach dem Schreiben oder bei einem Moduswechsel.
        await cdp.evaluate(`
          const view = app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0].view;
          await view.desk.rescan();
          return true;
        `);
        return ausUrteil(await messeFokusFenster(cdp, { selector: PDF_VON, text: "2" }));
      } finally {
        await cdp.evaluate(fokusAufraeumSkript(PDF_VON)).catch(() => undefined);
      }
    },
  },
  {
    key: "P1b",
    titel: "Gegenprobe zu P1: nimmt man dem Feld nach dem Tippen den Fokus, muss die Fokus-Messung rot werden",
    async run(cdp) {
      await zeigeNotiz(cdp, NOTIZ.pdf);
      const da = await pollUntil<boolean>(cdp, `return !!document.querySelector(${JSON.stringify(PDF_VON)});`, 20_000, 400);
      if (!da) throw new Error(`kein ${PDF_VON} erschienen · ${await meldungen(cdp)}`);
      try {
        const vorbedingung = await fokusInZahlenfeld(cdp, PDF_VON, "2");
        if (vorbedingung) return ausUrteil(vorbedingung);
        // Wie ein Neuaufbau, der den Fokus nimmt — ohne dass das Plugin dafuer etwas tut: der Defekt, den P1 sehen muss.
        const geblurrt = await cdp.evaluate<boolean>(`
          const el = document.querySelector(${JSON.stringify(PDF_VON)});
          const vorher = document.activeElement === el;
          el.blur();
          return vorher && document.activeElement !== el;
        `);
        if (!geblurrt) throw new Error("der Fokus lag vor dem blur() nicht im Feld oder blieb danach darin — die Manipulation hat nichts veraendert");
        const u = await messeFokusFenster(cdp, { selector: PDF_VON, text: "2" });
        if (u.urteil === "gruen") return { ok: false, detail: `Fokus genommen, aber die Messung blieb gruen — sie sieht den Fokusverlust nicht (${u.detail})` };
        if (u.urteil === "nichts-gemessen") return ausUrteil(u);
        return { ok: u.detail.startsWith("Fokus fiel"), detail: `Fokus genommen -> Messung rot wie verlangt (${u.detail})` };
      } finally {
        await cdp.evaluate(fokusAufraeumSkript(PDF_VON)).catch(() => undefined);
      }
    },
  },
  {
    key: "P2",
    titel: "Erreichbarkeit: Uebernehmen und Verwerfen bleiben durch Rollen erreichbar, wenn die Runden ueberlaufen",
    async run(cdp) {
      const fertig = await stelleFertigeKartenHer(cdp);
      if (fertig < 1) throw new Error(`keine fertige Karte (${fertig}) — die Fussknoepfe bleiben versteckt (is-hidden), die Messung waere leer`);
      const fenster = await cdp.evaluate<string>(`return [...document.querySelectorAll(".modal-container")].map((m) => m.textContent.trim().slice(0, 160)).join(" | ");`);
      if (fenster) throw new Error(`ein Dialog liegt über der Seitenleiste: ${fenster}`);
      // .img2md-run / -toggle / -mode-btn liegen UEBER den Karten und koennen von ihnen nie verdeckt werden; .img2md-retry-all bleibt ohne
      // fehlgeschlagene Karte versteckt: beide ausgenommen. Verdeckbar sind nur die Fussknoepfe.
      return ausUrteil(await messeErreichbarkeit(cdp, {
        selektoren: FUSS_KNOEPFE,
        fuelle: { in: KARTEN },
        ueberlauf: ROLLBEREICH,
        erforderlich: FUSS_KNOEPFE,
      }));
    },
  },
  {
    key: "P2b",
    titel: "Gegenprobe zu P2: nimmt man der Ansicht den Rollbalken, muss mindestens ein Fussknopf unerreichbar werden",
    async run(cdp) {
      const fertig = await stelleFertigeKartenHer(cdp);
      if (fertig < 1) throw new Error(`keine fertige Karte (${fertig}) — die Fussknoepfe bleiben versteckt (is-hidden)`);
      // Der Fuss des Auftrags-Fensters klebt (sticky) am unteren Rand: erst das Kleben loesen, sonst bleibt er auch ohne Rollbalken erreichbar.
      const ende = JSON.stringify(`${SIDEBAR} .okit-prompt-panel-end`);
      const geloest = await cdp.evaluate<boolean>(`const el = document.querySelector(${ende}); if (!el) return false; el.style.position = "static"; return true;`);
      if (!geloest) throw new Error("kein Fuss .okit-prompt-panel-end im DOM — nichts zu loesen");
      try {
        return ausUrteil(await gegenprobeErreichbarkeit(cdp, {
          selektoren: FUSS_KNOEPFE,
          fuelle: { in: KARTEN },
          ueberlauf: ROLLBEREICH,
          erforderlich: FUSS_KNOEPFE,
          scrollen: false,
        }));
      } finally {
        await cdp.evaluate(`const el = document.querySelector(${ende}); if (el) el.style.position = ""; return true;`).catch(() => undefined);
      }
    },
  },
  // ── G: Streaming gegen einen ECHTEN Endpunkt (Welle 11, Chat-Client-Tausch) ──────────────────
  // Der Kernlauf ist absichtlich modellfrei; diese drei Punkte sind der Beleg, dass der Chat-Weg
  // (Transport, SSE, Abbruch, Fehlerkoerper) gegen einen echten Server traegt. Seit dem
  // Verbindungs-Tausch laufen sie ueber `callLlm` des Plugins (Kit-Verbindung); der Endpunkt wird
  // dafuer VORUEBERGEHEND in die Einstellungen gelegt (`setzeGEndpoint`) und im finally zurueckgestellt.
  // Endpunkt/Modell per Umgebung ueberschreibbar (I2M_SMOKE_ENDPOINT / I2M_SMOKE_MODEL).
  {
    key: "V10",
    titel: "Verbindung: ein gespeicherter Schluessel gehoert zu seinem Server — nach Adresswechsel nennt die Zeile es, die Anfrage traegt ihn nicht, „Use it here too“ gibt ihn frei",
    async run(cdp) {
      await entferneManager(cdp);
      if (await cdp.evaluate<boolean>(`return !!app.plugins.plugins[${JSON.stringify(CL_MANAGER_ID)}];`)) throw new Error("ein LLM Endpoint Manager ist aktiv — gemessen wird die eigene Endpunkt-Liste");
      const alt = await startFakeChat();
      const neu = await startFakeChat();
      const vor = await verbindungVorher(cdp);
      const KEY = "sk-v10-platzhalter-0123456789";
      const mitSchluessel = (rq: FakeRequest): boolean => String(rq.headers.authorization ?? "").includes(KEY);
      const anfrage = (): Promise<string | null> => cdp.evaluate<string | null>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        p.llm.invalidate();
        const src = await p.llm.resolve({ force: true });
        try { await p.testVision("google/gemma-4-e4b", "data:image/png;base64,AAAA"); } catch (e) { return "Vision-Test: " + String(e && e.message || e); }
        return src.config ? src.config.url : null;
      `);
      try {
        const secretId = await cdp.evaluate<string | null>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.visionEndpoints = [{ url: ${JSON.stringify(alt.url)}, apiKey: ${JSON.stringify(KEY)}, model: "google/gemma-4-e4b" }];
          p.settings.choice = {};
          await p.saveSettings();
          p.llm.invalidate();
          await p.llm.resolve({ force: true });
          await new Promise((x) => setTimeout(x, 600));
          return p.settings.visionEndpoints[0].secretId ?? null;
        `);
        if (!secretId) throw new Error("der Platzhalter-Schluessel kam nicht in den Schluesselbund");
        platzhalterIds.add(secretId);
        await anfrage();
        const altMit = alt.requests.filter(mitSchluessel).length;
        // Die Adresse aendert sich wie durch Sync: nur `url`, der Schluesselbund-Eintrag bleibt an der Zeile.
        await cdp.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.visionEndpoints = [{ ...p.settings.visionEndpoints[0], url: ${JSON.stringify(neu.url)} }];
          await p.saveSettings();
          return true;
        `);
        await anfrage();
        const sicht = await oeffneEinstellungen(cdp, SEITE_VERBINDUNG);
        if (!sicht) throw new Error("Einstellungen-Fenster nicht erreichbar");
        let zeile: { hinweis: boolean; knopf: boolean };
        let vorFreigabe: FakeRequest[];
        try {
          const wurzel = `(document.querySelector(".modal.mod-settings") ?? document.body)`;
          const knopf = `[...${wurzel}.querySelectorAll("button")].find((b) => b.textContent === "Use it here too")`;
          zeile = await sicht.evaluate<{ hinweis: boolean; knopf: boolean }>(`
            const hinweis = ${wurzel}.textContent.includes("Key belongs to another server");
            const b = ${knopf};
            const ziel = b ?? ${wurzel}.querySelector(".setting-item");
            if (ziel) ziel.scrollIntoView({ block: "center" });
            await new Promise((r) => setTimeout(r, 400));
            return { hinweis, knopf: !!b };
          `);
          vorFreigabe = neu.requests;
          const dir = process.env.SHOT_DIR;
          if (dir) {
            try {
              mkdirSync(dir, { recursive: true });
              writeFileSync(join(dir, "v10-schluessel.png"), await capture(sicht, undefined, 1, {}));
              console.log(`  · Bild: ${join(dir, "v10-schluessel.png")}`);
            } catch (e) { console.log(`  · Bild v10-schluessel nicht aufgenommen: ${(e as Error).message}`); }
          }
          if (zeile.knopf) await sicht.evaluate(`${knopf}.click(); await new Promise((r) => setTimeout(r, 900)); return true;`);
        } finally {
          await schliesseEinstellungenMitSicht(cdp, sicht);
        }
        await anfrage();
        const danachMit = neu.requests.slice(vorFreigabe.length).filter(mitSchluessel).length;
        const vorMit = vorFreigabe.filter(mitSchluessel).length;
        const ok = altMit > 0 && zeile.hinweis && zeile.knopf && vorFreigabe.length > 0 && vorMit === 0 && danachMit > 0;
        const weg = await loeschePlatzhalter(cdp);
        return { ok: ok && weg, detail: `alter Server: ${altMit} Anfragen mit Schluessel · neuer Server vor der Freigabe: ${vorFreigabe.length} Anfragen, davon ${vorMit} mit Schluessel · Zeile „Key belongs to another server“: ${zeile.hinweis} · Knopf „Use it here too“: ${zeile.knopf} · nach der Freigabe mit Schluessel: ${danachMit} · Platzhalter geloescht: ${weg}` };
      } finally {
        await loeschePlatzhalter(cdp);
        await alt.close();
        await neu.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "R1",
    titel: "Nachbessern mit Verzweigung: nach der Rueckwahl auf Runde 1 geht die zweite Runde nicht mehr an das Modell (0.30.0)",
    async run(cdp) {
      // Gestubbtes `deps.refine`: die View ruft es mit (base, steps, feedback). Aufgezeichnet wird,
      // was GESENDET wird — der Unit-Test sieht die Karte, dieser Punkt sieht die Anfrage an der
      // echten View. Die Rueckwahl laeuft ueber `selectRefineVersion`, nicht ueber „Notiz anlegen":
      // bei vorhandener Transkript-Notiz oeffnet das den Ueberschreiben-Dialog (gewollt) und
      // blockierte den Punkt.
      await zeigeNotiz(cdp, NOTIZ.bilder);
      const roh = await cdp.evaluate<string>(`
        ${DESK}
        const deps = view.deps;
        const orig = { refine: deps.refine, transcribeStream: deps.transcribeStream };
        const gesendet = [];
        const model = deps.getModel();   // das aktive Modell zurueckmelden: sonst gleicht die View die Einstellungen an
        let n = 0;
        deps.transcribeStream = async (_pfad, _item, onContent) => { onContent("T0"); return { content: "T0", reasoning: "", model }; };
        deps.refine = async (base, steps, feedback) => {
          gesendet.push({ base, steps: steps.map((s) => s.feedback + "=" + s.text), feedback });
          n++;
          return { content: "R" + n, reasoning: "", model };
        };
        try {
          // Field notes hat schon ein Transkript: das PNG ist nicht vorgewaehlt, also waehlen.
          leeren();
          waehleEins();
          await lauf();
          if (runden().length !== 1) throw new Error("Lauf ohne Ergebnis: " + runden().length + " Runden");
          const nachbessern = async (wunsch) => { if (!desk.panelHost.start(wunsch)) throw new Error("Nachbessern nicht gestartet: " + wunsch); await ruhe(); };
          await nachbessern("f1");
          await nachbessern("f2");
          desk.panelHost.setSession({ ...desk.session(), rounds: { ...desk.session().rounds, active: 1 } });
          await nachbessern("f3");
          const r = desk.session().rounds;
          return JSON.stringify({ gesendet, runden: r.rounds.length, aktiv: r.active, text: r.rounds[r.active].text, basis: r.rounds.map((x) => x.basedOn) });
        } finally {
          deps.refine = orig.refine;
          deps.transcribeStream = orig.transcribeStream;
        }
      `);
      const d = JSON.parse(roh) as { gesendet: { base: string; steps: string[]; feedback: string }[]; runden: number; aktiv: number; text: string; basis: (number | null)[] };
      const [a, b, c] = d.gesendet;
      const ok = d.gesendet.length === 3
        && a?.base === "T0" && a.steps.length === 0
        && b?.steps.join() === "f1=R1"
        && c?.base === "T0" && c.steps.join() === "f1=R1"
        && d.runden === 4 && d.aktiv === 3 && d.text === "R3";
      return {
        ok,
        detail: `Ketten: ${d.gesendet.map((x) => `[${x.steps.join(", ") || "-"}]+${x.feedback}`).join(" · ")} · `
          + `Runden ${d.runden}, aktiv ${d.aktiv}, basedOn [${d.basis.join(", ")}] (erwartet: dritte Anfrage [f1=R1]+f3, ohne f2)`,
      };
    },
  },
  {
    key: "G1",
    titel: "Streaming: ein Vision-Aufruf gegen den echten Endpunkt liefert Text in mehreren Stuecken",
    modell: true,
    async run(cdp) {
      await setzeGEndpoint(cdp);
      try {
      await cdp.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const cv = document.createElement("canvas"); cv.width = 320; cv.height = 96;
        const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 320, 96);
        g.fillStyle = "#000"; g.font = "bold 48px sans-serif"; g.fillText("HELLO 42", 20, 64);
        const st = { chunks: 0, text: "", fertig: false, fehler: null, model: "", t0: Date.now() };
        globalThis.__i2mG1 = st;
        p.callLlm(p.imageMessages(cv.toDataURL("image/png"), "Transcribe the text in the image. Reply with the text only."),
          { onToken: (t) => { st.chunks++; st.text += t; }, onReasoning: () => {}, signal: new AbortController().signal })
          .then((r) => { st.model = r.model; st.fertig = true; }, (e) => { st.fehler = String(e && e.message || e); st.fertig = true; });
        return true;
      `);
      const r = await pollUntil<string>(cdp, `
        const st = globalThis.__i2mG1;
        return st && st.fertig ? JSON.stringify(st) : null;
      `, 180_000, 2000);
      if (!r) return { ok: false, detail: "Aufruf nach 180 s nicht beendet" };
      const st = JSON.parse(r) as { chunks: number; text: string; fehler: string | null; model: string; t0: number };
      return {
        ok: st.fehler === null && st.chunks > 1 && /42/.test(st.text),
        detail: `${st.chunks} Stueck(e) · Modell "${st.model}" · Text "${st.text.trim().slice(0, 60)}"${st.fehler ? ` · FEHLER ${st.fehler}` : ""}`,
      };
      } finally { await stelleGWieder(cdp); }
    },
  },
  {
    key: "G2",
    titel: "Streaming: Abbruch per Signal beendet den Aufruf zuegig, mit Fehler statt Ergebnis",
    modell: true,
    async run(cdp) {
      await setzeGEndpoint(cdp);
      try {
      await cdp.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const ctrl = new AbortController();
        const st = { fertig: false, fehler: null, ergebnis: false, dauer: 0, abgebrochenNach: 0, t0: Date.now() };
        globalThis.__i2mG2 = st;
        p.callLlm([{ role: "user", content: "Follow the instruction.\\n\\nWrite the numbers from 1 to 400, one per line." }],
          { onToken: () => { if (!st.abgebrochenNach) { st.abgebrochenNach = Date.now() - st.t0; ctrl.abort(); } }, onReasoning: () => {}, signal: ctrl.signal })
          .then(() => { st.ergebnis = true; st.fertig = true; st.dauer = Date.now() - st.t0; },
                (e) => { st.fehler = String(e && (e.name + ": " + e.message) || e); st.fertig = true; st.dauer = Date.now() - st.t0; });
        return true;
      `);
      const r = await pollUntil<string>(cdp, `
        const st = globalThis.__i2mG2;
        return st && st.fertig ? JSON.stringify(st) : null;
      `, 120_000, 1000);
      if (!r) return { ok: false, detail: "Aufruf nach 120 s nicht beendet" };
      const st = JSON.parse(r) as { fehler: string | null; ergebnis: boolean; dauer: number; abgebrochenNach: number };
      return {
        ok: st.fehler !== null && !st.ergebnis && st.abgebrochenNach > 0 && st.dauer - st.abgebrochenNach < 3000,
        detail: `erstes Stueck nach ${st.abgebrochenNach} ms, Abbruch, Ende nach ${st.dauer} ms · ${st.fehler ?? "KEIN Fehler, Ergebnis geliefert"}`,
      };
      } finally { await stelleGWieder(cdp); }
    },
  },
  {
    key: "G3",
    titel: "Streaming: HTTP-Fehler (ungueltige Bild-URL → 400) → Fehler mit nicht leerer Meldung (Text wird nur berichtet)",
    modell: true,
    async run(cdp) {
      await setzeGEndpoint(cdp);
      try {
      await cdp.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const st = { fertig: false, fehler: null, ergebnis: false };
        globalThis.__i2mG3 = st;
        p.callLlm(p.imageMessages("nonsense", "y"), { onToken: () => {}, onReasoning: () => {}, signal: new AbortController().signal })
          .then(() => { st.ergebnis = true; st.fertig = true; }, (e) => { st.fehler = String(e && e.message || e); st.fertig = true; });
        return true;
      `);
      const r = await pollUntil<string>(cdp, `
        const st = globalThis.__i2mG3;
        return st && st.fertig ? JSON.stringify(st) : null;
      `, 60_000, 1000);
      if (!r) return { ok: false, detail: "Aufruf nach 60 s nicht beendet" };
      const st = JSON.parse(r) as { fehler: string | null; ergebnis: boolean };
      return { ok: st.fehler !== null && st.fehler.trim() !== "", detail: st.fehler !== null ? `Meldung: "${st.fehler}"` : "KEIN Fehler" };
      } finally { await stelleGWieder(cdp); }
    },
  },
  // ── Welle 50: Diagramm-Preset, Auftrags-Verlauf, Modellfilter, pdf.js bei Bedarf, Einstellungs-Aufbau ──
  {
    key: "DG1",
    titel: "Preset „Diagramm → Mermaid“: eine gültige Antwort landet als ```mermaid-Block in der Transkript-Notiz (eine Anfrage)",
    run: (cdp) => messeDiagramm(cdp, "```mermaid\nflowchart TD\n  A --> B\n```", true),
  },
  {
    key: "DG2",
    titel: "Preset „Diagramm → Mermaid“: eine ungültige Antwort zeigt die Meldung, transcribe-active-note schreibt nichts (drei Anfragen)",
    run: (cdp) => messeDiagramm(cdp, "```mermaid\nflowchart TD\n  A -->\n```", false),
  },
  {
    key: "HI1",
    titel: "Frühere Aufträge: ohne Aufbewahrung kein Befehl; mit Aufbewahrung 5 zeigt der Dialog nach einem Lauf den Eintrag",
    async run(cdp) {
      const stub = await startFakeChat();
      const vor = await verbindungVorher(cdp);
      const ordner = "Image to Markdown/History";
      try {
        await setzeFakeEndpunkt(cdp, stub.url, "google/gemma-4-e4b");
        // Frische Seitenleiste: ein Punkt davor kann sie auf einer inzwischen gelöschten Notiz festhalten.
        await cdp.evaluate(`app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0]?.view?.desk?.panelHost.discard(); app.workspace.detachLeavesOfType(${JSON.stringify(VIEW_TYPE)}); await new Promise((r) => setTimeout(r, 500)); app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":open-sidebar")}); await new Promise((r) => setTimeout(r, 1000)); return true;`);
        await zeigeNotiz(cdp, NOTIZ.bilder);
        const befehl = `app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":open-request-history")})`;
        const aus = await cdp.evaluate<boolean>(`app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.promptHistoryKeep = 0; return app.commands.commands[${JSON.stringify(PLUGIN_ID + ":open-request-history")}].checkCallback(true) === true;`);
        await cdp.evaluate(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; p.settings.promptHistoryKeep = 5; await p.saveSettings(); return true;`);
        await cdp.evaluate(`${DESK} leeren(); waehleEins(); await lauf(); return true;`);
        await new Promise((r) => setTimeout(r, 1500));
        const r = await cdp.evaluate<{ an: boolean; zeilen: number; text: string; dateien: number }>(`
          const an = !!${befehl};
          await new Promise((x) => setTimeout(x, 1500));
          for (let i = 0; i < 40 && !document.querySelector(".okit-chat-archive-row"); i++) await new Promise((x) => setTimeout(x, 200));
          const modal = document.querySelector(".modal-container > .prompt, .modal-container > .modal");
          const zeilen = modal ? modal.querySelectorAll(".okit-chat-archive-row").length : 0;
          const text = modal ? modal.textContent.slice(0, 200) : "(kein Dialog)";
          const dateien = app.vault.getFiles().filter((f) => f.path.startsWith(${JSON.stringify(ordner + "/")})).length;
          modal?.parentElement?.querySelector(".modal-bg")?.click();
          return { an, zeilen, text, dateien };
        `);
        return { ok: !aus && r.an && r.zeilen >= 1, detail: `ohne Aufbewahrung ausführbar: ${aus} · mit 5: ${r.an} · Zeilen ${r.zeilen} · Dateien im Verlauf ${r.dateien} · Dialog: ${r.text}` };
      } finally {
        await cdp.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.promptHistoryKeep = 0; await p.saveSettings();
          const o = app.vault.getAbstractFileByPath("Image to Markdown");
          if (o) await app.vault.delete(o, true);
          app.workspace.getLeavesOfType(${JSON.stringify(VIEW_TYPE)})[0]?.view?.desk?.panelHost.discard();
          return true;
        `).catch(() => undefined);
        await stub.close();
        await stelleVerbindungWieder(cdp, vor);
      }
    },
  },
  {
    key: "MF1",
    titel: "Einstellungen mit Manager: ein Modell mit vision:no steht nur bei „PDF text model“ zur Wahl, sonst nirgends (Gegenprobe: ohne das Merkmal überall)",
    async run(cdp) {
      /** Je Zeile mit Modellwahl: ihr Name und ob das Modell ohne Bildfähigkeit darin steht. PDF-Text geht ohne Bild hinaus, dort genügt ein Textmodell. */
      const lesen = async (vision: "no" | "yes"): Promise<{ zeile: string; sieht: boolean; blind: boolean }[]> => {
        await installFakeManager(cdp, {
          endpunkte: [{ id: "mf", label: "Fake-MF", url: MGR_URL, models: ["mf-sieht", "mf-blind"], defaultModel: "mf-sieht", capabilities: ["chat", "vision"],
            modellInfo: { "mf-blind": { vision } as never } }],
          invalidiere: [PLUGIN_ID],
        });
        try {
          const e = await oeffnePluginEinstellungen(cdp, PLUGIN_ID);
          try {
            await oeffneUnterseite(e.sicht, SEITE_VERBINDUNG);
            await new Promise((r) => setTimeout(r, 1200));
            return await e.sicht.evaluate<{ zeile: string; sieht: boolean; blind: boolean }[]>(`
              const w = document.querySelector(".modal.mod-settings") ?? document.body;
              return [...w.querySelectorAll("select:not(.is-measuring)")].map((sel) => {
                const t = [...sel.options].map((o) => o.textContent).join("|");
                return { zeile: sel.closest(".setting-item")?.querySelector(".setting-item-name")?.textContent ?? "", sieht: t.includes("mf-sieht"), blind: t.includes("mf-blind") };
              }).filter((z) => z.sieht || z.blind);
            `);
          } finally { await e.schliessen(); }
        } finally { await entferneManager(cdp); }
      };
      const nein = await lesen("no");
      const ja = await lesen("yes");
      const TEXT = "PDF text model";
      const bild = nein.filter((z) => z.zeile !== TEXT), nurText = nein.filter((z) => z.zeile === TEXT);
      return { ok: bild.length > 0 && bild.every((z) => z.sieht && !z.blind) && nurText.length === 1 && nurText[0]!.blind && ja.length === nein.length && ja.every((z) => z.blind), detail: `vision:no → ${JSON.stringify(nein)} · vision:yes → ${JSON.stringify(ja)}` };
    },
  },
  {
    key: "PD1",
    titel: "pdf.js läuft erst beim ersten PDF: nach dem Neuladen kein pdfjsLib, nach dem Öffnen der PDF-Notiz ja",
    async run(cdp) {
      const neu = `await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)}); delete window.pdfjsLib; delete window.pdfjsWorker; await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)}); await new Promise((r) => setTimeout(r, 800));`;
      await closeExtraLeaves(cdp);
      const vorher = await cdp.evaluate<string>(`${neu} return typeof window.pdfjsLib;`);
      await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":open-sidebar")}); await new Promise((r) => setTimeout(r, 800)); return true;`);
      await zeigeNotiz(cdp, NOTIZ.pdf);
      const da = await pollUntil<boolean>(cdp, `return !!document.querySelector(${JSON.stringify(PDF_VON)});`, 20_000, 400);
      const nachher = await cdp.evaluate<string>(`return typeof window.pdfjsLib;`);
      const zeiten = await messeLadezeit(cdp);
      return { ok: vorher === "undefined" && !!da && nachher === "object", detail: `nach Neuladen: ${vorher} · PDF-Seitenfeld: ${!!da} · danach: ${nachher}${zeiten}` };
    },
  },
  {
    key: "NB1",
    titel: "Geschriebene Notiz: Netzbilder aus dem gelesenen Text stehen als Text mit Adresse da und laden beim Öffnen nicht, ein Link bleibt ein Link",
    run: messeNetzbild,
  },
  {
    key: "SM1",
    titel: "Einstellungen (Desktop): Sprungmenü, Zeile „Settings layout“, ein Sprung rollt, kein waagrechter Überlauf",
    async run(cdp) {
      const u = await messeAlleEinstellungsSeiten(cdp, PLUGIN_ID, { lage: "Desktop" });
      const a = await messeAufbau(cdp);
      return { ok: a.ok && u.messung.urteil === "gruen" && u.gegenprobe.urteil === "gruen", detail: `${a.detail} · Überlauf: ${u.messung.detail}` };
    },
  },
];

// --- Endpunkt-Quelle (Welle 8): Fake-Manager im Plugin-Slot ------------------------------------
// Der Manager wird als FAKE-API in den Slot `llm-endpoint-manager` gelegt (Form-Pruefung
// `isLlmEndpointManagerApi`), mit einer URL, die die lokale Liste nicht traegt — zwei verschiedene
// Werte im Protokoll sind der Beleg, dass gemessen wurde. Zurueckgesetzt wird in `finally` UND im
// Abbruch-Schritt (zustandZurueck): ein liegen gebliebener Fake wuerde die echte Registrierung
// eines installierten Managers ueberschreiben.
/** Oeffnet die Einstellungen des Plugins und dockt ans eigene Fenster an (ab Obsidian 1.13 ein
 *  eigenes CDP-Target). `null`, wenn kein Fenster erscheint. */
async function oeffneEinstellungen(cdp: Cdp, seite?: string): Promise<Cdp | null> {
  await cdp.evaluate(`
    app.setting.open();
    app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
    await new Promise((r) => setTimeout(r, 900));
    return true;
  `);
  const sicht = await attachTo("settings", verbindung.port, verbindung.vault).catch(() => null);
  if (!sicht) await schliesseEinstellungen(cdp);
  if (sicht && seite !== undefined) await oeffneUnterseite(sicht, seite);
  return sicht;
}
/** Die Einstellungsseite ist eine Übersicht mit Unterseiten (Kit `settings-overview`): eine Zeile liegt erst im DOM, wenn ihre Unterseite offen ist. Wirft, wenn es die Seite nicht gibt. */
async function oeffneUnterseite(sicht: Cdp, seite: string): Promise<void> {
  const da = await sicht.evaluate<boolean>(`
    const w = document.querySelector(".modal.mod-settings") ?? document.body;
    const re = new RegExp(${JSON.stringify(`^(${seite})$`)});
    const zeile = [...w.querySelectorAll(".setting-item")].find((e) => re.test(e.querySelector(".setting-item-name")?.textContent?.trim() ?? ""));
    if (!zeile) return false;
    zeile.click();
    await new Promise((r) => setTimeout(r, 800));
    return true;
  `);
  if (!da) throw new Error(`Unterseite „${seite}“ steht nicht in der Übersicht der Einstellungen`);
}
const SEITE_VERBINDUNG = "Connection|Verbindung";
const SEITE_ERKENNUNG = "Recognition|Erkennung";
async function schliesseEinstellungenMitSicht(cdp: Cdp, sicht: Cdp): Promise<void> {
  sicht.close?.();
  await schliesseEinstellungen(cdp);
}

/** Ein aufgezeichneter Aufruf des Fake-Endpunkts. */
interface FakeRequest { method: string; url: string; headers: Record<string, string | string[] | undefined>; body: unknown }

/** Fake-Chat-Endpunkt: duenne Huelle ueber den zentralen LLM-Stub (`tools/obsidian-cdp/llm-stub.ts`). Der Stub beantwortet
 *  `GET /v1/models` und `POST /v1/chat/completions` (SSE; `stream: false` als JSON), alles andere mit dem LM-Studio-404,
 *  und schneidet jede Anfrage samt Headern mit (`requests`, auch die 404-Pfade; V1 verlangt nur, dass `/api/v1/models`
 *  ANGEFRAGT wurde) und jeden POST-Body (`bodies`). Mit `echo` spiegelt er den Text der letzten Nutzernachricht in die
 *  Antwort (Beleg der umkehrbaren Schwaerzung). */
async function startFakeChat(opts: { echo?: boolean; content?: string; models?: string[]; antwortModell?: string } = {}): Promise<{ url: string; bodies: unknown[]; requests: FakeRequest[]; close(): Promise<void> }> {
  const stub = await startLlmStub({
    models: opts.models ?? ["google/gemma-4-e4b"],
    antwort: (a) => ({ text: opts.echo ? echoText(a.json) : (opts.content ?? "Fake-Transkript"), model: opts.antwortModell ?? "google/gemma-4-e4b" }),
  });
  return {
    url: stub.url,
    get bodies() { return stub.anfragen().filter((a) => a.route === "chat").map((a) => a.json ?? { kein_json: a.body.slice(0, 80) }); },
    get requests() { return stub.anfragen().map((a): FakeRequest => ({ method: a.methode, url: a.url, headers: a.header, body: a.json })); },
    close: () => stub.stop(),
  };
}

/** Was die Modellzeile (Kit `model-bar`) in der Sidebar zeigt: Zahl der Zeilen, Eintraege des Dropdowns, die Ansage der Zeile (aria-live),
 *  der Name am Dropdown und ob es gesperrt ist. Gelesen am echten DOM, nicht an der View. */
interface ZeilenStand { zeilen: number; optionen: string[]; ansage: string; label: string | null; gesperrt: boolean; wert: string }
const messeModellzeile = (cdp: Cdp): Promise<ZeilenStand> => cdp.evaluate<ZeilenStand>(`
  const wurzel = document.querySelector(${JSON.stringify(SIDEBAR)});
  const zeilen = wurzel ? [...wurzel.querySelectorAll(".okit-model-bar")] : [];
  const sel = zeilen[0] ? zeilen[0].querySelector("select") : null;
  return {
    zeilen: zeilen.length,
    optionen: sel ? [...sel.options].map((o) => o.textContent) : [],
    ansage: zeilen[0] && zeilen[0].querySelector(".okit-model-bar-status") ? zeilen[0].querySelector(".okit-model-bar-status").textContent : "",
    label: sel ? sel.getAttribute("aria-label") : null,
    gesperrt: !!(sel && sel.disabled),
    wert: sel ? sel.value : "",
  };
`);

/** Legt einen Fake-Endpunkt mit den Modellen in die Einstellungen und merkt den Stand fuer `stelleVerbindungWieder`. */
const setzeFakeEndpunkt = (cdp: Cdp, url: string, modell: string): Promise<unknown> => cdp.evaluate(`
  const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
  p.settings.visionEndpoints = [{ url: ${JSON.stringify(url)}, model: ${JSON.stringify(modell)} }];
  p.settings.request = { overrides: {}, thinking: {}, lastOnLevel: {}, levelPickerInChat: false };
  p.settings.choice = {};
  p.llm.invalidate();
  await p.llm.resolve({ force: true });
  return true;
`);

/** Klickt "Neu laden" der Modellzeile (echter Klick) und wartet, bis die Ansage die erwartete Zahl nennt. */
async function ladeModelleNeu(cdp: Cdp, anzahl: number): Promise<ZeilenStand> {
  await clickReal(cdp, `document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar-refresh")})`);
  const re = `new RegExp("^${anzahl} (models? loaded|Modelle? geladen)")`;
  await pollUntil<string>(cdp, `
    const z = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar-status")});
    return z && ${re}.test(z.textContent.trim()) ? z.textContent : null;
  `, 5_000, 150);
  return messeModellzeile(cdp);
}

/** Fake-Manager mit drei Endpunkten (`lm`, `zwei`, `aus` mit unerreichbarer Modellliste) fuer die Gruppen der Modellzeile (obsidian-kit 0.89.0, Vorlage koda-agent 139–141).
 *  Das Abo des Plugins auf den Manager haengt sich erst beim naechsten Layout-Ereignis an, wenn der Manager beim Start fehlte (Kit-Grenze): der Helfer loest es aus und
 *  prueft, dass zwei Hoerer am Fake haengen (Plugin und Zeile), sonst haette eine Aenderungs-Messung nichts zu messen. Ein echter Manager im Vault bricht ab. */
async function mitGruppenManager<T>(cdp: Cdp, fn: (stub: Awaited<ReturnType<typeof startFakeChat>>) => Promise<T>): Promise<T> {
  const echt = await cdp.evaluate<boolean>(`const m = app.plugins.plugins[${JSON.stringify(CL_MANAGER_ID)}]; return !!m && !m.__fakeManager;`);
  if (echt) throw new Error("das echte Plugin llm-endpoint-manager ist im Vault aktiv — der Fake wuerde es ersetzen");
  const stub = await startFakeChat({ models: ["i2m-lokal-a", "i2m-lokal-b"] });
  const vor = await verbindungVorher(cdp);
  try {
    await zeigeNotiz(cdp, NOTIZ.bilder);
    await installFakeManager(cdp, {
      pluginId: CL_MANAGER_ID,
      endpunkte: [
        { id: "lm", label: "Smoke LM", url: stub.url, models: ["nv-eins", "nv-zwei"], capabilities: ["chat", "vision"] },
        { id: "zwei", label: "Smoke Zwei", url: stub.url, models: ["z-eins", "z-zwei"], capabilities: ["chat", "vision"] },
        { id: "aus", label: "Smoke Offline", url: stub.url, models: ["aus-std"], capabilities: ["chat", "vision"], unerreichbar: true },
      ],
      invalidiere: [PLUGIN_ID],
    });
    // Vorbedingung aus der Bruecke (Welle 35): layout-change ausloesen und warten, bis zwei Hoerer am Fake haengen (Plugin und Zeile).
    const hoerer = await warteAufFakeManagerHoerer(cdp);
    if (!hoerer.erreicht) throw new Error(`am Fake-Manager haengen nicht zwei Hoerer (Plugin und Zeile; gezaehlt ${hoerer.hoerer}): die Aenderungs-Punkte haetten nichts zu messen`);
    await cdp.evaluate(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; p.settings.choice = {}; await p.saveSettings(); p.llm.invalidate(); return true;`);
    return await fn(stub);
  } finally {
    await entferneFakeManager(cdp, { pluginId: CL_MANAGER_ID, invalidiere: [PLUGIN_ID] }).catch(() => undefined);
    await stub.close();
    await stelleVerbindungWieder(cdp, vor);
  }
}

interface GruppenStand { gruppen: { label: string; optionen: { text: string; wert: string; gesperrt: boolean }[] }[]; text: string; wert: string; warn: string | null }
const lieseGruppen = (bedingung: string): string => `
  const s = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar-select")});
  if (!s) return null;
  const w = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar-warn")});
  const z = {
    gruppen: [...s.querySelectorAll("optgroup")].map((g) => ({ label: g.label, optionen: [...g.querySelectorAll("option")].map((o) => ({ text: o.textContent ?? "", wert: o.value, gesperrt: o.disabled })) })),
    text: s.selectedOptions[0]?.textContent ?? "", wert: s.value,
    warn: w && !w.classList.contains("is-hidden") ? (w.getAttribute("aria-label") ?? "") : null,
  };
  return (${bedingung}) ? z : null;`;
const warteGruppen = (cdp: Cdp, bedingung: string): Promise<GruppenStand | null> => pollUntil<GruppenStand>(cdp, lieseGruppen(bedingung), 15_000, 250).catch(() => null);
const planWahl = (cdp: Cdp): Promise<unknown> => cdp.evaluate(`return JSON.parse(JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].llm.choice()));`);

/** ML6 bis ML8 teilen EINE Sitzung des Fake-Managers: das Abo des Plugins auf den Manager (`onEndpointManagerChanged`) hängt am Hörer-Verzeichnis des ersten Fakes, und der Abbau löscht es
 *  (`entferneAusdruck`); ein zweiter Einbau im selben Lauf hat nur noch den Hörer der Zeile (gemessen: ML7 und ML8 „nichts gemessen“ bei getrennten Sitzungen). Wer das Plugin-Abo braucht,
 *  baut in EINER Sitzung ein, oder lädt das Plugin vorher neu. */
/** ML10: gezählt werden die Anfragen am Draht (Transkript und beide Wege der Anbieter-API); wer gefragt wurde, sagt das Modell im Body. */
async function messeAusfall(cdp: Cdp, stub: Awaited<ReturnType<typeof startFakeChat>>): Promise<Ergebnis> {
  const wege = async (): Promise<{ modelle: string[]; fehler: string; api: string[]; status: string }> => {
    const ab = stub.bodies.length;
    const r = await cdp.evaluate<{ fehler: string; api: string[] }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      const bild = app.vault.getFiles().find((f) => f.extension === "png").path;
      let fehler = "";
      try { await p.makeImgIO().transcribe("data:image/png;base64,AAAA"); } catch (e) { fehler = e.message; }
      const api = [await p.api.extractText(bild, { method: "vision" }), await p.api.describeImage(bild)].map((x) => (x.error ? x.error + ": " + x.message : "ok"));
      return { fehler, api };
    `);
    await cdp.evaluate(`document.querySelector(${JSON.stringify(SIDEBAR)}).querySelector(".okit-status[role=button], button.okit-status, .okit-status")?.click(); await new Promise((f) => setTimeout(f, 1200)); return true;`);
    const status = await cdp.evaluate<string>(`return [...document.querySelector(${JSON.stringify(SIDEBAR)}).querySelectorAll(".okit-status-label")].map((e) => e.textContent).join(" | ");`);
    return { modelle: stub.bodies.slice(ab).map((b) => String((b as { model?: string }).model)), ...r, status };
  };
  const setze = (wahl: unknown): Promise<unknown> => cdp.evaluate(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; await p.llm.setChoice(${JSON.stringify(wahl)}); p.llm.invalidate(); return true;`);
  const teile: string[] = [];
  const fehler: string[] = [];
  const WAHL = { endpointId: "zwei", model: "z-zwei" };
  const faelle: Array<[string, RegExp, () => Promise<unknown>]> = [
    ["disabled", /is switched off|ist ausgeschaltet|ist abgeschaltet/, () => fakeManagerAendereMit(cdp, { enabled: { zwei: false } })],
    ["secret-missing", /needs an API key|Schlüssel/, async () => {
      await fakeManagerAendereMit(cdp, { enabled: { zwei: true } });
      await cdp.evaluate(`const api = app.plugins.plugins[${JSON.stringify(CL_MANAGER_ID)}].api; api.__echt = api.materialize; api.materialize = async () => ({ error: "secret-missing" }); return true;`);
    }],
    ["not-found", /no longer exists|gibt es nicht mehr/, async () => {
      await cdp.evaluate(`const api = app.plugins.plugins[${JSON.stringify(CL_MANAGER_ID)}].api; api.materialize = api.__echt; return true;`);
      await fakeManagerAendereMit(cdp, { entferne: ["zwei"] });
    }],
  ];
  await setze(WAHL);
  const vor = await wege();
  if (vor.modelle.length !== 3 || !vor.modelle.every((m) => m === "z-zwei")) fehler.push("Kontrolle");
  teile.push(`Kontrolle: ${vor.modelle.length} Anfragen an ${vor.modelle.join(", ") || "niemanden"}`);
  for (const [fall, satz, herstellen] of faelle) {
    await herstellen();
    await setze(WAHL);
    const d = await wege();
    if (d.modelle.length !== 0 || !satz.test(d.fehler) || !d.api.every((x) => satz.test(x)) || !satz.test(d.status)) fehler.push(fall);
    teile.push(`${fall}: ${d.modelle.length} Anfragen${d.modelle.length ? ` an ${d.modelle.join(", ")}` : ""}, Transkript "${d.fehler}", API ${JSON.stringify(d.api)}, Status "${d.status}"`);
  }
  await setze({});
  const auto = await wege();
  if (auto.modelle.length !== 3 || !auto.modelle.every((m) => m === "nv-eins")) fehler.push("Automatisch");
  teile.push(`Automatisch: ${auto.modelle.length} Anfragen an ${auto.modelle.join(", ") || "niemanden"}`);
  return { ok: fehler.length === 0, detail: `${teile.join(" · ")}${fehler.length ? ` · FEHLER: ${fehler.join(", ")}` : ""}` };
}

let gruppenSitzungErgebnis: Promise<Ergebnis[]> | null = null;
function gruppenSitzung(cdp: Cdp): Promise<Ergebnis[]> {
  gruppenSitzungErgebnis ??= mitGruppenManager(cdp, async (stub) => {
    // ML6 — Gruppen, gesperrter Hinweis, Wahl unter dem zweiten Endpunkt.
    let r6: Ergebnis;
    const z = await warteGruppen(cdp, `z.gruppen.length === 3 && z.gruppen.every((g) => g.optionen.length > 0)`);
    if (z === null) r6 = { ok: false, detail: `die Zeile zeigte nach 15 s keine drei Gruppen (Stand: ${JSON.stringify((await messeModellzeile(cdp)).optionen)})` };
    else {
      const lm = z.gruppen.find((g) => g.label === "Smoke LM"), zwei = z.gruppen.find((g) => g.label === "Smoke Zwei"), aus = z.gruppen.find((g) => g.label === "Smoke Offline");
      const gruppenOk = !!lm && !!zwei && !!aus && lm.optionen.some((o) => o.text === "nv-zwei") && zwei.optionen.some((o) => o.text === "z-zwei")
        && aus.optionen.some((o) => o.gesperrt && o.wert === "" && /not reachable|nicht erreichbar/i.test(o.text));
      await cdp.evaluate(`
        const s = document.querySelector(${JSON.stringify(SIDEBAR + " .okit-model-bar-select")});
        const o = [...s.querySelectorAll("optgroup[label='Smoke Zwei'] option")].find((x) => x.textContent === "z-zwei");
        s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 1500)); return true;`);
      const nach = await warteGruppen(cdp, `z.text === "z-zwei"`);
      const c = await planWahl(cdp);
      const gebunden = JSON.stringify(c) === JSON.stringify({ endpointId: "zwei", model: "z-zwei" });
      r6 = { ok: gruppenOk && gebunden && nach !== null,
        detail: `Gruppen ${z.gruppen.map((g) => `${g.label}[${g.optionen.map((o) => o.text + (o.gesperrt ? " (gesperrt)" : "")).join(", ")}]`).join(" · ")} · nach der Wahl gezeigt "${nach?.text ?? "?"}", gespeichert ${JSON.stringify(c)} (soll {endpointId:zwei, model:z-zwei})` };
    }
    // ML7 — Endpunkt abschalten → verwaist; wieder an → die Wahl zeigt wieder (die Wahl zwei/z-zwei steht aus ML6).
    const aus = await fakeManagerAendereMit(cdp, { enabled: { zwei: false } });
    const orphan = await warteGruppen(cdp, `z.warn !== null && /switched off|abgeschaltet|ausgeschaltet/i.test(z.text)`);
    const nachAus = await planWahl(cdp);
    const bleibt = JSON.stringify(nachAus) === JSON.stringify({ endpointId: "zwei", model: "z-zwei" });
    const an = await fakeManagerAendereMit(cdp, { enabled: { zwei: true } });
    const zurueck = await warteGruppen(cdp, `z.warn === null && z.text === "z-zwei"`);
    const r7: Ergebnis = { ok: orphan !== null && bleibt && zurueck !== null,
      detail: `abgeschaltet (Hoerer gemeldet: ${"gemeldet" in aus ? aus.gemeldet : "?"}): ${orphan ? `Zeile "${orphan.text}", Warnzeichen "${orphan.warn}"` : "kein Grund mit Warnzeichen"} · Wahl blieb ${bleibt} (${JSON.stringify(nachAus)}) · wieder an (${"gemeldet" in an ? an.gemeldet : "?"}): ${zurueck ? `Zeile "${zurueck.text}", kein Warnzeichen` : "Wahl kam NICHT zurueck"}` };
    // ML8 — Wahl von aussen.
    await cdp.evaluate(`await app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].llm.setChoice({ endpointId: "lm", model: "nv-zwei" }); return true;`);
    const aussen = await warteGruppen(cdp, `z.text === "nv-zwei"`);
    const r8: Ergebnis = { ok: aussen !== null, detail: `setChoice(lm/nv-zwei) an der Verbindung: Zeile zeigt "${aussen?.text ?? (await messeModellzeile(cdp)).optionen.join("|")}" ohne Bedienung (misst, dass die Zeile folgt, nicht ob Abo oder Neuzeichnen der Sidebar es tut)` };
    // ML10 — ausgefallene Wahl: kein Bild geht hinaus, der Grund steht in Statuszeile und Fehler; „Automatisch“ nimmt weiter den ersten passenden.
    return [r6, r7, r8, await messeAusfall(cdp, stub)];
  });
  return gruppenSitzungErgebnis;
}

const MGR_URL = "http://127.0.0.1:9312";
const MGR_MODEL = "i2m-fake-vl";
const G_ENDPOINT = process.env.I2M_SMOKE_ENDPOINT ?? "http://127.0.0.1:1234";
const G_MODEL = process.env.I2M_SMOKE_MODEL ?? "google/gemma-4-e4b";

const installiereManager = (cdp: Cdp): Promise<unknown> => installFakeManager(cdp, {
  endpunkte: [{ id: "fake1", label: "Fake-Endpunkt", url: MGR_URL, models: [MGR_MODEL], capabilities: ["chat", "vision"] }],
  invalidiere: [PLUGIN_ID],
});
const entferneManager = (cdp: Cdp): Promise<unknown> => entferneFakeManager(cdp, { invalidiere: [PLUGIN_ID] });
const aufloesung = (cdp: Cdp): Promise<{ url: string | null; model: string }> => cdp.evaluate(`
  const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
  const src = await p.llm.resolve({ force: true });
  return { url: src.config ? src.config.url : null, model: p.model };
`);

/** G1–G3 laufen gegen einen ECHTEN Endpunkt: er wird voruebergehend in die Einstellungen gelegt (die
 *  Verbindung liest sie bei jedem Aufruf) und im finally zurueckgestellt. */
const setzeGEndpoint = (cdp: Cdp): Promise<unknown> => cdp.evaluate(`
  const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
  globalThis.__i2mGVor = JSON.stringify({ eps: p.settings.visionEndpoints, choice: p.settings.choice });
  p.settings.visionEndpoints = [{ url: ${JSON.stringify(G_ENDPOINT)}, model: ${JSON.stringify(G_MODEL)} }];
  p.settings.choice = {};
  p.llm.invalidate();
  return true;
`);
const stelleGWieder = (cdp: Cdp): Promise<unknown> => cdp.evaluate(`
  const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
  if (globalThis.__i2mGVor) {
    const v = JSON.parse(globalThis.__i2mGVor);
    p.settings.visionEndpoints = v.eps; p.settings.choice = v.choice;
    delete globalThis.__i2mGVor;
    await p.saveSettings();
    p.llm.invalidate();
  }
  return true;
`).catch(() => undefined);

/** Stellt die Verbindungs-Einstellungen nach einem V-Punkt zurueck und raeumt den Schluesselbund-Eintrag auf,
 *  den der Punkt angelegt hat (ein liegen gebliebener Eintrag wuerde den naechsten Lauf verfaelschen). */
const stelleVerbindungWieder = (cdp: Cdp, vor: string): Promise<unknown> => cdp.evaluate(`
  const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
  for (const e of p.settings.visionEndpoints) if (e.secretId) { try { app.secretStorage.setSecret(e.secretId, ""); } catch { /* nichts gesetzt */ } }
  const v = JSON.parse(${JSON.stringify(vor)});
  p.settings.visionEndpoints = v.eps; p.settings.request = v.request; p.settings.choice = v.choice;
  await p.saveSettings();
  p.llm.invalidate();
  return true;
`).catch(() => undefined);
const verbindungVorher = (cdp: Cdp): Promise<string> => cdp.evaluate<string>(`
  const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
  return JSON.stringify({ eps: p.settings.visionEndpoints, request: p.settings.request, choice: p.settings.choice });
`);

/** Misst den Endpunkt-Abschnitt im Einstellungen-Fenster (eigenes CDP-Target ab 1.13). */
async function messeEinstellungen(cdp: Cdp): Promise<{ baustein: boolean; zeilen: number; modellZeilen: number; modellSichtbar: number; ausgeblendet: number; ausgeblendetSichtbar: number } | null> {
  await cdp.evaluate(`
    app.setting.open();
    app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
    await new Promise((r) => setTimeout(r, 1200));
    return true;
  `);
  const sicht = await attachTo("settings", verbindung.port, verbindung.vault).catch(() => null);
  if (!sicht) { await schliesseEinstellungen(cdp); return null; }
  try {
    await oeffneUnterseite(sicht, SEITE_VERBINDUNG);
    return await sicht.evaluate(`
      const wurzel = document.querySelector(".modal.mod-settings") ?? document.body;
      const modell = [...wurzel.querySelectorAll(".setting-item, .img2md-setting-managed")]
        .filter((z) => /^(Vision model|Vision-Modell)/.test(z.querySelector(".setting-item-name")?.textContent?.trim() ?? ""));
      return {
        // Die Zeile des Bausteins (Name „Endpoints come from the LLM Endpoint Manager“), nicht irgendein Text mit dem
        // Produktnamen: der Request-Abschnitt nennt ihn seit obsidian-kit 0.59.0 im Hinweis, auch ohne Manager.
        baustein: [...wurzel.querySelectorAll(".setting-item-name")].some((e) => /come from the LLM Endpoint Manager|kommen vom LLM Endpoint Manager/.test(e.textContent ?? "")),
        zeilen: wurzel.querySelectorAll(".okit-ep-row").length,
        modellZeilen: modell.length,
        modellSichtbar: modell.filter((z) => z.offsetParent !== null).length,
        // Die Zeile, die der Manager-Modus ausblendet, traegt die Klasse — sonst waere "Vision
        // model" doppeldeutig: mit Manager steht die GLEICHNAMIGE Zeile des Bausteins sichtbar da.
        ausgeblendet: wurzel.querySelectorAll(".img2md-setting-managed").length,
        ausgeblendetSichtbar: [...wurzel.querySelectorAll(".img2md-setting-managed")].filter((z) => z.offsetParent !== null).length,
      };
    `);
  } finally {
    sicht.close?.();
    await schliesseEinstellungen(cdp);
  }
}

/** SM2, als Letztes: die Handy-Emulation lädt Obsidian neu, die bisherige Verbindung ist danach tot. Stellt die Emulation immer zurück (das Profil behält sie). */
async function messeTelefon(alt: Cdp, port: number, vault: string, bilanz: ReturnType<typeof createBilanz>): Promise<void> {
  const titel = "Einstellungen (Handy-Emulation): Sprungmenü, Zeile „Settings layout“, ein Sprung rollt, kein waagrechter Überlauf";
  let cdp = alt;
  const neuAnhaengen = async (mobil: boolean): Promise<void> => {
    await cdp.evaluate(`app.emulateMobile(${mobil}); return true;`).catch(() => undefined);
    try { cdp.close(); } catch { /* Kontext schon weg */ }
    let neu: Cdp | null = null;
    for (let i = 0; i < 20 && !neu; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      neu = await attachTo("workspace", port, vault).catch(() => null);
    }
    if (!neu) throw new Error("nach dem Neuladen kein Fenster");
    cdp = neu;
    await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: vault, sprache: "en" });
  };
  try {
    await neuAnhaengen(true);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await new Promise((r) => setTimeout(r, 1500));
    const u = await messeAlleEinstellungsSeiten(cdp, PLUGIN_ID, { lage: "Handy" });
    const a = await messeAufbau(cdp);
    bilanz.record("SM2", a.ok && u.messung.urteil === "gruen" && u.gegenprobe.urteil === "gruen", `${titel}\n      ${a.detail} · Überlauf: ${u.messung.detail} · Gegenprobe ${u.gegenprobe.urteil}`);
  } catch (e) {
    bilanz.unmeasured("SM2", `${titel}\n      ${(e as Error).message}`);
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
    await neuAnhaengen(false).catch(() => undefined);
    cdp.close();
  }
}

async function main(): Promise<void> {
  const args = parseArgs(argv.slice(2));
  const port = Number(args.value("port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(
      "--port <1024-65535> ist Pflicht (Port deiner Zweitinstanz, vom Lock gehalten) — es gibt "
      + "keinen Standardport, damit der Treiber nie versehentlich die laufende Instanz trifft.",
    );
  }
  const vault = args.value("vault") ?? "image-to-markdown";
  const mitModell = args.has("--with-model");
  const bilanz = createBilanz({ punkte: PUNKTE });

  verbindung = { port, vault };   // E1 dockt damit ans Einstellungen-Fenster an
  console.log(`GUI-Smoke ${PLUGIN_ID} — Port ${port}, Vault "${vault}"`);
  const cdp = await Cdp.attach(port, vault);

  // Ausserhalb des try: das finally muss auch nach einem Abbruch mitten im Lauf
  // zurueckschreiben koennen.
  let vorher: string | null = null;
  /** Der Ausgang `ungeklaert` des Herkunfts-Guards bricht nicht ab, gehoert aber in die
   *  Abschlusszeile: eine Warnung, die nur oben im Protokoll steht, liest niemand mehr,
   *  wenn unten "9/9 gruen" steht. */
  const herkunftWarnungen: string[] = [];

  // EIN Schritt raeumt zurueck, was dieser Lauf am Wirt aendert: der Normalweg im `finally` (`zustand.schliesse()`),
  // Ctrl-C/SIGTERM ueber das Abbruch-Modul der Bruecke (Hauptzweig gesperrt, Schritt darf noch senden, danach Bilanz,
  // Exit 130). Idempotent und ohne Warten. Angelegt wird: Fake-Manager im Plugin-Slot (F), echter Endpunkt in den
  // Einstellungen (G), Verbindungs-Einstellungen samt Schluesselbund-Eintraegen (V), zusaetzliche Leaves. Die
  // Einstellungen kommen aus dem Schnappschuss `vorher` zurueck, wenn sie abweichen (das schliesst G und V ein).
  const zustandZurueck = async (): Promise<void> => {
    await entferneManager(cdp).catch(() => undefined);
    await loeschePlatzhalter(cdp);
    if (vorher && vorher !== "null") {
      const gleich = await cdp.evaluate<boolean | null>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        if (!p) return null;
        const vor = ${JSON.stringify(vorher)};
        if (JSON.stringify(p.settings ?? null) === vor) return true;
        const soll = JSON.parse(vor);
        const sollIds = new Set((soll.visionEndpoints ?? []).map((e) => e.secretId).filter(Boolean));
        for (const e of p.settings.visionEndpoints ?? []) {
          if (e.secretId && !sollIds.has(e.secretId)) { try { app.secretStorage.setSecret(e.secretId, ""); } catch { /* nichts gesetzt */ } }
        }
        for (const k of Object.keys(p.settings)) delete p.settings[k];
        Object.assign(p.settings, soll);
        await p.saveSettings();
        p.llm.invalidate();
        return false;
      `).catch(() => null);
      console.log(`  Einstellungen nach dem Lauf: ${gleich === true ? "byte-gleich" : gleich === false ? "ABWEICHUNG — aus dem Schnappschuss zurueckgesetzt" : "nicht lesbar — von Hand pruefen"}`);
    }
    await closeExtraLeaves(cdp).catch(() => 0);
  };
  // Vor der ersten Mutation anmelden: `bereiteInstanzVor` laedt das Plugin, F/G/V legen danach Zustand an.
  const zustand = beimAbbruch(zustandZurueck, "Wirt-Zustand zuruecksetzen");

  try {
    // Ohne Fokus drosselt Chromium den Renderer, das DOM bleibt leer und JEDER Punkt
    // waere rot — die Suche begaenne dann am Plugin statt am Fenster.
    // Frisches Profil: Vertrauensdialog bestaetigen, Restricted Mode aufheben, Plugin laden.
    // Wirft nicht; der Hinweis steht im Detail von A1.
    const instanz = await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: vault, sprache: "en" });
    instanzHinweis = instanz.hinweis;
    console.log(`  Instanz: ${instanz.hinweis}`);

    // `requireVisible` zielt auf das VERBUNDENE Fenster; `osascript activate` holte die laufende
    // Instanz (9222) nach vorn statt der Zweitinstanz (gemessen von kl-w19, 2026-10-12).
    // Dieser Treiber braucht den Vordergrund (nur unter `--exclusive focus`): ohne ihn zeichnet die Seitenleiste die leere Notiz in B3 nicht um (Dach-Standard
    // `vordergrund: "nie"`). Gemessen 2026-10-26: B3 rot ohne Vordergrund (auch am Stand 4b1624d, vor Welle 28),
    // grün mit `"nehmen"` (38 grün · 0 rot · 3 übersprungen von 41).
    await requireVisible(cdp, { vordergrund: "nehmen" });

    const bereit = await cdp.evaluate<boolean>(
      `return document.hasFocus() && document.visibilityState === "visible";`,
    );
    if (!bereit) {
      throw new Error(
        "Das Obsidian-Fenster hat keinen Fokus — Chromium drosselt dann den Renderer und "
        + "jeder Pruefpunkt waere rot, ohne dass am Plugin etwas fehlt.",
      );
    }

    // Laeuft dieser Lauf gegen den eigenen Stand? Die Frage, gegen die `manifest.version`
    // strukturell blind ist: Store-Build und Repo-Build tragen dieselbe Nummer. Am
    // 2026-08-30 standen dachweit 69 von 150 gruenen Pruefpunkten auf einem Build, der
    // nicht belegt der Repo-Stand war.
    //
    // Der Pfad kommt aus der LAUFENDEN Instanz, nicht aus `stagingVaultDir(PLUGIN_ID)` —
    // dieser Treiber dockt per `--vault` an ein beliebiges Fenster an, und `--vault <Name>`
    // auf den eigenen Arbeits-Vault ist im Kopf dieser Datei ausdruecklich vorgesehen. Ein Check gegen den
    // Staging-Pfad pruefte dann eine Datei, die mit dem Lauf nichts zu tun hat.
    // Geprueft wird, was gemessen wird.
    const vaultInfo = await cdp.evaluate<{ name: string; basePath: string; configDir: string }>(`
      return {
        name: app.vault.getName(),
        basePath: app.vault.adapter.basePath,
        configDir: app.vault.configDir,
      };
    `);
    console.log(`  Vault: ${vaultInfo.name}`);
    requireEigenerBuild(
      join(vaultInfo.basePath, vaultInfo.configDir, "plugins", PLUGIN_ID, "main.js"),
      // Zweites Argument = der sha1-Beweis statt des billigen Nachweises. Es muss ein
      // FRISCHER Build sein; `npm run deploy` baut ihn direkt davor. Fehlt die Datei,
      // faellt der Guard von selbst auf `ungeklaert` zurueck (Warnung, kein Abbruch).
      join(cwd(), "main.js"),
      (meldung) => {
        herkunftWarnungen.push(meldung);
        console.log(`  ! ${meldung}`);
      },
    );

    vorher = await cdp.evaluate<string>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      return p ? JSON.stringify(p.settings ?? null) : "null";
    `);
    await closeExtraLeaves(cdp);

    const doppelt = PRUEFPUNKTE.map((p) => p.key).filter((k, i, alle) => alle.indexOf(k) !== i);
    if (doppelt.length) throw new Error(`Doppelt vergebene Pruefpunkte: ${doppelt.join(", ")}`);
    for (const punkt of PRUEFPUNKTE) {
      if (punkt.modell && !mitModell) {
        bilanz.skipped(punkt.key, `${punkt.titel} (--with-model nicht gesetzt)`);
        continue;
      }
      try {
        const ergebnis = await punkt.run(cdp);
        bilanz.record(punkt.key, ergebnis.ok, `${punkt.titel}\n      ${ergebnis.detail}`);
      } catch (fehler) {
        // Ein Wurf heisst: der Gegenstand wurde nicht erreicht — nichts gemessen, nicht rot.
        const detail = `${(fehler as Error).message} · Pruefling meldet: ${await meldungen(cdp).catch(() => "(nicht lesbar)")}`;
        bilanz.unmeasured(punkt.key, `${punkt.titel}\n      ${detail}`);
      }
    }
  } finally {
    // Der Lauf oeffnet Notizen und die Sidebar, er schreibt keine. Zurueckgesetzt wird
    // trotzdem, was er anfassen KOENNTE — und das Ergebnis kommt ins Protokoll, nicht
    // ins Vertrauen. Derselbe Schritt wie beim Abbruch (`beimAbbruch` oben) — kein Doppelcode.
    //
    // Was NICHT zurueckgesetzt wird: der Zustand des rechten Splits und das Blatt-Layout.
    // Beides liegt in `workspace.json` des Staging-Vaults, und die entfernt `buildVault`
    // bei jedem `--setup` ohnehin — der Vault ist Wegwerfware. Im Produktivvault waere
    // dieselbe Zeile ein Eingriff; deshalb steht sie hier begruendet und nicht beilaeufig.
    await zustand.schliesse();
    if (istAbgebrochen()) return;   // das Modul druckt die Bilanz und beendet den Prozess selbst
    await messeTelefon(cdp, port, vault, bilanz);
  }

  bilanz.abschluss();
  for (const meldung of herkunftWarnungen) console.log(`! ${meldung}`);
}

runDriver(main);
