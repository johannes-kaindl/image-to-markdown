// vendored from obsidian-kit@0.126.0, src/obsidian/path-reservation.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from "obsidian";

/** Pfad-Reservierung gegen gleichzeitiges Anlegen (seit Welle 38, B2; aus `createNote`, K3, herausgezogen).
 *  Anlass: Obsidians `vault.create` und `createBinary` werfen bei zwei gleichzeitigen Aufrufen mit demselben Pfad nicht; beide melden Erfolg, der zweite überschreibt den ersten (gemessen 1.15,
 *  Pilot `auswahl-notiz` K3 und B2, je erster Lauf rot). Ein Schreiber, der „prüfen, dann anlegen“ macht, reserviert den Pfad synchron zwischen Prüfung und Anlegen und gibt ihn danach frei:
 *  - `reservePath(app, path)` reserviert ohne `await` und liefert die Freigabe, oder `null`, wenn ein anderer Aufruf den Pfad gerade anlegt.
 *  - `pathReserved(app, path)` liefert dann ein Versprechen, das mit der Freigabe erfüllt wird (warten und neu prüfen), sonst `null`.
 *  - Schlüssel ohne Groß-/Kleinschreibung (ein Dateisystem wie macOS unterscheidet sie nicht).
 *  - Die Tabelle hängt über `Symbol.for("obsidian-kit.path-reservations")` am `app.vault`, gilt also auch zwischen Plugins mit eigener vendorter Kopie. **Ihre Form (`Map<string, Promise<void>>`) ist
 *    deshalb ein Vertrag zwischen Kit-Ständen und wird nie geändert**; ein anderer Bedarf bekommt ein neues Symbol.
 *  Benannte Grenze: ein Schreiber, der `vault.create` selbst ruft, sieht die Reservierung nicht. Träger: `createNote` (`create-note`), `createAttachmentFile` (`panel-accept`). */

const KEY = Symbol.for("obsidian-kit.path-reservations");

function table(app: App): Map<string, Promise<void>> {
  const v = app.vault as unknown as { [KEY]?: Map<string, Promise<void>> };
  return (v[KEY] ??= new Map<string, Promise<void>>());
}

/** Reserviert `path` synchron. `null`, wenn er schon reserviert ist; sonst die Freigabe (mehrfaches Rufen ist harmlos). */
export function reservePath(app: App, path: string): (() => void) | null {
  const t = table(app);
  const key = path.toLowerCase();
  if (t.has(key)) return null;
  let done!: () => void;
  const settled = new Promise<void>((resolve) => { done = resolve; });
  t.set(key, settled);
  return () => {
    if (t.get(key) === settled) t.delete(key);
    done();
  };
}

/** Wird `path` gerade angelegt: ein Versprechen, das mit der Freigabe erfüllt wird; sonst `null`. */
export function pathReserved(app: App, path: string): Promise<void> | null {
  return table(app).get(path.toLowerCase()) ?? null;
}
