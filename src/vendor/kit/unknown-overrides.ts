// vendored from obsidian-kit@0.149.0, src/pure/unknown-overrides.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Überschreibungen unter der Familie `unknown` auf die später bekannte Familie umziehen.
 *
 *  Beim Laden ist keine Familie bekannt, deshalb legen die Migrationen der Plugins alte Regler (Temperatur) unter
 *  `overrides.<modus>.unknown` ab. Nennt der Manager oder der Modellname danach eine Familie, liest `resolveRequestParams` nur
 *  noch deren Block: der Wert des Nutzers wirkte nie. Die Regel liegt hier, nicht in `sampling-profiles` (vendored aus
 *  code-kit), weil sie erst nach der Auflösung greifen kann, also beim Aufrufer.
 *
 *  Kein Wert geht verloren: umgezogen wird je Modus der ganze Block und nur, wenn bei der Familie noch nichts steht. Sonst gilt
 *  die Angabe der Familie, und der `unknown`-Block bleibt als ruhende Überschreibung stehen (der Anfrage-Abschnitt zeigt ihn mit
 *  Löschknopf). `claude` übernimmt nichts: es sendet keine Sampling-Werte, der Block läge dort wirkungslos und fehlte der
 *  nächsten Familie, die ihn senden kann.
 *
 *  Preis des Umzugs: wer abwechselnd ein Modell bekannter und eines unbekannter Familie nutzt, hat den Wert danach nur noch bei
 *  der bekannten. */
import type { FamilyId, ModeId, RequestSettings } from "./sampling-profiles";

/** Neue Einstellungen mit umgezogenen Blöcken, oder `null`, wenn nichts umzuziehen ist. `request` bleibt unberührt. */
export function adoptUnknownOverrides(request: RequestSettings, family: FamilyId): RequestSettings | null {
  if (family === "claude") return null;
  const filled = (o: object | undefined): boolean => o !== undefined && Object.keys(o).length > 0;
  const modes = (Object.keys(request.overrides ?? {}) as ModeId[])
    .filter((m) => filled(request.overrides[m]?.unknown) && !filled(request.overrides[m]?.[family]));
  if (modes.length === 0) return null;
  const next = structuredClone(request);
  for (const m of modes) {
    const byFamily = next.overrides[m]!;
    byFamily[family] = byFamily.unknown!;
    delete byFamily.unknown;
  }
  return next;
}
