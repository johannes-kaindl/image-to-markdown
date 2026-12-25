// vendored from obsidian-kit@0.171.0, src/obsidian/transport-error-texts.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Deutsche Sätze zu den festen englischen Meldungen, mit denen das Kit selbst eine Anfrage nicht abschickt oder abbricht (Schlüssel über http, Umleitung, CORS, Zertifikat, Frist).
 *
 *  Der Fehler behält seinen englischen Wortlaut: `detail` läuft durch fremde Schichten (`LlmAskError`, Verlauf, Tests), übersetzt wird erst in der Anzeige. Erkannt wird am Satzanfang,
 *  weil die Anzeige lange Meldungen kürzt. Eine Meldung, die nicht vom Kit stammt (Server, Betriebssystem), ergibt `undefined` und bleibt, wie sie ist. Kein Import aus `obsidian`.
 *  Quellen der Sätze: `chat-client`, `completion-client`, `chat-transport`, `safe-redirect-request`; `tests/transport-error-texts.test.ts` löst jeden dort aus. */

const REDIRECT_REFUSED: Record<string, string> = {
  "from https to http": "Der Server leitet von https auf http um",
  "to another origin": "Der Server leitet an eine andere Adresse um",
  "to an unusable address": "Der Server leitet an eine unbrauchbare Adresse um",
};

const SENTENCES: ReadonlyArray<readonly [RegExp, (m: RegExpExecArray) => string]> = [
  [/^the key of this endpoint is not sent unencrypted/, () => "Der Schlüssel dieses Endpunkts wird nicht unverschlüsselt gesendet. Steht der Server in deinem Heimnetz, schalte beim Endpunkt „Unverschlüsselt im Heimnetz erlauben“ ein."],
  [/^the server at (\S+) answered with a redirect; this device cannot check/, (m) => `Der Server unter ${m[1]} leitet um. Dieses Gerät kann nicht prüfen, wohin, deshalb wurde nichts weiter gesendet. Trage die endgültige Adresse ein.`],
  [/^network error POST (\S+)$/, (m) => `Keine Verbindung zu ${m[1]}. Der Server ist aus, die Adresse falsch oder Netz/VPN nicht verbunden.`],
  [/^no answer from (\S+) \((.*)\)\. On this device a request/, (m) => `Keine Antwort von ${m[1]} (${m[2]}). Auf diesem Gerät geht eine Anfrage mit Schlüssel nur, wenn der Server Anfragen aus der App erlaubt (CORS). Schalte CORS am Server ein oder prüfe, ob er erreichbar ist.`],
  [/^redirect (from https to http|to another origin|to an unusable address) refused(?: \(from (\S+)(?: to (\S+))?\))?/, (m) => `${REDIRECT_REFUSED[m[1] ?? ""]}${m[2] === undefined ? "" : ` (von ${m[2]}${m[3] === undefined ? "" : ` nach ${m[3]}`})`}. Dorthin wurde nichts gesendet. Vertraust du dem Ziel, trage die endgültige Adresse ein.`],
  [/^more than (\d+) redirects$/, (m) => `Der Server hat mehr als ${m[1]}-mal umgeleitet.`],
  [/^the certificate of (\S+) is not trusted \(([^)]*)\)/, (m) => `Dem Zertifikat von ${m[1]} wird nicht vertraut (${m[2]}). Die Anfrage trägt Zugangsdaten und wurde deshalb nicht gesendet.`],
  [/^no answer within (\d+) ms$/, (m) => `Keine Antwort innerhalb von ${Math.max(1, Math.round(Number(m[1]) / 1000))} Sekunden.`],
  [/^a request with credentials needs the desktop app/, () => "Eine Anfrage mit Zugangsdaten geht nur in der Desktop-App."],
];

/** Der ganze Satz für den Nutzer, oder `undefined`: andere Sprache als Deutsch oder keine Meldung des Kits. Er nennt die Ursache selbst und braucht kein „Keine Verbindung“ davor. */
export function transportErrorSentence(detail: string | undefined, lang: string | undefined): string | undefined {
  if (detail === undefined || !(lang ?? "").toLowerCase().startsWith("de")) return undefined;
  for (const [re, text] of SENTENCES) {
    const m = re.exec(detail);
    if (m !== null) return text(m);
  }
  return undefined;
}
