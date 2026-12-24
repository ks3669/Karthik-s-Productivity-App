import { describe, expect, it } from 'vitest';
import { placeAmong, wayBack } from './ownOrder';

/** The same as `reorderActiveReminders`: one is taken out and put where the target stood. */
function reorder(order: readonly string[], id: string, target: string | null): string[] {
  if (target === null) return [...order];
  const to = order.indexOf(target);
  const next = order.filter((other) => other !== id);
  next.splice(to, 0, id);
  return next;
}

describe('the way back to an old place', () => {
  it('brings every one back from wherever it was put', () => {
    const before = ['a', 'b', 'c', 'd', 'e'];
    for (const id of before) {
      for (const target of before) {
        const moved = reorder(before, id, target === id ? null : target);
        expect(reorder(moved, id, wayBack(id, before, moved)).join('')).toBe('abcde');
      }
    }
  });

  it('finds the place by the neighbours that are left, also between new ones', () => {
    // `c` was deleted and put back in front. Meanwhile `b` is gone and `x` is new.
    expect(reorder(['c', 'x', 'a', 'd', 'e'], 'c', wayBack('c', ['a', 'b', 'c', 'd', 'e'], ['c', 'x', 'a', 'd', 'e']))).toEqual(
      ['x', 'a', 'c', 'd', 'e']
    );
    // It was the first one, so it goes back in front of the one that came next.
    expect(reorder(['x', 'b', 'a'], 'a', wayBack('a', ['a', 'b'], ['x', 'b', 'a']))).toEqual(['x', 'a', 'b']);
  });

  it('leaves everything where it is when there is nothing to do', () => {
    expect(wayBack('a', ['a', 'b'], ['a', 'b'])).toBeNull();
    expect(wayBack('a', ['a', 'b'], ['b'])).toBeNull();
    expect(wayBack('a', ['a'], ['a'])).toBeNull();
    expect(placeAmong('a', ['a'], ['x', 'y'])).toBe(2);
  });
});
