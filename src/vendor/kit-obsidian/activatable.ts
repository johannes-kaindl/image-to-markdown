// vendored from obsidian-kit@0.161.1, src/obsidian/activatable.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Macht ein selbst gebautes Element (Zeile, Karte, Zelle, `<a>` ohne `href`) mit der Tastatur bedienbar: Rolle, `tabindex`,
 * Klick, Enter und Leertaste. Für echte `<button>` und `<a href>` unnötig, die können das selbst.
 *
 * Ein Tastendruck aus einem Kind (Knopf in der Zeile) löst das Element nicht aus. Bei `role: "link"` löst nur Enter aus,
 * die Leertaste bleibt beim Scrollen (ARIA-Muster). Den sichtbaren Fokusring liefert die CSS des Aufrufers
 * (`:focus-visible`, Muster `HIT_LIST_CSS`).
 *
 * @returns nimmt Handler und Attribute wieder ab (Elemente, die Obsidian beim Neuzeichnen wiederverwendet).
 */
export function makeActivatable(
  el: HTMLElement, onActivate: (evt: MouseEvent | KeyboardEvent) => void, opts: { role?: "button" | "link"; label?: string } = {},
): () => void {
  const role = opts.role ?? "button";
  el.setAttribute("role", role);
  el.setAttribute("tabindex", "0");
  if (opts.label !== undefined) el.setAttribute("aria-label", opts.label);
  const click = (e: MouseEvent): void => { onActivate(e); };
  const key = (e: KeyboardEvent): void => {
    if (e.target !== el) return;
    if (e.key !== "Enter" && (role === "link" || e.key !== " ")) return;
    e.preventDefault();
    onActivate(e);
  };
  el.addEventListener("click", click);
  el.addEventListener("keydown", key);
  return () => {
    el.removeEventListener("click", click);
    el.removeEventListener("keydown", key);
    el.removeAttribute("role");
    el.removeAttribute("tabindex");
    if (opts.label !== undefined) el.removeAttribute("aria-label");
  };
}
