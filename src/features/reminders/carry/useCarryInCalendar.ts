import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import { forgetPlanned, plannedJustNow } from '../../../core/bridge/plannedDay';
import type { PutDown } from '../../../domain/reminders/putDown';
import type { ReminderItem } from '../../../domain/reminders/types';
import { turnOf } from '../components/calendarModel';
import { placeOnDay, type CalendarNow, type CalendarPlace, type Held } from './calendarPlace';
import { useCarry, type Hand, type InHand } from './useCarry';
import './calendarCarry.css';

/** What the calendar has to draw while something is carried in it, and right after that. */
export interface CalendarCarry {
  inHand: InHand<CalendarPlace> | null;
  held: Held | null;
  /** The side of the calendar the hand is held at: the left one (-1), the right one (1), or none. */
  side: -1 | 0 | 1;
  /** The turn that was put down last. It is shown also where there is little room. */
  landed: { turn: string; isLit: boolean } | null;
}

/** What the page does about it, the same as for the list. */
export interface CalendarCarrying {
  /** Something is in the hand now, so whatever is open closes. */
  onLift: () => void;
  onPutDown: (id: string, becomes: PutDown, beside: { above: string | null; below: string | null }) => void;
  say: (words: string) => void;
}

interface CalendarCarryOptions extends CalendarNow {
  /** Left out where nothing can be moved. */
  carrying?: CalendarCarrying;
  /** Shows the next week or month, or the one before. */
  onTurn: (way: -1 | 1) => void;
  /** One that somebody looks for, on its day. It gets the same light as one that has landed. */
  found?: { id: string; day: string } | null;
}

/** So near to a side the calendar turns. A finger is not as exact as a mouse. */
const SIDE_PX = { mouse: 14, finger: 20 };
/** Picked up near a side already, it has to go a little further out. Nobody meant the side yet. */
const OUT_PX = 16;
/** It turns after a short rest there. After that somebody has to see first where they are now. */
const TURN_MS = 650;
const TURN_AGAIN_MS = 1250;
/** So long what nobody saw landing has a light. */
const LIT_MS = 3000;

/** Which reminder is in the hand, and the day it was taken from. It is the way back from `turnOf`. */
function readTurn(id: string, reminders: readonly ReminderItem[]) {
  const cut = id.lastIndexOf('@');
  const reminder = reminders.find((one) => one.id === id.slice(0, cut));
  return reminder ? { reminder, day: id.slice(cut + 1) || null } : null;
}

const far = (part: Element, { x, y }: Hand) => {
  const { left, right, top, bottom } = part.getBoundingClientRect();
  return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
};
const idIn = (part: Element) => part.querySelector<HTMLElement>('[data-reminder-id]')?.dataset.reminderId;

/** The others that can be seen in one place, and how many of them the hand has passed. */
function linesAt(place: Element, { x, y }: Hand, carried: string): { ids: string[]; at: number } {
  const lines = [...place.querySelectorAll<HTMLElement>('.cal-items > li:not(.cal-gap, .cal-held)')].filter((line) => {
    const id = idIn(line);
    return id && id !== carried;
  });
  const isPassed = (line: HTMLElement) => {
    // Where it belongs and not where it is painted, because it may still slide there.
    const from = line.offsetParent?.getBoundingClientRect();
    const [left, top] = [(from?.left ?? 0) + line.offsetLeft, (from?.top ?? 0) + line.offsetTop];
    if (place.matches('.cal-day')) return y > top + line.offsetHeight / 2;
    // Under "Any day" they stand next to each other, line after line.
    return y > top + line.offsetHeight || (y > top && x > left + line.offsetWidth / 2);
  };
  const next = lines.findIndex((line) => !isPassed(line));
  return { ids: lines.map((line) => idIn(line)!), at: next < 0 ? lines.length : next };
}

/**
 * Carrying in the calendar: to another day of the week or the month, or to "Any day". What a day makes of it
 * is decided in `putOnDay`, and whoever draws the calendar shows `place.items` on that day, with a gap for
 * the one in the hand.
 */
export function useCarryInCalendar(
  calendar: RefObject<HTMLElement | null>,
  { reminders, ownOrder, now, carrying, onTurn, found = null }: CalendarCarryOptions
): CalendarCarry {
  /** The place under the hand. Above the days it is "Any day", and everywhere else the nearest day. */
  const placeUnder = (hand: Hand): HTMLElement | null => {
    const shell = calendar.current;
    const days = shell?.querySelector('.cal-in');
    const stage = shell?.closest('.ws-stage-body')?.getBoundingClientRect();
    if (!shell || !days || (stage && (hand.x < stage.left || hand.x > stage.right))) return null;
    // The card of one day beside or below them is no place to put something down.
    const card = shell.querySelector('.cal-card');
    if (card && far(card, hand) === 0) return null;
    if (hand.y < days.getBoundingClientRect().top - 4) return shell.querySelector<HTMLElement>('.cal-any');
    const all = [...days.querySelectorAll<HTMLElement>('.cal-day')].map((day) => ({ day, way: far(day, hand) }));
    return all.reduce((nearest, one) => (one.way < nearest.way ? one : nearest)).day;
  };

  const [held, setHeld] = useState<Held | null>(null);
  // What got its day in a note a moment ago has landed here as well.
  const [landed, setLanded] = useState<CalendarCarry['landed']>(() => {
    const planned = plannedJustNow();
    return planned && { turn: `${planned.id}@${planned.day}`, isLit: true };
  });
  useEffect(forgetPlanned, []);
  const [lastFound, setLastFound] = useState<typeof found>(null);
  if (found !== lastFound) {
    setLastFound(found);
    if (found) setLanded({ turn: `${found.id}@${found.day}`, isLit: true });
  }
  const [side, setSide] = useState<CalendarCarry['side']>(0);
  /** Where the hand has pressed, the side it is at, and when that turns the calendar. */
  const turn = useRef({ from: 0, side: 0, at: 0 });
  useEffect(() => {
    const shell = calendar.current;
    const press = ({ clientX }: PointerEvent) => { turn.current = { from: clientX, side: 0, at: 0 }; };
    shell?.addEventListener('pointerdown', press);
    return () => shell?.removeEventListener('pointerdown', press);
  }, [calendar]);
  /** Held at a side, the calendar turns, and again and again until the hand goes away from there. */
  const turnAtSide = ({ x, isFinger }: Hand, day: HTMLElement | null) => {
    const days = day?.closest('.cal-in')?.getBoundingClientRect();
    const near = SIDE_PX[isFinger ? 'finger' : 'mouse'];
    const { from } = turn.current;
    const isLeft = days && x < Math.min(days.left + near, from - OUT_PX);
    const isRight = days && x > Math.max(days.right - near, from + OUT_PX);
    const next = isLeft ? -1 : isRight ? 1 : 0;
    const time = performance.now();
    if (next !== turn.current.side) {
      turn.current = { from, side: next, at: time + TURN_MS };
      setSide(next);
    } else if (next !== 0 && time >= turn.current.at) {
      turn.current.at = time + TURN_AGAIN_MS;
      onTurn(next);
    }
  };

  /** The hand is asked for on every frame, and to work out a day takes too long for that. */
  const last = useRef<{ asked: unknown[]; place: CalendarPlace } | null>(null);
  const placeAmong = (id: string, part: HTMLElement, lines: { ids: string[]; at: number }): CalendarPlace | null => {
    const asked = [reminders, ownOrder, id, part.dataset.day, lines.at, ...lines.ids];
    if (last.current?.asked.length === asked.length && last.current.asked.every((one, index) => one === asked[index])) {
      return last.current.place;
    }
    const was = readTurn(id, reminders);
    if (!was) return null;
    const place = placeOnDay(was, part.dataset.day ?? null, lines, { reminders, ownOrder, now });
    last.current = { asked, place };
    return place;
  };

  const inHand = useCarry<CalendarPlace>(calendar, {
    pick(on) {
      const entry = carrying ? on.closest<HTMLElement>('.cal-ev') : null;
      const part = entry?.closest<HTMLElement>('.cal-any, .cal-day');
      const words = entry?.querySelector<HTMLElement>('.cal-title');
      const reminder = entry && reminders.find((one) => one.id === idIn(entry));
      if (!part || !words || !reminder) return null;
      const id = turnOf({ reminder, day: part.dataset.day ?? null });
      const lines = [...part.querySelectorAll('.cal-items > li')].map(idIn);
      const at = lines.indexOf(reminder.id);
      const ids = lines.filter((one): one is string => Boolean(one) && one !== reminder.id);
      const place = placeAmong(id, part, { ids, at });
      const item = place?.items.find((one) => one.reminder.id === reminder.id);
      if (!place || !item) return null;
      setHeld({ item, at, slot: [...calendar.current!.querySelectorAll('.cal-day')].indexOf(part) });
      return { id, words, place };
    },
    placeAt(hand, id) {
      const part = placeUnder(hand);
      turnAtSide(hand, part);
      const was = readTurn(id, reminders);
      return part && was && placeAmong(id, part, linesAt(part, hand, was.reminder.id));
    },
    putDown(_, { id, day, becomes, above, below }) {
      const reminder = reminders.find((one) => one.id === id);
      if (!reminder || !becomes) return;
      carrying?.onPutDown(id, becomes, { above, below });
      setLanded({ turn: turnOf({ reminder, day }), isLit: false });
    },
    wordsOf(_, { id, day }) {
      const part = [...(calendar.current?.querySelectorAll<HTMLElement>('.cal-any, .cal-day') ?? [])].find(
        ({ dataset }) => (dataset.day ?? null) === day
      );
      const entry = [...(part?.querySelectorAll('.cal-items > li') ?? [])].find((line) => idIn(line) === id);
      return entry?.querySelector<HTMLElement>('.cal-title') ?? null;
    },
    show: () => setLanded((it) => it && { ...it, isLit: true }),
    say: (words) => carrying?.say(words)
  });

  const isCarrying = inHand !== null;
  const lift = useEffectEvent(() => carrying?.onLift());
  useEffect(() => {
    if (isCarrying) lift();
    else setSide(0);
    // Only once each time, and not again when the calendar is drawn anew.
  }, [isCarrying]);

  useEffect(() => {
    if (!landed?.isLit) return;
    const timer = window.setTimeout(() => setLanded({ ...landed, isLit: false }), LIT_MS);
    return () => window.clearTimeout(timer);
  }, [landed]);

  return { inHand, held: inHand && held, side, landed };
}
