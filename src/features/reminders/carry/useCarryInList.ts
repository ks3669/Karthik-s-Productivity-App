import { useEffect, useEffectEvent, useMemo, type RefObject } from 'react';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import { parseTimeMinutes } from '../../../domain/reminders/overdue';
import { putDown, type PlaceGroup, type PutDown } from '../../../domain/reminders/putDown';
import { useCarry, type CarryPlace, type Hand, type InHand } from './useCarry';

/** Between which two rows of which group something would land. */
export interface ListPlace extends CarryPlace {
  group: PlaceGroup;
  /** The row above, or null at the top of the group. The gap is drawn right behind it. */
  above: string | null;
  below: string | null;
  /** What it is once it stands here. Null when it cannot. */
  becomes: PutDown | null;
}

export type InListHand = InHand<ListPlace> | null;

interface ListCarryOptions {
  /** Everything that stands in the list. */
  items: readonly ListedReminder[];
  now: Date;
  /** Something is in the hand now, so whatever is open closes. */
  onLift: () => void;
  onPutDown: (id: string, becomes: PutDown, beside: { above: string | null; below: string | null }) => void;
  show: (id: string) => void;
  say: (words: string) => void;
}

/** A heading or a row. Only a heading has a `group`, only a row has an `id`. */
interface Line {
  group?: PlaceGroup;
  id: string | null;
  /** Its middle in the window. */
  middle: number;
}

/**
 * Here a row is not picked up. On a phone the day and the category take up most of the room around the
 * title, and a finger that rests on them does not want to press them.
 */
const FOR_PRESSING = { mouse: 'input, button, a, .menu', finger: 'input, a, .row-more' };

/** The lines of one list from top to bottom, without what is in the hand. */
function linesOf(list: Element, carried?: string): Line[] {
  const { top } = list.getBoundingClientRect();
  return [...list.children].flatMap((part) => {
    if (!(part instanceof HTMLElement) || part.matches('.ghost')) return [];
    const { group, reminderId: id = null } = part.dataset;
    if ((!group && !id) || (carried && id === carried)) return [];
    // Where it belongs and not where it is painted, because it may still slide there.
    return [{ group: group as PlaceGroup | undefined, id, middle: top + part.offsetTop + part.offsetHeight / 2 }];
  });
}

/**
 * Carrying in the list: to another place, another group by day, another part of today or another
 * category. The groups are found by the `data-group` of their headings. What a place means is decided
 * in `putDown`, and whoever draws the list puts the gap behind `place.above`.
 */
export function useCarryInList(
  page: RefObject<HTMLElement | null>,
  { items, now, onLift, onPutDown, show, say }: ListCarryOptions
): InListHand {
  const listed = useMemo(() => new Map(items.map((item) => [item.reminder.id, item])), [items]);
  const get = (id: string | null) => (id && listed.get(id)) || null;
  /** The right page can be empty. Then the left one is all there is. */
  const lists = () => [...(page.current?.children ?? [])].filter((part) => part.matches('.rows:not(:empty)'));

  /** What it means to stand in front of the line with this number. Nothing stands in front of the first heading. */
  const placeIn = (lines: Line[], index: number, was: ListedReminder): ListPlace | null => {
    const heading = lines.slice(0, index).reduce((last, { group }, at) => (group ? at : last), -1);
    const group = lines[heading]?.group;
    if (!group) return null;
    const above = lines[index - 1]?.id ?? null;
    const below = lines[index]?.id ?? null;
    const becomes = putDown(was, { group, above: get(above), below: get(below) }, now);
    if ('refuses' in becomes) return { key: group, group, above, below, becomes: null, refuses: becomes.refuses };
    const { key, words, change } = becomes;
    if (key) return { key: `${group}|${above}`, group, above, below, becomes, words };

    // Here the clock decides, so wherever the hand is in this group, the gap is where its time puts it.
    const minutes = parseTimeMinutes(change.schedule?.time) ?? was.minutes ?? 0;
    const next = lines.findIndex(({ id }, at) => at > heading && !(id && (get(id)?.minutes ?? 0) <= minutes));
    return { key: group, group, above: lines[(next < 0 ? lines.length : next) - 1]?.id ?? null, below: null, becomes, words };
  };

  /** On two pages side by side only the lines of the one the hand is on, otherwise all of them. */
  const linesAt = (hand: Hand, carried: string) => {
    const all = lists();
    const [left, right] = all.map((list) => list.getBoundingClientRect());
    const isSideBySide = left && right && right.left >= left.right;
    const isOn = (index: number) => !isSideBySide || (hand.x > (left.right + right.left) / 2 ? 1 : 0) === index;
    return all.flatMap((list, index) => (isOn(index) ? linesOf(list, carried) : []));
  };

  const wordsOf = (id: string) =>
    lists()
      .flatMap((list) => [...list.children])
      .find((row) => row.getAttribute('data-reminder-id') === id)
      ?.querySelector<HTMLElement>('.row-title') ?? null;

  const inHand = useCarry<ListPlace>(page, {
    pick(on, by) {
      const row = on.closest<HTMLElement>('.rows > .is-movable');
      const id = row?.dataset.reminderId;
      const was = get(id ?? null);
      const words = row?.querySelector<HTMLElement>('.row-title');
      if (!id || !was || !words || !row?.parentElement) return null;
      if (by === 'key' ? on !== words : !on.closest('.row-line') || on.closest(FOR_PRESSING[by])) return null;
      const lines = linesOf(row.parentElement);
      const index = lines.findIndex((line) => line.id === id);
      const place = placeIn(lines.filter((line) => line.id !== id), index, was);
      return place && { id, words, kind: was.reminder.category ?? undefined, place };
    },
    placeAt(hand, id) {
      const was = get(id);
      const stage = page.current?.closest('.ws-stage-body')?.getBoundingClientRect();
      if (!was || (stage && (hand.x < stage.left || hand.x > stage.right))) return null;
      const lines = linesAt(hand, id);
      const next = lines.findIndex((line) => line.middle > hand.y);
      return placeIn(lines, next < 0 ? lines.length : Math.max(next, 1), was);
    },
    placeBeside(from, way, id) {
      const was = get(id);
      const lines = lists().flatMap((list) => linesOf(list, id));
      const start = lines.findIndex((line) => (from.above ? line.id === from.above : line.group === from.group)) + 1;
      for (let index = start + way; was && index > 0 && index <= lines.length; index += way) {
        const place = placeIn(lines, index, was);
        if (place && place.key !== from.key && !place.refuses) return place;
      }
      return null;
    },
    putDown: (id, { becomes, above, below }) => becomes && onPutDown(id, becomes, { above, below }),
    wordsOf,
    show,
    say
  });

  const isCarrying = inHand !== null;
  const lift = useEffectEvent(onLift);
  useEffect(() => {
    if (isCarrying) lift();
    // Only once each time, and not again when the page is drawn anew.
  }, [isCarrying]);

  return inHand;
}
