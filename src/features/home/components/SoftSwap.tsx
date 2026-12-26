import { Component, createRef, type ReactNode } from 'react';

interface SoftSwapProps {
  /** Names what is shown. It only moves when this changes, not when the same thing says a new word. */
  view: string;
  children: ReactNode;
}

interface Before {
  card: Element | null;
  cardHeight: number;
  boxHeight: number;
  hadKeyboard: boolean;
}

/** The same curve as `--soft`. */
const SOFT = 'cubic-bezier(0.3, 0.6, 0.25, 1)';
const cardIn = (place: Element | null) => place?.querySelector<HTMLElement>('.start') ?? null;

function fadePrevious(ghost: HTMLElement, place: HTMLElement) {
  // It is only paint: nobody can press it, hear it or find it by its name.
  ghost.classList.add('ghost');
  ghost.inert = true;
  for (const part of [ghost, ...ghost.querySelectorAll('*')]) {
    ['role', 'aria-live', 'aria-label', 'data-first'].forEach((name) => part.removeAttribute(name));
    part.classList.remove(...[...part.classList].filter((name) => name.startsWith('do-now')));
  }
  ghost.querySelector('.start-title')?.removeAttribute('id');
  place.append(ghost);
  ghost.animate({ opacity: [1, 0] }, { duration: 120, fill: 'forwards' }).onfinish = () => ghost.remove();
}

/**
 * Lets the start card come, go and change its words softly: the old ones fade, the new ones come up,
 * and what is below makes room. The card itself stays the same one, so the keyboard keeps its button
 * and a screen reader hears the new words. A class, because only a class is asked right before the page
 * changes, and that is when the old picture can be taken.
 */
export class SoftSwap extends Component<SoftSwapProps> {
  box = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(before: SoftSwapProps): Before | null {
    const box = this.box.current;
    if (before.view === this.props.view || !box) return null;
    const card = cardIn(box);
    return {
      card: card && (card.cloneNode(true) as Element),
      cardHeight: card?.offsetHeight ?? 0,
      boxHeight: box.offsetHeight,
      hadKeyboard: box.contains(document.activeElement)
    };
  }

  override componentDidUpdate(_props: SoftSwapProps, _state: unknown, before: Before | null) {
    const box = this.box.current;
    if (!before || !box) return;
    // The button that was pressed may be gone. The keyboard goes on with what stands there now, and
    // when that is nothing, Tab still goes on from here and not from the top of the page.
    if (before.hadKeyboard && !box.contains(document.activeElement)) {
      (box.querySelector<HTMLElement>('[data-first]') ?? box).focus({ preventScroll: true });
    }
    if (!box.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const card = cardIn(box);
    const isSwap = Boolean(card && before.card);
    const ghost = isSwap ? before.card?.querySelector('.start-in') : before.card;
    if (ghost instanceof HTMLElement) {
      fadePrevious(ghost, card ?? box);
    }
    const fresh = isSwap ? card?.querySelector('.start-in:not(.ghost)') : card;
    fresh?.animate({ opacity: [0, 1] }, { duration: 260, delay: 60, easing: 'ease-out', fill: 'backwards' });
    // The card grows with its words. When it comes or goes, it is its place that opens or closes.
    const place = isSwap && card ? card : box;
    const was = isSwap ? before.cardHeight : before.boxHeight;
    const height = [`${was}px`, `${place.offsetHeight}px`];
    place.animate({ height, overflowY: ['clip', 'clip'] }, { duration: 260, easing: SOFT });
  }

  override render() {
    return (
      <div ref={this.box} className="start-place" tabIndex={-1}>
        {this.props.children}
      </div>
    );
  }
}
