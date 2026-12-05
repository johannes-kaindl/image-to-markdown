// vendored from obsidian-kit@0.130.0, src/pure/vault-write-guard.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: obsidian-kit selbst (Opus-Review 2026-12-05 am Lauf-Schnappschuss). Regel für Pfade, die aus einer Datei auf der Platte stammen und beschrieben werden sollen.
// Eigenes Modul statt `vault-path`: Die Regel braucht code-kit `pure/run-manifest`, und `vault-path` vendoren viele Repos ohne Läufe.
import { foldCase } from "./fold-case";
import { isSafeRunPath } from "./run-manifest";
import { normalizeVaultDir } from "./vault-path";

// Steuerzeichen samt NUL und Zeilenumbruch, Zeilen- und Absatztrenner und die bidi-Zeichen, die Text umstellen (U+202A bis U+202E, U+2066 bis U+2069: ein Dialog zeigte sonst einen anderen Namen
// als den beschriebenen). Die Richtungsmarken U+200E, U+200F, U+061C und Verbinder wie U+200D (Emoji) bleiben: sie kommen in echten Namen vor.
const UNSAFE_CHAR = /[\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]/u;
// Windows: ein Laufwerk am Anfang (`C:/…`, `C:`) und die Schreibweisen eines NTFS-Attributs (`ordner::$INDEX_ALLOCATION`, `x.md::$DATA`). Namen wie `Q:A.md`, `File: x.md` oder `Preis:$5.md` sind keine.
const DRIVE = /^[a-z]:(?:\/|$)/i;
const NTFS_ATTRIBUTE = /:\$(?:attribute_list|bitmap|data|ea|ea_information|file_name|i30|index_allocation|index_root|logged_utility_stream|object_id|reparse_point|security_descriptor|standard_information|volume_information|volume_name)(?=$|[/:. ])/i;

/** `s` ohne Punkte und Leerzeichen am Ende (Windows schneidet sie ab). Als Schleife: `/[. ]+$/` ist bei langen Punktfolgen quadratisch. */
function trimDotsAndSpaces(s: string): string {
  let end = s.length;
  while (end > 0 && (s[end - 1] === "." || s[end - 1] === " ")) end--;
  return s.slice(0, end);
}

/** Darf ein Pfad, der aus einer Datei auf der Platte stammt (Manifest eines Laufs, Ordnername im Stände-Baum eines fremden Plugins), beim Zurückholen beschrieben werden? Nur sichtbarer Vault-Inhalt.
 *  Solche Pfade sind Eingaben: ein untergeschobenes Manifest (Sync, geteilter Vault) mit `<configDir>/plugins/x/main.js`, `.git/hooks/pre-commit` oder `file:/abs/pfad` wäre sonst ein Schreibweg in ausführbaren Code oder aus dem Vault hinaus.
 *  Abgelehnt: alles, was code-kit `isSafeRunPath` ablehnt (leer, absolut, mit `\`, `.`/`..`, `file:` am Anfang, Teil über 255 Zeichen); ein Laufwerk (`C:/…`) oder ein NTFS-Attribut (`::$DATA`, `:$INDEX_ALLOCATION`);
 *  Steuerzeichen, Zeilenumbruch, Zeilentrenner oder ein umstellendes bidi-Zeichen;
 *  ein Teil, der nach Abzug von Punkten und Leerzeichen am Ende leer ist (`.. `; Windows schneidet sie ab); ein versteckter Teil (führender Punkt, unsichtbare Format-Zeichen zählen nicht mit);
 *  der Konfigurationsordner (ohne Rücksicht auf Groß/klein, Normalform und Punkte oder Leerzeichen am Ende eines Teils); ein Ordnerteil in der 8.3-Kurzform (`OBSIDI~1`, `GIT~1`, `OBSIDI~1.MOB`, auch mit Punkten
 *  oder Leerzeichen dahinter), über die Windows einen versteckten Ordner erreicht. Die Kurzform als letzter Teil (Datei) bleibt erlaubt, weil Namen wie `x~1.md` echte Dateien sind.
 *  Erlaubt bleibt jeder andere Doppelpunkt im Namen (`12:30.md`, `Q:A.md`, `File: x.md`; macOS und Linux). Unter Windows nicht gemessen.
 *  Nicht erkannt: Symlinks im Vault, die nach außen zeigen (der Adapter sagt es nicht).
 *  Ein Träger, der bewusst woanders schreibt (Konfigurationsdateien), prüft selbst und übergibt seine eigene Regel (`allowPath`). */
export function isVaultContentPath(path: string, configDir: string): boolean {
  if (!isSafeRunPath(path) || UNSAFE_CHAR.test(path) || DRIVE.test(path) || NTFS_ATTRIBUTE.test(path)) return false;
  const visible = path.split("/").map((s) => s.replace(/\p{Cf}/gu, ""));
  const trimmed = visible.map(trimDotsAndSpaces);
  const shortFolder = (s: string, i: number): boolean => i < trimmed.length - 1 && /^[^~]{1,6}~\d+(?:\.[^.]{0,3})?$/u.test(s);
  if (trimmed.some((s, i) => s === "" || visible[i]?.startsWith(".") === true || shortFolder(s, i))) return false;
  const config = foldCase(normalizeVaultDir(configDir).split("/").map(trimDotsAndSpaces).join("/"));
  const folded = foldCase(trimmed.join("/"));
  return config === "" || (folded !== config && !folded.startsWith(`${config}/`));
}
