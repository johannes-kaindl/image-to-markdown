// vendored from code-kit@0.148.2, src/ts/pure/svg-size.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** svg-size — the size of an SVG picture as a browser reads it from the root's attributes, and how much more an estimate of the drawing cost weighs at
 *  another size. Pure: strings and numbers in, numbers out; no DOM, no `obsidian`.
 *
 *  Origin: obsidian-kit `src/obsidian/rasterize-svg.ts` (Welle 40, kw40f and kw40f-fixes `0053db4`), lifted here in Welle 44 (Linie d) because the functions
 *  are pure and the rule "obsidian-free goes to code-kit" applies; `rasterizeSvg` keeps the DOM part. `RASTER_COST_REFERENCE_WIDTH_PX` is the width the
 *  weights of `web/svg-guard` were measured at (`SVG_RENDER_COST.referenceWidthPx` reads it from here, so the two cannot drift).
 *
 *  Limit of `HAIRLINE_PX` (0.25): it holds for a target up to 2400 px wide at a device pixel ratio of 1. A larger target or a ratio of 2 moves the border
 *  below the accepted widths (measured 2026-12-13 in the W47 review, 40 000 points on one line, canvas at 2400 px: a stroke of 0.25 took 104 ms, one of
 *  0.26 took 26.5 s and is `too-costly`). */

/** The picture width (px) the render-cost estimate of `checkSvg` holds for. */
export const RASTER_COST_REFERENCE_WIDTH_PX = 600;

/** Cost (µs, the unit of `checkSvg`'s estimate) of one pixel row an edge of a drawn shape crosses when the picture is drawn into a canvas (`rasterizeSvg`).
 *  MEASURED 2026-12-09 (Welle 44, Linie d), chrome-headless-shell 153, software raster: a filled zig-zag `<polygon>` over the full height of
 *  `viewBox="0 0 100 100"` (every edge about 600 px at 600 px), 5 000 vertices, 576 ms at 600 px, 1 828 at 1 200, 4 004 at 2 400 = 0.19 µs per row; rounded
 *  up. `checkSvg` does not count it in `cost` (as `<img>` it is nine times cheaper, see `SvgGuardResult`), it returns the rows as `edgeRows`. */
export const CANVAS_EDGE_ROW_WEIGHT = 0.25;

/** The same for a row of a SPARSE shape (`sparseEdgeRows` of `checkSvg`): drawn directly, a plain paint (no gradient, no pattern), no mask, filter, blend mode or `isolation` around it, at most
 *  `SPARSE_SHAPE_MAX_VERTICES` and `SPARSE_SHAPE_MAX_ROWS`. The weight above comes from a path with thousands of edges in every pixel row; with few edges
 *  Chromium takes another path through the rasteriser. MEASURED 2026-12-11 (Welle 46, k1), chrome-headless-shell 159, canvas, 5 000 edges split into
 *  paths of n: n = 4 to 200 filled 0.005 to 0.016 µs per row (stroked up to 0.07, crossing edges up to 0.05), n = 1 000 up to 0.26, n = 5 000 0.19
 *  to 0.21. */
export const CANVAS_SPARSE_EDGE_ROW_WEIGHT = 0.1;
/** Cost (µs) of one pixel a gradient paints when the picture is drawn into a canvas (`gradientPx` of `checkSvg`'s estimate, pixels at the reference width).
 *  MEASURED 2026-12-23 (Welle 50), chrome-headless-shell 159, load average 60: full-surface rects, as many as the estimate without this part let through,
 *  linear and radial gradient 1.3 s at 600 px, 1.8 s at 1 200, 2.3 to 3.1 s at 2 400 (the same with a solid colour 0.09 to 0.18 s): 0.0022 to 0.0026 µs per
 *  pixel; a translucent radial gradient up to 0.0042 (0.0043 in the review). Rounded up from the translucent figure. A gradient in `linearRGB` took up to
 *  0.0087, `checkSvg` counts its area twice. */
export const CANVAS_GRADIENT_PX_WEIGHT = 0.0045;
/** At most this many vertices (as `checkSvg` counts them: points of a polygon, numbers and letters of a path, plus two per dash) for a sparse shape. */
export const SPARSE_SHAPE_MAX_VERTICES = 48;
/** At most this many edge rows at the reference width for a sparse shape: it bounds the filled area, which no row counts (a square of this outline is 300 px
 *  wide). 1 000 filled squares of that size, the most the lower weight lets through at 2400 px, drew in 0.26 s (a radial gradient: 3.2 to 4 s, which is why a
 *  paint server keeps the full weight). */
export const SPARSE_SHAPE_MAX_ROWS = 1200;

/** Extra cost of round joins and caps (`checkSvg`; the paths of `writeSketchSvg` have two vertices each and never reach it): per vertex above `ROUND_JOIN_FREE` of one shape, per pixel of stroke width at the
 *  reference width, at most `ROUND_JOIN_MAX_PX` (a circle wider than the picture is mostly outside it and cheap). MEASURED 2026-12-11 (Welle 46, k1),
 *  chrome-headless-shell 159, `<img>` 600 px, one path: 20 000 round joins 600 px wide 2.2 to 3.2 s (bevel 0.6 s, miter 0.4 s, round at 6 px 0.4 s),
 *  50 000 empty subpaths with round caps 5.9 s (square caps 0.12 s, butt 0). */
export const ROUND_JOIN_COST_PER_PX = 0.2;
/** Round joins and caps of one shape that cost nothing extra: icons, boxes and short strokes stay as they were (4 990 lines of length 0, round caps of 600 px:
 *  0.17 s). */
export const ROUND_JOIN_FREE = 32;
export const ROUND_JOIN_MAX_PX = RASTER_COST_REFERENCE_WIDTH_PX;

/** The extra cost of one shape with `vertices` round joins or caps of a stroke `widthPx` wide (pixels at the reference width). A width that is no number
 *  counts as the widest; a count that is no number gives `NaN`, which the guard refuses. */
export function roundJoinCost(vertices: number, widthPx: number): number {
  const width = widthPx >= 0 ? Math.min(widthPx, ROUND_JOIN_MAX_PX) : ROUND_JOIN_MAX_PX;
  return ROUND_JOIN_COST_PER_PX * Math.max(vertices - ROUND_JOIN_FREE, 0) * width;
}

/** Cost of two segments of ONE shape that cross or lie on each other (Welle 47): Chromium's work then grows with the square of the vertices, whatever
 *  the join. MEASURED 2026-12-13, chrome-headless-shell, `<img>` 600 x 400, one polyline with a stroke 6 px wide: 20 000 / 40 000 random points in a
 *  box of 5 units (every pair meets) 1.0 / 7.0 s, over 300 units (three in ten meet) 0.56 / 2.1 s; on one slanted line 1.5 / 7.0 s; a fan through one
 *  point 1.5 / 7.2 s: 0.005 to 0.009 µs per meeting pair. Cheap for comparison: time series, saws and serpentines (40 000 points, 0.1 s), and any
 *  stroke of one pixel or less (48 to 90 ms). */
export const STROKE_MEETING_COST = 0.01;
/** The same for a shape that is only filled: 40 000 random points 0.35 s, 80 000 2.1 s. */
export const FILL_MEETING_COST = 0.003;
/** Shapes with fewer vertices are not looked at: 5 000 random points take 58 ms. */
export const MEETING_MIN_VERTICES = 1_000;
/** A meeting estimate below this (20 ms) is left out: icons, drawings and pen strokes keep the estimate they had. */
export const MEETING_FREE_COST = 20_000;
/** A stroke thinner than this, in pixels at the reference width, is a hairline even on a canvas four times as large. */
export const HAIRLINE_PX = 0.25;
const MEETING_SAMPLES = 20_000;

/** How many pairs of segments (`[x0, y0, x1, y1, …]`, not neighbours in the list) cross, or come closer than `reach`: estimated from a sample of
 *  MEETING_SAMPLES pairs, drawn by a generator seeded with the coordinates, so that one document always gives one answer. A pair that cannot be
 *  computed (coordinates beyond the range of a double) counts. Time: linear in the segments. */
export function meetingPairs(segments: ArrayLike<number>, reach: number): number {
  const n = Math.floor(segments.length / 4);
  if (n < 3) return 0;
  let seed = 0x811c9dc5;
  for (let i = 0; i < n * 4; i++) seed = Math.imul(seed ^ Math.round((segments[i] ?? 0) * 64), 0x01000193);
  const random = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const at = (k: number): number => segments[k] ?? 0;
  const turn = (px: number, py: number, qx: number, qy: number, x: number, y: number): number => (qx - px) * (y - py) - (qy - py) * (x - px);
  const near = (x: number, y: number, px: number, py: number, qx: number, qy: number): boolean => {
    const dx = qx - px, dy = qy - py;
    const len = dx * dx + dy * dy;
    const t = len > 0 ? Math.min(1, Math.max(0, ((x - px) * dx + (y - py) * dy) / len)) : 0;
    const ex = x - px - t * dx, ey = y - py - t * dy;
    return !(ex * ex + ey * ey >= reach * reach);
  };
  let met = 0, taken = 0;
  while (taken < MEETING_SAMPLES) {
    const i = Math.floor(random() * n), j = Math.floor(random() * n);
    if (Math.abs(i - j) < 2) { if (n < 5) break; continue; }
    taken++;
    const a = i * 4, b = j * 4;
    const ax = at(a), ay = at(a + 1), bx = at(a + 2), by = at(a + 3), cx = at(b), cy = at(b + 1), dx = at(b + 2), dy = at(b + 3);
    if ((turn(ax, ay, bx, by, cx, cy) * turn(ax, ay, bx, by, dx, dy) < 0 && turn(cx, cy, dx, dy, ax, ay) * turn(cx, cy, dx, dy, bx, by) < 0)
      || (reach > 0 && (near(cx, cy, ax, ay, bx, by) || near(dx, dy, ax, ay, bx, by) || near(ax, ay, cx, cy, dx, dy) || near(bx, by, cx, cy, dx, dy)))) met++;
  }
  return taken === 0 ? 0 : (met / taken) * (((n - 1) * (n - 2)) / 2);
}

/** What the segments of one shape add to its drawing cost: nothing below MEETING_FREE_COST. `reach` is the stroke width in user units, 0 for a shape
 *  without a stroke (or a hairline). Used by `checkSvg` and by the sketch writer, so that the two count alike. */
export function meetingCost(segments: ArrayLike<number>, reach: number): number {
  const cost = (reach > 0 ? STROKE_MEETING_COST : FILL_MEETING_COST) * meetingPairs(segments, reach);
  return cost >= MEETING_FREE_COST ? cost : 0;
}

/** An SVG length as pixels (CSS: 96 per inch). A percentage, `em`, `ex` and anything unreadable are `null` (they depend on the surroundings); so are 0,
 *  a negative length and an overflow. */
export function svgLengthToPx(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(value);
  if (!m) return null;
  const n = Number(m[1]);
  const factor = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[(m[2] ?? "px").toLowerCase() as "px"];
  const px = n * factor;
  return Number.isFinite(px) && px > 0 ? px : null;
}

/** `viewBox="x y w h"` (spaces and/or commas) to width and height; `null` for anything else, as a browser ignores it: not exactly four finite numbers, or a
 *  width or height of 0 or below. */
export function parseViewBoxSize(value: string | null | undefined): { w: number; h: number } | null {
  if (!value) return null;
  const parts = value.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isFinite(p))) return null;
  const [, , w, h] = parts as [number, number, number, number];
  return w > 0 && h > 0 ? { w, h } : null;
}

/** The size of the picture: `width` and `height` of the root; if one is missing it follows the `viewBox`; if both are missing, the `viewBox` itself.
 *  `null` when none of it is readable (no invented 300 × 150). */
export function svgIntrinsicSize(attrs: { width?: string | null; height?: string | null; viewBox?: string | null }): { width: number; height: number } | null {
  const w = svgLengthToPx(attrs.width);
  const h = svgLengthToPx(attrs.height);
  const vb = parseViewBoxSize(attrs.viewBox);
  if (w !== null && h !== null) return { width: w, height: h };
  if (!vb) return null;
  if (w !== null) return { width: w, height: (w * vb.h) / vb.w };
  if (h !== null) return { width: (h * vb.w) / vb.h, height: h };
  return { width: vb.w, height: vb.h };
}

/** By how much the estimate of `checkSvg` (it holds for a picture `RASTER_COST_REFERENCE_WIDTH_PX` wide, i.e. the area 600 × 600·vbH/vbW) grows when the
 *  picture is drawn at `width × height`, at least 1. By the AREA, not the width alone: a narrow, tall target (also with `preserveAspectRatio="none"` or
 *  shapes in the margin) would otherwise cost a multiple (Opus review op40: 600 × 27 900 held Obsidian for 28 to 58 s). With `slice` on the root the
 *  picture is scaled to the larger side and cut, then the square of that scale counts too; the larger value wins. */
export function rasterCostFactor(target: { width: number; height: number }, viewBox: { w: number; h: number }, preserveAspectRatio: string | null = null): number {
  const reference = RASTER_COST_REFERENCE_WIDTH_PX * RASTER_COST_REFERENCE_WIDTH_PX * (viewBox.h / viewBox.w);
  let factor = (target.width * target.height) / reference;
  if (/\bslice\b/i.test(preserveAspectRatio ?? "")) {
    const scale = (Math.max(target.width / viewBox.w, target.height / viewBox.h) * viewBox.w) / RASTER_COST_REFERENCE_WIDTH_PX;
    factor = Math.max(factor, scale * scale);
  }
  return Math.max(1, factor);
}


/** The estimate of `checkSvg` for drawing the picture into a canvas at `width × height` (what `rasterizeSvg` compares with its limit). Three parts grow
 *  differently (R1, Welle 44, Linie d):
 *  - `lineCost`, the vertices of the drawn shapes, does not grow with the size: a page of handwriting (250 strokes, 516 000 cost) took 33 ms at 600 px and
 *    59 ms at 2400 × 1634 including the PNG encoding, and the vertex weight overestimates curves of a sketch about twelvefold;
 *  - the edge rows (not in `cost`) grow with the side to the power 1.5 (`rasterCostFactor ** 0.75`; the zig-zag took 3.2 and 7 times as long at twice
 *    and four times the side), at `CANVAS_EDGE_ROW_WEIGHT`;
 *  - the rest (filters, masks, clips, blend, glyphs, elements) grows with the area (`rasterCostFactor`), as before.

 *  `sparseEdgeRows` (Welle 46) is the part of `edgeRows` that belongs to sparse shapes and weighs `CANVAS_SPARSE_EDGE_ROW_WEIGHT`; missing or unreadable
 *  means none, and it never counts for more than `edgeRows`.
 *  `gradientPx` (Welle 50) are the pixels at the reference width that gradients paint; they grow with the area and are not part of `cost`. Missing means none;
 *  a value that is no number makes the result `NaN`, which a caller's `!(cost <= max)` refuses.
 *  An estimate without the two parts (an older guard, a test double) grows with the area as a whole, as before Welle 44. */
export function rasterRenderCost(estimate: { cost: number; lineCost?: number; edgeRows?: number; sparseEdgeRows?: number; gradientPx?: number }, target: { width: number; height: number }, viewBox: { w: number; h: number }, preserveAspectRatio: string | null = null): number {
  const area = rasterCostFactor(target, viewBox, preserveAspectRatio);
  const { cost, lineCost, edgeRows } = estimate;
  if (lineCost === undefined || edgeRows === undefined) return cost * area;
  const rest = Math.max(0, cost - lineCost);
  const given = estimate.sparseEdgeRows ?? 0;
  const sparse = given > 0 ? Math.min(given, edgeRows) : 0;
  const rows = CANVAS_EDGE_ROW_WEIGHT * (edgeRows - sparse) + CANVAS_SPARSE_EDGE_ROW_WEIGHT * sparse;
  return lineCost + rows * area ** 0.75 + (rest + CANVAS_GRADIENT_PX_WEIGHT * (estimate.gradientPx ?? 0)) * area;
}

const PATH_NUM = /[\s,]*([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)/y;
const PATH_FLAG = /[\s,]*([01])/y;
/** The values of one command's arguments as the browser reads them: an arc's two flags are single characters (`a50 50 0 11.005 .001` is 50, 50, 0, 1, 1,
 *  .005, .001; Fable review d1-nach, finding 1: a number pattern read `11.005` as one value, the arc lost two and counted 0). `clean` is false when text
 *  is left that is no value. */
function pathArgs(text: string, arc: boolean): { values: number[]; clean: boolean } {
  const values: number[] = [];
  let pos = 0;
  for (;;) {
    const k = values.length % 7;
    const re = arc && (k === 3 || k === 4) ? PATH_FLAG : PATH_NUM;
    re.lastIndex = pos;
    const m = re.exec(text);
    if (m === null) break;
    values.push(Number(m[1]));
    pos = re.lastIndex;
  }
  return { values, clean: !/[^\s,]/.test(text.slice(pos)) };
}

/** An arc's polygon has one chord per this much sweep. */
const ARC_PIECE = Math.PI / 8;

/** The straight pieces of one arc command for the meeting estimate, appended to `out`: chords along the ellipse, one per 22.5 degrees begun (at most 16),
 *  from the endpoint form to the centre form as SVG 1.1 F.6.5 and F.6.6 (radii without sign, enlarged when they do not reach, turned by `degrees`).
 *  One straight piece where the browser draws a line (a radius of 0, equal ends) and where a number is beyond a double. W47 SG1: with the chord alone,
 *  nearly full circles with a tiny chord hardly met and drew for seconds (12 000: 2 s, 30 000: 16 s). Why 16 and not 8: with 8, 7 500 circles of radius
 *  100 one stroke width apart still passed and drew 2.5 s; with 16 the largest accepted arc pictures drew at most 1.0 s. */
function arcSegments(out: number[], x0: number, y0: number, x1: number, y1: number, radiusX: number, radiusY: number, degrees: number, large: boolean, sweep: boolean): void {
  let rx = Math.abs(radiusX), ry = Math.abs(radiusY);
  const phi = ((degrees % 360) * Math.PI) / 180;
  const cos = Math.cos(phi), sin = Math.sin(phi);
  // the start in the frame of the ellipse, from the middle of the chord, in radii (so that no square of a large radius overflows)
  const hx = (x0 - x1) / 2, hy = (y0 - y1) / 2;
  let u = (cos * hx + sin * hy) / rx, v = (cos * hy - sin * hx) / ry;
  let s = Math.hypot(u, v);
  if (!(rx > 0 && ry > 0 && s > 0 && Number.isFinite(s))) { out.push(x0, y0, x1, y1); return; }
  if (s > 1) { rx *= s; ry *= s; u /= s; v /= s; s = 1; }
  const side = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 - s * s));
  const cu = side * (v / s), cv = -side * (u / s); // the centre in the same frame, in radii
  const start = Math.atan2(v - cv, u - cu);
  let delta = Math.atan2(-v - cv, -u - cu) - start;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  else if (sweep && delta < 0) delta += 2 * Math.PI;
  const mx = cos * rx * cu - sin * ry * cv + (x0 + x1) / 2;
  const my = sin * rx * cu + cos * ry * cv + (y0 + y1) / 2;
  const n = Math.max(1, Math.ceil(Math.abs(delta) / ARC_PIECE - 1e-9));
  let px = x0, py = y0;
  for (let k = 1; k <= n; k++) {
    let x = x1, y = y1;
    if (k < n) {
      const t = start + (delta * k) / n;
      const ex = rx * Math.cos(t), ey = ry * Math.sin(t);
      x = mx + cos * ex - sin * ey;
      y = my + sin * ex + cos * ey;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    }
    out.push(px, py, x, y);
    px = x; py = y;
  }
}

/** Length of the outline of path data (`d`) in user units, as an upper bound, and the number of its vertices (every segment end, every `M` and `Z`; the
 *  joins and caps a stroke can draw). Curves count by their control polygon (a smooth `S` or `T` by the reflected control point), arcs by a full ellipse
 *  and the chord. What cannot be read completely (a command short of values, text that is no value) counts `missing` per value left, at least once,
 *  never 0: the guard passes the picture's diagonal. Also the upper bound of the pixel rows the path's edges cross, once multiplied by the pixels per user
 *  unit. Used by `checkSvg` (`web/svg-guard`, `edgeRows`) and by the sketch writer (`pure/sketch-svg`), so that the two count alike. Moved here from
 *  svg-guard in Welle 44 (Linie d, after the Fable review d1).
 *
 *  `segments`, when given, receives the straight pieces for `meetingCost`: a line as it is, a curve by its control polygon, an arc by chords along its
 *  ellipse (`arcSegments`). It changes neither `length` nor `vertices`. */
export function svgPathMeasure(d: string, missing = 0, segments?: number[]): { length: number; vertices: number } {
  let total = 0, vertices = 0;
  let cx = 0, cy = 0, sx = 0, sy = 0;
  // The control point an `s` or `t` reflects: the last one of the previous segment if that was of the same kind (`c`/`s` or `q`/`t`), else the current point
  // (SVG 1.1, 8.3.6 and 8.3.7). Welle 44 Fable review d1, finding 1: `t` measured as a straight line let a chain of 20 000 swinging curves through with an
  // outline of 1 800 instead of 12 000 000 (54 s in a canvas at 2400 px).
  let kind: "c" | "q" | null = null;
  let kx = 0, ky = 0;
  const move = (x: number, y: number): void => { total += Math.hypot(x - cx, y - cy); cx = x; cy = y; vertices++; };
  const hop = (x: number, y: number): void => { segments?.push(cx, cy, x, y); move(x, y); };
  /** Length of the control polygon through the given points from the current point, which ends at the last one (one vertex, the end). */
  const poly = (...p: number[]): void => { for (let k = 0; k + 1 < p.length; k += 2) { segments?.push(cx, cy, p[k] ?? 0, p[k + 1] ?? 0); total += Math.hypot((p[k] ?? 0) - cx, (p[k + 1] ?? 0) - cy); cx = p[k] ?? 0; cy = p[k + 1] ?? 0; } vertices++; };
  for (const seg of d.split(/(?=[MmLlHhVvCcSsQqTtAaZz])/)) { // not at the e of 1e5
    const cmd = seg.charAt(0);
    if (!/[A-Za-z]/.test(cmd)) { if (/[^\s,]/.test(seg)) total += missing; continue; }
    const lower = cmd.toLowerCase();
    const { values: a, clean } = pathArgs(seg.slice(1), lower === "a");
    const rel = cmd === cmd.toLowerCase();
    if (lower !== "s" && lower !== "t" && lower !== "c" && lower !== "q") kind = null;
    let i = 0;
    for (;;) {
      const X = (v: number | undefined): number => (rel ? cx + (v ?? 0) : (v ?? 0));
      const Y = (v: number | undefined): number => (rel ? cy + (v ?? 0) : (v ?? 0));
      const reflected = (want: "c" | "q"): [number, number] => (kind === want ? [2 * cx - kx, 2 * cy - ky] : [cx, cy]);
      if (lower === "m" && i + 1 < a.length) { if (i === 0) { cx = X(a[0]); cy = Y(a[1]); sx = cx; sy = cy; vertices++; } else hop(X(a[i]), Y(a[i + 1])); i += 2; }
      else if (lower === "l" && i + 1 < a.length) { hop(X(a[i]), Y(a[i + 1])); i += 2; }
      else if (lower === "h" && i < a.length) { hop(X(a[i]), cy); i += 1; }
      else if (lower === "v" && i < a.length) { const v = a[i] ?? 0; hop(cx, rel ? cy + v : v); i += 1; }
      else if (lower === "c" && i + 5 < a.length) { const p = [X(a[i]), Y(a[i + 1]), X(a[i + 2]), Y(a[i + 3]), X(a[i + 4]), Y(a[i + 5])]; kx = p[2] ?? 0; ky = p[3] ?? 0; poly(...p); kind = "c"; i += 6; }
      else if (lower === "s" && i + 3 < a.length) { const [rx, ry] = reflected("c"); const p = [X(a[i]), Y(a[i + 1]), X(a[i + 2]), Y(a[i + 3])]; kx = p[0] ?? 0; ky = p[1] ?? 0; poly(rx, ry, ...p); kind = "c"; i += 4; }
      else if (lower === "q" && i + 3 < a.length) { const p = [X(a[i]), Y(a[i + 1]), X(a[i + 2]), Y(a[i + 3])]; kx = p[0] ?? 0; ky = p[1] ?? 0; poly(...p); kind = "q"; i += 4; }
      else if (lower === "t" && i + 1 < a.length) { const [rx, ry] = reflected("q"); const ex = X(a[i]), ey = Y(a[i + 1]); kx = rx; ky = ry; poly(rx, ry, ex, ey); kind = "q"; i += 2; }
      else if (lower === "a" && i + 6 < a.length) {
        const ex = X(a[i + 5]), ey = Y(a[i + 6]);
        total += 2 * Math.PI * Math.max(Math.abs(a[i] ?? 0), Math.abs(a[i + 1] ?? 0));
        if (segments) arcSegments(segments, cx, cy, ex, ey, a[i] ?? 0, a[i + 1] ?? 0, a[i + 2] ?? 0, a[i + 3] === 1, a[i + 4] === 1);
        move(ex, ey);
        i += 7;
      }
      else if (lower === "z" && i === 0) { hop(sx, sy); i += 1; if (a.length === 0) break; }
      else break;
    }
    const left = Math.max(0, a.length - i);
    if (left > 0 || !clean) total += missing * Math.max(1, left);
  }
  return { length: total, vertices };
}

/** `svgPathMeasure(d, missing).length`. */
export function svgPathLength(d: string, missing = 0): number {
  return svgPathMeasure(d, missing).length;
}

/** What a stroke adds to the outline of a shape, in user units, as rows its edges cross (an upper bound, for `edgeRows`): both sides of the stroke (twice the
 *  outline) and every join or cap, each at most `width × max(π, miter limit)` (a round one is a circle of the stroke's width, a miter reaches `miterLimit`
 *  widths; the miter is capped by `diag`, the picture's diagonal). Fable review d1 (Welle 44), finding 2, measured in a canvas at 600 px: 20 000 round
 *  joins of width 100 (600 px) 3.6 s, 50 000 round caps 2.9 s, both counted 0 before; 20 000 sharp miters of width 1 and limit 1e6 8 ms. */
export function strokeEdgeRows(outline: number, joins: number, width: number, miterLimit = 4, diag = Number.POSITIVE_INFINITY): number {
  if (!(width > 0)) return 2 * outline;
  return 2 * outline + joins * width * Math.max(Math.PI, Math.min(miterLimit, diag / width));
}
