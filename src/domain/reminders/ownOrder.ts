/**
 * The order a person gave their reminders by dragging is the order they are saved in. These two
 * find the old place again when something is taken back, also when a neighbour is gone by then.
 */

/** Where `id` belongs among `others`, so that it stands by the neighbours it had in `before`. */
export function placeAmong(id: string, before: readonly string[], others: readonly string[]): number {
  const places = new Map(others.map((other, index) => [other, index]));
  const was = before.indexOf(id);
  for (let i = was - 1; i >= 0; i -= 1) {
    const above = places.get(before[i]);
    if (above !== undefined) return above + 1;
  }
  for (const next of before.slice(was + 1)) {
    const below = places.get(next);
    if (below !== undefined) return below;
  }
  return others.length;
}

/**
 * `reorderActiveReminders(id, target)` puts one where `target` stands. This is the target that
 * brings `id` back to its old place, or null when it is there already.
 */
export function wayBack(id: string, before: readonly string[], now: readonly string[]): string | null {
  if (!now.includes(id) || !before.includes(id)) return null;
  const target = now[placeAmong(id, before, now.filter((other) => other !== id))];
  return target === id ? null : target;
}
