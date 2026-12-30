// vendored from obsidian-kit@0.172.0, src/obsidian/save-checked.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** `data.json` speichern und wissen, ob es dort steht (Welle 50, SK-05).
 *
 *  `Plugin.saveData` wirft bei einem Schreibfehler nicht: Obsidian fängt ihn in `writeJson`, gibt `false` zurück, und `writePluginData` verwirft den Wert (am Programmtext von 1.16.2 gelesen).
 *  Ein `catch` darum greift nie; bei voller Platte oder gesperrter Datei meldet das Plugin „gespeichert“, und beim nächsten Start ist der Stand weg. Einziger Beleg ist das Zurücklesen.
 *
 *  Herkunft: hackmanite `obsidian/controller.ts` `write()`. Dort hängt das Zusammenführen mit einem fremden Stand daran; das bleibt beim Plugin, hier steht nur das Urteil.
 *
 *  - Verglichen wird der JSON-Text: was `data.json` nicht trägt (`undefined`, Funktionen), zählt nicht als Verlust.
 *  - Vorher wird gelesen, um „nicht geschrieben“ (die Datei ist wie vorher) von „jemand anders hat geschrieben“ (Obsidian Sync zwischen Schreiben und Lesen) zu trennen. Bei dem zweiten ist ein
 *    zweites Speichern ohne Zusammenführen falsch: es nähme dem anderen Gerät seinen Stand.
 *  - Aufrufe für dasselbe Plugin laufen nacheinander, sonst läse einer den Stand des nächsten. Ein `plugin.saveData` daneben umgeht das: dann `data` als Funktion übergeben, und steht danach der jüngere Stand
 *    dort, heißt es `changed-outside`; ob das Wesentliche drinsteht, sagt `found`.
 *  - Grenze: Obsidian schreibt die Datei nicht unteilbar; ein Absturz während des Schreibens hinterlässt sie halb, und das sieht erst der nächste Start.
 *  - Kam gerade eine Fassung vom anderen Gerät an, die Obsidian noch nicht gemeldet hat, wird nicht geschrieben (`changed-outside`), und die App bekommt sie. Das kann nur ein Plugin mit `watchExternalSettings`;
 *    in den wenigen Millisekunden zwischen diesem Lesen und dem Schreiben sieht sie auch dort niemand.
 *  - Lässt sich die Datei direkt nach dem Schreiben nicht lesen (Virenscanner, Cloud-Ordner), wird einige Sekunden lang wieder gelesen, bevor es `failed` heißt. Auch dann heißt `failed` nur „nicht belegt“, nicht „nicht geschrieben“.
 *  - Kosten: zwei Lesevorgänge je Speichern. Bei einem großen `data.json` das Speichern entprellen. */
import type { Plugin } from "obsidian";
import { errorMessage } from "../kit/error-message";
import { settingsGate } from "./external-settings";
import { settingsFileTexts } from "./settings-file-notices";

export type SaveOutcome =
  | { ok: true }
  /** `data.json` ist, wie sie vorher war: nichts ging verloren, aber der neue Stand steht nur im Speicher. */
  | { ok: false; reason: "not-kept" }
  /** Dort steht weder der neue noch der vorige Stand; `found` ist, was dort steht. Lag er schon vor dem Schreiben da, wurde nicht darüber geschrieben. */
  | { ok: false; reason: "changed-outside"; found: unknown }
  /** Lesen oder Schreiben warf. */
  | { ok: false; reason: "failed"; message: string };

const running = new WeakMap<object, Promise<unknown>>();

/** Wartezeiten, in denen eine gesperrte Datei noch einmal gelesen wird. */
const LOCKED_WAITS_MS = [100, 400, 1000, 2000];
const wait = (ms: number): Promise<void> => new Promise((done) => { window.setTimeout(done, ms); });

/** Speichert `data` und liest zurück. Wirft nie; bei `ok: false` sagt das Plugin es dem Nutzer.
 *  Speichert das Plugin daneben auch gewöhnlich (`plugin.saveData`), gehört `data` als Funktion hierher, etwa `() => this.settings`: Vor dem Schreiben wird gelesen, und ein fester Stand vom Aufruf schriebe
 *  eine Änderung aus dieser Zeit wieder zurück. */
export function saveDataChecked(plugin: Pick<Plugin, "loadData" | "saveData">, data: unknown): Promise<SaveOutcome> {
  // Ohne Funktion gilt der Stand zum Zeitpunkt des Aufrufs: ändert sich das Objekt, während ein früheres Speichern läuft, ist das der nächste Aufruf.
  const live = typeof data === "function" ? (data as () => unknown) : undefined;
  const given = live === undefined ? JSON.stringify(data) : "";
  const gate = settingsGate(plugin);
  // Noch vor der ersten Antwort gerufen, stammt der Stand aus Vorgaben. Das Lesen unten wartete, bis die Datei lesbar ist, und schriebe sie dann über das Gelesene.
  if (gate?.answered === false) return Promise.resolve({ ok: false, reason: "failed", message: "the settings are not loaded yet" });
  const read = (): Promise<unknown> => (gate === undefined ? plugin.loadData() : gate.peek());
  const run = async (): Promise<SaveOutcome> => {
    try {
      const { text: before, foreign } = gate === undefined ? { text: JSON.stringify(await read()) as string | undefined, foreign: false } : await gate.look();
      const want = live === undefined ? given : JSON.stringify(live());
      // Ein Stand vom anderen Gerät, den die App noch nicht kennt: nicht darüber schreiben, sie bekommt ihn jetzt.
      if (foreign && before !== undefined && before !== want) return { ok: false, reason: "changed-outside", found: JSON.parse(before) as unknown };
      // Allein: sonst schriebe der Wächter einen Stand später doch noch, der hier als „nicht gespeichert“ zurückkam.
      const save = (): Promise<void> => plugin.saveData(JSON.parse(want));
      await (gate === undefined ? save() : gate.alone(save));
      let found: unknown = await read();
      for (const ms of LOCKED_WAITS_MS) {
        if (found !== undefined) break;
        await wait(ms);
        found = await read();
      }
      const now = JSON.stringify(found);
      if (now === want) return { ok: true };
      // Geschrieben ist vielleicht, belegt nicht; und es gibt nichts, womit der Aufrufer zusammenführen könnte.
      if (found === undefined) return { ok: false, reason: "failed", message: "data.json could not be read back" };
      return now === before ? { ok: false, reason: "not-kept" } : { ok: false, reason: "changed-outside", found };
    } catch (e) {
      return { ok: false, reason: "failed", message: errorMessage(e) };
    }
  };
  const next = (running.get(plugin) ?? Promise.resolve()).then(run);
  running.set(plugin, next);
  return next;
}

export interface CheckedSave {
  /** Trägt `found` trotz `changed-outside` das Wesentliche? Etwa wenn ein gewöhnliches Speichern derselben App dazwischenkam: es schrieb den neuen Wert mit. Dann gilt er als gespeichert. */
  kept?: (found: unknown) => boolean;
  /** Nimmt die eigene Änderung zurück, vor dem Wurf; `data` liefert danach wieder den vorigen Stand. Nur den eigenen Wert: kam ein Stand vom anderen Gerät an, kann der im Speicher schon gelten. */
  undo?: () => void;
}

export class SettingsNotSaved extends Error {
  /** `true`: die Datei trägt den neuen Wert nachweislich nicht. `false`: ob sie den alten oder den neuen trägt, ließ sich nicht klären; dann darf nichts als überflüssig gelten, was einer von beiden braucht. */
  readonly takenBack: boolean;
  constructor(message: string, takenBack: boolean) {
    super(message);
    this.takenBack = takenBack;
  }
}

/** Wie {@link saveDataChecked}, wirft aber {@link SettingsNotSaved}, wenn der Stand nicht nachweislich in `data.json` steht. Für einen Ablauf, der danach etwas löscht, Notizen umschreibt oder „fertig“ meldet und bei einem Fehler zurücknimmt.
 *  Der Fehler trägt einen Satz in der Sprache von Obsidian. War nicht zu belegen, was in der Datei steht, wird nach `undo` der vorige Stand noch einmal gespeichert (nur mit `data` als Funktion). */
export async function saveDataOrThrow(plugin: Pick<Plugin, "loadData" | "saveData">, data: unknown, options: CheckedSave = {}): Promise<void> {
  const saved = await saveDataChecked(plugin, data);
  if (saved.ok || (saved.reason === "changed-outside" && options.kept?.(saved.found) === true)) return;
  options.undo?.();
  let takenBack = saved.reason !== "failed";
  if (!takenBack && options.undo !== undefined && typeof data === "function") {
    const again = await saveDataChecked(plugin, data);
    takenBack = again.ok;
    // Ein gewöhnliches Speichern hinterher: der Startschutz prüft und wiederholt es. Nicht über einen Stand vom anderen Gerät.
    if (!again.ok && again.reason !== "changed-outside") await plugin.saveData((data as () => unknown)()).catch(() => undefined);
  }
  const texts = settingsFileTexts();
  throw new SettingsNotSaved(saved.reason === "failed" ? saved.message : saved.reason === "not-kept" ? texts.notWritten : texts.otherDevice, takenBack);
}
