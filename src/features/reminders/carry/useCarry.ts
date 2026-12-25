import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { liftOff, type Capsule, type Hand } from './capsule';
import './carry.css';

export type { Hand } from './capsule';

/** A place where something can be put down. Add to it whatever `putDown` has to know. */
export interface CarryPlace {
  /** Two places with the same key are the same one. As long as it stays the same nothing is drawn again. */
  key: string;
  /** What the thing would become here: "Friday", "Finance", "6 PM". Leave it out when only its order changes. */
  words?: string;
  /** Nothing can be put here, and this says why. The capsule is pale, and letting go takes the thing back. */
  refuses?: string;
  /** For a narrow place, such as a day of the week: the capsule is small and no wider than this. */
  room?: number;
}

/** What is picked up. */
export interface Thing<Place extends CarryPlace> {
  id: string;
  /** Its words on the page. The capsule lifts off from them. */
  words: HTMLElement;
  /** The colour of the dot, as in `data-kind`. */
  kind?: string;
  /** Where it stands now. To let go there changes nothing. */
  place: Place;
}

export interface CarryRules<Place extends CarryPlace> {
  /**
   * What is picked up when somebody presses `on`, or null when nothing is. With a mouse, say no to buttons
   * and fields: they are for pressing. A finger rests first, so there only few have to be left out. By
   * `key` it is the part of the page that has the keyboard.
   */
  pick: (on: Element, by: 'mouse' | 'finger' | 'key') => Thing<Place> | null;
  /**
   * Where it would land now, or null when letting go here takes it back. This is asked on every frame,
   * also while the hand rests. So a place at an edge can count the time there and turn the page.
   */
  placeAt: (hand: Hand, id: string) => Place | null;
  /** For Alt and an arrow key: the next place up (-1) or down (1), or null at the end. */
  placeBeside?: (from: Place, way: -1 | 1, id: string) => Place | null;
  /** Do it, and say it with "Undo". It is only asked for another place, and only when that takes the thing. */
  putDown: (id: string, place: Place) => void;
  /** The words of the thing where it stands now. The capsule sinks into them. */
  wordsOf: (id: string, place: Place) => HTMLElement | null;
  /** It was put down where nobody saw it land. Light it up. */
  show: (id: string) => void;
  say: (words: string) => void;
}

/** What to draw while something is in the hand. `place` is null where it cannot be put down. */
export interface InHand<Place extends CarryPlace> {
  id: string;
  place: Place | null;
}

/** A mouse has to pull a little, or every press would lift something. */
const PULL_PX = 5;
/** A finger has to rest. One that moves before that wants to scroll. */
const REST_MS = 380;
const REST_PX = 10;
/** Lifting can move the page a little. So the thing stays where it is until the hand really goes somewhere. */
const STIR_PX = 4;
/** Near the top and the bottom edge the page scrolls, faster the closer the hand is. */
const EDGE_PX = 56;
const FASTEST_PX_PER_MS = 0.72;
/** So long after letting go a press still belongs to the carry. */
const PRESS_MS = 60;

const still = (event: Event) => event.cancelable && event.preventDefault();

/**
 * A mouse takes the keyboard out of the field somebody writes in, and with that the words are kept. A
 * finger does not. So this does it, before the field is gone together with what is lifted.
 */
const endWriting = () => {
  const field = document.activeElement;
  if (field instanceof HTMLElement && field.matches('input, textarea, [contenteditable]')) flushSync(() => field.blur());
};

/**
 * Picking something up, carrying it and putting it down, with a mouse, a finger or Alt and the arrow
 * keys. Everything inside `root` can be picked up that the `rules` say yes to.
 *
 * The hook knows the hand and the capsule. What can be picked up, where it can land and what that means
 * is in the rules, and whoever uses the hook draws the gap where `place` is and hides the thing itself.
 * Nothing changes before somebody lets go. Escape takes it back, and so does everything unexpected.
 */
export function useCarry<Place extends CarryPlace>(
  root: RefObject<HTMLElement | null>,
  rules: CarryRules<Place>
): InHand<Place> | null {
  const [inHand, setInHand] = useState<InHand<Place> | null>(null);
  const latest = useRef(rules);
  useLayoutEffect(() => {
    latest.current = rules;
  });

  useEffect(() => {
    const page = root.current;
    if (!page) return;
    const scroller = page.closest<HTMLElement>('.ws-stage-body');
    /** Pressed, but not lifted yet. */
    let press: { thing: Thing<Place>; on: Element; from: Hand; pointer: number; timer: number } | null = null;
    let carry: {
      thing: Thing<Place>;
      capsule: Capsule;
      place: Place | null;
      from: Hand;
      isStirred: boolean;
      /** Takes the press that ends the carry. */
      lastPress: AbortController;
    } | null = null;
    let hand: Hand = { x: 0, y: 0, isFinger: false };
    let frame = 0;
    /** Listens to the whole window from the press to the end. */
    let watch = new AbortController();

    const letGoOfPress = () => {
      window.clearTimeout(press?.timer);
      press = null;
      if (!carry) watch.abort();
    };
    const ownPress = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    const follow = () => {
      if (!carry) return;
      const { thing, capsule, from } = carry;
      carry.isStirred ||= Math.hypot(hand.x - from.x, hand.y - from.y) > STIR_PX;
      const place = carry.isStirred ? latest.current.placeAt(hand, thing.id) : thing.place;
      if (place?.key !== carry.place?.key) {
        carry.place = place;
        setInHand({ id: thing.id, place });
        const isHome = place?.key === thing.place.key;
        capsule.say((!isHome && place?.words) || '', { isRefused: !place || Boolean(place.refuses), room: place?.room });
      }
      capsule.follow(hand);
    };
    const scrollAtEdge = (ms: number) => {
      const view = scroller?.getBoundingClientRect();
      if (!carry || !scroller || !view) return;
      const above = view.top + EDGE_PX - hand.y;
      const below = hand.y - (view.bottom - EDGE_PX);
      const near = above > 0 ? -above : Math.max(0, below);
      if (!near) return;
      const was = scroller.scrollTop;
      scroller.scrollTop += Math.max(-1, Math.min(1, near / 60)) * FASTEST_PX_PER_MS * Math.min(ms, 50);
      if (scroller.scrollTop !== was) carry.isStirred = true;
    };
    const loop = (last: number) => (now: number) => {
      scrollAtEdge(now - last);
      follow();
      if (carry) frame = requestAnimationFrame(loop(now));
    };

    const lift = () => {
      if (!press) return;
      const { thing, on, pointer } = press;
      letGoOfPress();
      endWriting();
      if (!thing.words.isConnected) return;
      watch.abort();
      watch = new AbortController();
      const { signal } = watch;
      const mine = (run: (event: PointerEvent) => void) => (event: PointerEvent) => event.pointerId === pointer && run(event);
      window.addEventListener('pointermove', mine(({ clientX: x, clientY: y }) => { hand = { ...hand, x, y }; }), { signal });
      window.addEventListener('pointerup', mine(({ clientX: x, clientY: y }) => {
        hand = { ...hand, x, y };
        follow();
        end(true);
      }), { signal });
      window.addEventListener('pointercancel', mine(() => end(false)), { signal });
      window.addEventListener('blur', () => end(false), { signal });
      window.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        ownPress(event);
        end(false);
      }, { signal, capture: true });
      // Asked of what the finger is on as well, because that can be drawn anew and leave the page meanwhile.
      on.addEventListener('touchmove', still, { signal, passive: false });
      // The press that ends the carry must not open what lies below the hand.
      // With a function of its own, because a window does not take the same one twice.
      const lastPress = new AbortController();
      window.addEventListener('click', (event) => ownPress(event), { signal: lastPress.signal, capture: true });

      window.getSelection()?.removeAllRanges();
      document.body.classList.add('is-carrying');
      if (hand.isFinger) navigator.vibrate?.(8);
      carry = { thing, place: thing.place, from: hand, isStirred: false, lastPress, capsule: liftOff(thing.words, thing.kind, hand) };
      // In a narrow place it is small from the start.
      carry.capsule.say('', { room: thing.place.room });
      flushSync(() => setInHand({ id: thing.id, place: thing.place }));
      frame = requestAnimationFrame(loop(performance.now()));
    };

    /** Ends the carry without drawing anything. */
    const finish = () => {
      const was = carry;
      if (!was) return null;
      carry = null;
      watch.abort();
      cancelAnimationFrame(frame);
      document.body.classList.remove('is-carrying');
      // The press that ends the carry follows at once, and never begins anew. A new press does, with the hand or a key.
      // That one counts, also when the page is too busy to end the wait in time.
      const { lastPress } = was;
      const letNextThrough = () => lastPress.abort();
      for (const begins of ['pointerdown', 'keydown']) window.addEventListener(begins, letNextThrough, { signal: lastPress.signal, capture: true });
      window.setTimeout(letNextThrough, PRESS_MS);
      return was;
    };
    const end = (isPutDown: boolean) => {
      const was = finish();
      if (!was) return;
      const { thing, place, capsule } = was;
      const lands = isPutDown && place && !place.refuses && place.key !== thing.place.key ? place : null;
      const { putDown, say, show, wordsOf } = latest.current;
      flushSync(() => {
        setInHand(null);
        if (lands) putDown(thing.id, lands);
        else if (isPutDown && place?.refuses) say(place.refuses);
      });
      const isSeen = capsule.sinkInto(wordsOf(thing.id, lands ?? thing.place), scroller?.getBoundingClientRect());
      if (!isSeen && lands) show(thing.id);
    };

    const down = (event: PointerEvent) => {
      if (event.button || event.ctrlKey || !event.isPrimary || carry || !(event.target instanceof Element)) return;
      letGoOfPress();
      const isFinger = event.pointerType !== 'mouse';
      const thing = latest.current.pick(event.target, isFinger ? 'finger' : 'mouse');
      if (!thing) return;
      const pointer = event.pointerId;
      hand = { x: event.clientX, y: event.clientY, isFinger };
      press = { thing, on: event.target, pointer, from: hand, timer: hand.isFinger ? window.setTimeout(lift, REST_MS) : 0 };
      watch = new AbortController();
      const { signal } = watch;
      window.addEventListener('pointermove', (move) => {
        if (!press || move.pointerId !== pointer) return;
        const far = Math.hypot(move.clientX - press.from.x, move.clientY - press.from.y);
        if (hand.isFinger) {
          if (far > REST_PX) letGoOfPress();
        } else if (far > PULL_PX) {
          hand = { ...hand, x: move.clientX, y: move.clientY };
          lift();
        }
      }, { signal });
      for (const over of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(over, letGoOfPress, { signal });
    };
    /** While something is in the hand a finger does not scroll. */
    const keepPage = (event: Event) => carry && still(event);
    /** A long press must not open a menu, and a mouse that pulls must not drag words out of the page. */
    const keepMenu = (event: Event) => (carry || (press && hand.isFinger)) && still(event);
    const keepWords = (event: Event) => (carry || press) && still(event);

    const byKey = (event: KeyboardEvent) => {
      const way = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : null;
      const { pick, placeBeside, putDown, wordsOf } = latest.current;
      if (!way || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || carry || !placeBeside) return;
      const thing = event.target instanceof Element ? pick(event.target, 'key') : null;
      if (!thing) return;
      event.preventDefault();
      // Lifted for one moment, because only then the empty groups are there too.
      flushSync(() => setInHand({ id: thing.id, place: thing.place }));
      const place = placeBeside(thing.place, way, thing.id);
      flushSync(() => {
        setInHand(null);
        if (place) putDown(thing.id, place);
      });
      wordsOf(thing.id, place ?? thing.place)?.focus();
    };

    page.addEventListener('pointerdown', down);
    page.addEventListener('keydown', byKey);
    // These have to be there before a finger comes down. A browser does not ask later ones.
    page.addEventListener('touchmove', keepPage, { passive: false });
    page.addEventListener('contextmenu', keepMenu);
    page.addEventListener('dragstart', keepWords);
    return () => {
      page.removeEventListener('pointerdown', down);
      page.removeEventListener('keydown', byKey);
      page.removeEventListener('touchmove', keepPage);
      page.removeEventListener('contextmenu', keepMenu);
      page.removeEventListener('dragstart', keepWords);
      letGoOfPress();
      finish()?.capsule.remove();
    };
  }, [root]);

  return inHand;
}
