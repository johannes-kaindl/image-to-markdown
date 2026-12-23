/**
 * Erzeugt die beiden Zettel für die Store-Aufnahmen (`scripts/listing.ts`): selbst gezeichnet, erfunden, kurze Zeilen.
 * Schrift aus dem System wie in `../make-assets.mjs`, aus demselben Grund (keine mitgelieferte Schriftdatei).
 *
 * Aufruf: node docs/images/fixture/listing/make-assets.mjs <zielverzeichnis>
 */
import { execFileSync } from "node:child_process";
import { argv, exit } from "node:process";

const ziel = argv[2];
if (!ziel) {
  console.error("Aufruf: node make-assets.mjs <zielverzeichnis>");
  exit(1);
}

const PIL = String.raw`
import sys
from PIL import Image, ImageDraw, ImageFont

ziel = sys.argv[1]
KANDIDATEN = [
    "/System/Library/Fonts/Supplemental/Georgia.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
]

def font(groesse):
    for pfad in KANDIDATEN:
        try:
            return ImageFont.truetype(pfad, groesse)
        except OSError:
            continue
    raise SystemExit("Keine brauchbare Systemschrift gefunden: " + ", ".join(KANDIDATEN))

PAPIER = (250, 248, 243)
TINTE = (38, 36, 33)
BLASS = (150, 144, 136)

# porridge.png: flach, damit Bild UND Text nebeneinander in ein 316 px hohes Fenster passen.
im = Image.new("RGB", (720, 260), PAPIER)
d = ImageDraw.Draw(im)
d.text((40, 20), "Trail porridge", font=font(46), fill=TINTE)
d.line((40, 84, 680, 84), fill=BLASS, width=2)
y = 96
for punkt in ["Warm the water", "Stir 4 minutes", "Add the fruit"]:
    d.ellipse((46, y + 17, 58, y + 29), fill=TINTE)
    d.text((80, y), punkt, font=font(36), fill=TINTE)
    y += 50
im.save(ziel + "/porridge.png")
print("  porridge.png  720x260")

# supplies.png: eine kleine Tabelle mit Linien.
im = Image.new("RGB", (720, 360), PAPIER)
d = ImageDraw.Draw(im)
d.text((40, 20), "Trail supplies", font=font(46), fill=TINTE)
zeilen = [("Item", "Qty"), ("Oats", "160 g"), ("Water", "500 ml"), ("Salt", "1 pinch")]
y = 100
for links, rechts in zeilen:
    d.rectangle((40, y, 680, y + 60), outline=BLASS, width=2)
    d.line((420, y, 420, y + 60), fill=BLASS, width=2)
    d.text((60, y + 9), links, font=font(36), fill=TINTE)
    d.text((440, y + 9), rechts, font=font(36), fill=TINTE)
    y += 60
im.save(ziel + "/supplies.png")
print("  supplies.png  720x360")
`;

execFileSync("python3", ["-c", PIL, ziel], { stdio: "inherit" });
