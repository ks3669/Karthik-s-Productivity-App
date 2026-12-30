import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';
import { bringTitle, growOut, shrinkBack, still, takeTitleBack } from './grow';
import {
  closeLeaf, leafIsGone, nameLeaf, originOf, useDrawnLeaves, useLeafNames, useLeaves, type Leaf, type LeafKind
} from './leaves';
import { coverPage, takeKeyboard } from './useFocusTrap';
import './leaf.css';

/** Said until the leaf has told its own name. */
const FIRST_NAMES: Record<LeafKind, string> = { today: 'Today', day: 'Day', reminder: 'Reminder', note: 'Note', start: 'Start' };

/** So long after it opened a second press still belongs to the first one. */
const DOUBLE_MS = 450;

interface Place {
  leaf: Leaf;
  body: HTMLElement;
  ends: HTMLElement;
  /** When it opened. What comes much later, because it had to be loaded first, does not travel any more. */
  since: number;
}
const places = new Map<string, Place>();
const listeners = new Set<() => void>();
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const setPlace = (key: string, place: Place | null) => {
  if (place) places.set(key, place);
  else places.delete(key);
  listeners.forEach((listener) => listener());
};

/** The words in what was pressed that say the same as the title of what opens. */
const wordsIn = (part: HTMLElement | null) =>
  part?.querySelector<HTMLElement>('[data-leaf-words], .row-title, .cal-ev-words') ?? part;
const titleIn = (body: HTMLElement) => body.querySelector<HTMLElement>('[data-leaf-title]');

/**
 * The room for everything that lies open on a page. It draws the sheet, the way back and the place for the words at
 * once, also while the words themselves are still being loaded. `InLeaf` puts them in.
 */
export function LeafPlaces({ page, hasCards = false }: {
  page: string;
  /** There is room to see the page behind, so it is a card and not a page of its own. */
  hasCards?: boolean;
}) {
  const stack = useLeaves();
  const drawn = useDrawnLeaves();
  const names = useLeafNames();
  const sheets = drawn.filter(({ kind }) => kind !== 'start');
  const top = stack.filter(({ kind }) => kind !== 'start').at(-1);

  useLayoutEffect(() => {
    coverPage(Boolean(top));
    return () => coverPage(false);
  }, [top, drawn]);

  useEffect(() => {
    if (!top) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const body = places.get(top.key)?.body;
      const at = document.activeElement;
      // What is open in it, like the choice of a day, and a field somebody writes in hear it first.
      const isWriting = at instanceof HTMLElement && at.matches('input:not([type=checkbox]), textarea, select, [contenteditable=true]');
      if (isWriting || body?.querySelector('[aria-expanded="true"], .unfold.is-on') || document.querySelector('[aria-modal="true"], dialog[open]')) return;
      closeLeaf();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [top]);

  return (
    <div className="leaves" data-cards={hasCards || undefined}>
      {sheets.map((leaf, at) => {
        const below = sheets[at - 1];
        return (
          <Sheet
            key={leaf.key}
            leaf={leaf}
            isTop={leaf === top || leaf.key === top?.key}
            isLeaving={!stack.some(({ key }) => key === leaf.key)}
            name={names[leaf.key] ?? FIRST_NAMES[leaf.kind]}
            back={below ? names[below.key] ?? FIRST_NAMES[below.kind] : names.page ?? page}
          />
        );
      })}
    </div>
  );
}

function Sheet({ leaf, isTop, isLeaving, name, back }: { leaf: Leaf; isTop: boolean; isLeaving: boolean; name: string; back: string }) {
  const { key, kind } = leaf;
  const whole = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLElement>(null);
  const skin = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const ends = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const since = useRef(0);

  useLayoutEffect(() => {
    since.current = performance.now();
    setPlace(key, { leaf, body: body.current!, ends: ends.current!, since: performance.now() });
    return () => setPlace(key, null);
    // One key is always the same leaf.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useGrowing(leaf, isLeaving, whole, () => ({
    box: box.current!, skin: skin.current!, shade: shade.current, bar: bar.current!, body: body.current!
  }));

  return (
    <div
      ref={whole}
      className={`leaf-place${isTop ? ' is-top' : ''}`}
      data-kind={kind}
      inert={isLeaving}
      // The second press of a double click was meant for what this came from.
      onClickCapture={(event) => {
        if (event.detail > 1 && performance.now() - since.current < DOUBLE_MS) event.stopPropagation();
      }}
    >
      <div ref={shade} className="leaf-shade" onClick={closeLeaf} />
      <section ref={box} className="leaf" aria-label={name} tabIndex={-1}>
        <div ref={skin} className="leaf-skin" />
        <header ref={bar} className="leaf-bar">
          <button type="button" className="btn btn-ghost page-back leaf-back" aria-label={`Back to ${back}`} onClick={closeLeaf}>
            <ChevronLeft size={16} aria-hidden="true" />
            <span>{back}</span>
          </button>
          <div ref={ends} className="leaf-ends" />
        </header>
        <div ref={body} className="leaf-body" />
      </section>
    </div>
  );
}

interface SheetParts {
  /** Has the keyboard first, so that its name is read out. */
  box: HTMLElement;
  skin: HTMLElement;
  shade?: HTMLElement | null;
  bar: HTMLElement;
  body: HTMLElement;
}

/** Lets a sheet grow out of what was pressed when it opens, and shrink back into it when it closes. */
export function useGrowing(leaf: Leaf, isLeaving: boolean, whole: RefObject<HTMLElement | null>, parts: () => SheetParts) {
  const { key } = leaf;
  useLayoutEffect(() => {
    const { box, bar, body, skin, shade } = parts();
    if (!isLeaving) {
      // Somebody may want it back while it still shrinks.
      for (const move of whole.current!.getAnimations?.({ subtree: true }) ?? []) move.cancel();
      growOut({ skin, shade, parts: [bar] }, originOf(leaf));
      if (!box.contains(document.activeElement)) box.focus({ preventScroll: true });
      return;
    }
    const origin = originOf(leaf);
    giveKeyboard(whole.current!, origin);
    if (still()) return leafIsGone(key);
    let isWanted = false;
    const fading = takeTitleBack(body, titleIn(body), wordsIn(origin));
    void shrinkBack({ skin, shade, parts: [bar, ...fading] }, origin).then(() => {
      if (!isWanted) leafIsGone(key);
    });
    return () => {
      isWanted = true;
    };
    // One key is always the same leaf, and its parts stay the same as long as it is there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, isLeaving]);
}

/** Back to what it was opened from, unless somebody has the keyboard elsewhere by now, like on a button of the menu. */
function giveKeyboard(whole: HTMLElement, origin: HTMLElement | null) {
  const at = document.activeElement;
  if (at && at !== document.body && !whole.contains(at)) return;
  const part = origin && (origin.matches('button, a, [tabindex]') ? origin : origin.querySelector<HTMLElement>('[role="button"], button, a'));
  if (part) takeKeyboard(part);
}

interface InLeafProps {
  /** The key of the leaf, see `leafKey`. */
  at: string;
  /** What the leaf above calls it on its way back. */
  name: string;
  /** On the right in its top line: the arrow to the full page, and a menu. */
  ends?: ReactNode;
  children: ReactNode;
}

/** Puts words into an open leaf. The part of the app that has the data draws them, wherever it stands. */
export function InLeaf({ at, name, ends, children }: InLeafProps) {
  const place = useSyncExternalStore(listen, () => places.get(at));
  useLayoutEffect(() => nameLeaf(at, name), [at, name]);
  useLayoutEffect(() => {
    if (!place) return;
    const isFresh = performance.now() - place.since < 160;
    bringTitle(place.body, titleIn(place.body), isFresh ? wordsIn(originOf(place.leaf)) : null);
  }, [place]);
  if (!place) return null;
  return (
    <>
      {createPortal(children, place.body)}
      {ends && createPortal(ends, place.ends)}
    </>
  );
}
