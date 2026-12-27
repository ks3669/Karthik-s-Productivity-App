import { describe, expect, it } from 'vitest';
import type { DayPart, DayPartId } from './dayParts';
import type { ListedReminder } from './listGroups';
import { fitDay } from './roomForDay';

const part = (id: DayPartId, count: number): DayPart => ({
  id,
  name: id,
  ahead: true,
  items: Array.from({ length: count }, () => ({}) as ListedReminder)
});
const fit = (here: number, afternoon: number, evening: number, anyDay: number, later: number, room: number) => {
  const { open, anyDay: inSight } = fitDay({ here, ahead: [part('afternoon', afternoon), part('evening', evening)], anyDay, later }, room);
  return [[...open].sort().join(' '), inSight];
};

describe('what stands open on the page for reminders', () => {
  it('folds nothing for somebody who has only a few, however small the window is', () => {
    expect(fit(1, 1, 1, 2, 1, 0)).toEqual(['afternoon evening later', 2]);
  });

  it('folds nothing that fits', () => {
    expect(fit(2, 3, 2, 5, 4, 40)).toEqual(['afternoon evening later', 5]);
  });

  it('folds the rest of the day and what comes later when there is a lot, and keeps some without a day in sight', () => {
    expect(fit(5, 4, 2, 19, 29, 14)).toEqual(['', 3]);
  });

  it('opens today before what has no day, and that before what comes later', () => {
    // 18 rows: 16.2 are taken once the afternoon is open, so one more without a day fits.
    expect(fit(3, 3, 3, 10, 12, 18)).toEqual(['afternoon', 4]);
    expect(fit(3, 3, 3, 10, 12, 22)).toEqual(['afternoon evening', 5]);
    expect(fit(3, 3, 3, 10, 12, 28)).toEqual(['afternoon evening', 10]);
    expect(fit(3, 3, 3, 10, 12, 40)).toEqual(['afternoon evening later', 10]);
  });

  it('leaves no hole in the day: behind a part that is folded the next one is folded too', () => {
    expect(fit(3, 9, 2, 4, 9, 16)).toEqual(['', 4]);
  });

  it('folds a single one too when the part before it is folded', () => {
    expect(fit(5, 9, 1, 19, 9, 14)).toEqual(['', 3]);
  });

  it('keeps a part open that has nothing yet, so that its first reminder is seen', () => {
    expect(fit(5, 0, 0, 3, 12, 14)[0]).toBe('afternoon evening');
  });

  it('does not say "2 more", because the two take as much room', () => {
    expect(fit(9, 9, 9, 5, 20, 10)).toEqual(['', 5]);
    expect(fit(9, 9, 9, 6, 20, 10)).toEqual(['', 3]);
  });
});
