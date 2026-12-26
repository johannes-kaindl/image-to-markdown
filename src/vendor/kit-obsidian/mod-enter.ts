// vendored from obsidian-kit@0.171.2, src/obsidian/mod-enter.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Mod+Enter (Cmd am Mac, Strg unter Windows und Linux) erreicht die Eingabefelder einer Ansicht.
 *  Obsidian belegt Mod+Enter mit „Link unter dem Cursor in neuem Tab öffnen“ (`editor:open-link-in-new-leaf`). Sein Tastatur-Zuhörer sitzt in der Fangphase am Fenster und hält jede Taste an, zu der ein Befehl gehört, auch wenn
 *  der Befehl nichts tut: ein `keydown` am Feld einer Ansicht sieht sie nie (gemessen in Obsidian 1.16.2 mit `pilot/senden-taste.ts`). Jede Ansicht mit `buildChatWindow` oder `buildPromptPanel` ruft deshalb in `onOpen` diese
 *  Funktion; `tests/mod-enter.test.ts` prüft es.
 *  Der Eintrag im `scope` gilt nur, solange die Ansicht das aktive Blatt ist: in einer Notiz öffnet Mod+Enter weiter den Link. Durch kommt die Taste nur zu einem mehrzeiligen Eingabefeld; steht der Fokus auf einem
 *  Link oder Knopf daneben, bleibt sie angehalten wie zuvor und schickt keinen angefangenen Text ab. Dialoge brauchen den Aufruf nicht, sie haben einen eigenen `scope` ohne Obsidians Befehle. */
import { Scope, type View } from "obsidian";

const done = new WeakSet<View>();

/** Je Ansicht einmal wirksam, ein zweiter Aufruf tut nichts (Kuro ruft `onOpen` auf einer offenen Ansicht erneut). Ein vorhandener `scope` bleibt mit seinen Einträgen stehen. */
export function letModEnterThrough(view: View): void {
  if (done.has(view)) return;
  done.add(view);
  view.scope ??= new Scope(view.app.scope);
  // `undefined`: Obsidian sucht keinen Befehl mehr und hält die Taste nicht an, sie läuft weiter zum Feld. `false`: angehalten.
  view.scope.register(["Mod"], "Enter", (evt) => ((evt.target as Element | null)?.tagName === "TEXTAREA" ? undefined : false));
}
