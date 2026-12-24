// vendored from obsidian-kit@0.167.0, src/obsidian/external-settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Neu einlesen, wenn `data.json` von außen geschrieben wurde (Obsidian Sync vom anderen Gerät). Ohne das schreibt der nächste `saveData`
 * den alten Stand aus dem Speicher darüber.
 *
 * Aufruf in `onload`, **vor** dem ersten `loadData`: Obsidian merkt sich die Änderungszeit der Datei nur, wenn `onExternalSettingsChange`
 * dann schon am Plugin hängt, sonst gälte bis zum ersten eigenen Speichern auch eine ältere Datei als Änderung. Nach dem Laden `ready()` rufen;
 * davor liest der Haken nichts.
 *
 * Eigene Schreibvorgänge verfolgt das Modul (`saveData` wird umhüllt): solange einer läuft, liest es nicht, und beginnt einer während des Lesens, liest es danach neu.
 *
 * Das Modul liest selbst (`plugin.loadData()`). `apply` bekommt nur ein Objekt: bei halber Datei liefert `loadData` `undefined` (ohne zu werfen),
 * bei fehlender `null`, beides ändert nichts. Ein leeres Objekt ändert ebenfalls nichts, solange der Stand im Speicher nicht leer ist (sonst gälten überall die Vorgaben). `apply` prüft den Inhalt, tauscht den Stand und **muss einen offenen Einstellungs-Tab neu zeichnen**:
 * seine Zeilen und Felder zeigen sonst den alten Stand (`endpoint-list` verwirft dann die erste Eingabe und zeichnet selbst neu).
 * `current` liefert den Stand im Speicher (JSON-fähig). Ändert er sich während des Lesens (ersetzt oder an Ort und Stelle, gespeichert oder nicht),
 * ist das Gelesene älter und verfällt.
 * Zwei Meldungen nacheinander laufen nie gleichzeitig: während eines Laufs gemeldete Änderungen ergeben genau einen weiteren. Eine Meldung vor
 * `ready()` läuft in `ready()` einmal nach. Ein Fehler beim Lesen oder aus `apply` landet ohne Inhalt in der Konsole.
 *
 * Origin: `apps/llm-endpoint-manager` (`mountLlmEndpointManager`) und `apps/mailstone`.
 */
import type { Plugin } from "obsidian";

export function watchExternalSettings(
  plugin: Plugin,
  current: () => unknown,
  apply: (data: Record<string, unknown>) => void | Promise<void>,
): { ready(): void } {
  let loaded = false;
  let missed = false;
  let running: Promise<void> | null = null;
  let again = false;
  let saving: Promise<unknown> | null = null;
  let saves = 0;
  const save = (plugin as unknown as { saveData?: (this: void, data: unknown) => Promise<void> }).saveData;
  if (save !== undefined) {
    Object.defineProperty(plugin, "saveData", {
      // Ein Proxy statt einer neuen Funktion: Eigenschaften des Originals (auch die eines Test-Spions) bleiben erreichbar.
      value: new Proxy(save, {
        apply: (target, _self, args: unknown[]): Promise<void> => {
          const written = Reflect.apply(target, plugin, args) as Promise<void>;
          const all: Promise<unknown> = Promise.allSettled([saving, written]).then(() => { if (saving === all) saving = null; });
          saving = all;
          saves++;
          return written;
        },
      }),
      configurable: true,
      writable: true,
    });
  }
  const reload = async (): Promise<void> => {
    // Ein laufender eigener Schreibvorgang: die Datei trägt noch den alten oder einen halben Stand.
    while (saving !== null) await saving;
    const seen = saves;
    const before = JSON.stringify(current());
    const data: unknown = await plugin.loadData();
    // Ein eigener Schreibvorgang während des Lesens: das Gelesene kann der alte Stand sein. Danach neu lesen; scheitert das Schreiben, gilt so der Stand von außen.
    if (saves !== seen) { again = true; return; }
    if (typeof data !== "object" || data === null || Array.isArray(data) || JSON.stringify(current()) !== before) return;
    if (Object.keys(data).length === 0 && before !== undefined && before !== "null" && before !== "{}") return;
    await apply(data as Record<string, unknown>);
  };
  const run = async (): Promise<void> => {
    do {
      again = false;
      try {
        await reload();
      } catch {
        console.warn(`[${plugin.manifest.id}] data.json changed on disk but could not be reloaded`);
      }
    } while (again);
    running = null;
  };
  const request = (): Promise<void> => {
    if (running) { again = true; return running; }
    running = run();
    return running;
  };
  Object.defineProperty(plugin, "onExternalSettingsChange", {
    value: (): Promise<void> => {
      if (loaded) return request();
      missed = true;
      return Promise.resolve();
    },
    configurable: true,
  });
  return {
    ready: (): void => {
      loaded = true;
      if (!missed) return;
      missed = false;
      void request();
    },
  };
}
