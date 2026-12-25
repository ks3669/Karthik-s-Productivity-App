/** Where the mouse or the finger is, in the window. */
export interface Hand {
  x: number;
  y: number;
  isFinger: boolean;
}

/** The same curve as `--soft`. */
const SOFT = 'cubic-bezier(0.3, 0.6, 0.25, 1)';
/** From the edge of the capsule to its words: the padding, the dot and the gap behind it. */
const BEFORE_WORDS = 29;
/** A finger would cover the capsule, so there it floats above it. */
const ABOVE_FINGER = 34;
const WIDEST = 360;
/** With what it would become behind its words it may be a little wider. */
const WIDEST_WITH_NEWS = 420;

const isStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;

/**
 * What lies in the hand: the words of a thing as a small round capsule, which also says what the thing
 * would become where it is let go. It is only paint, so nobody can press it or hear it. It is made here
 * and not by React, because it follows the hand on every frame and lives a little longer than the carry.
 */
export function liftOff(words: HTMLElement, kind: string | undefined, hand: Hand) {
  const box = document.createElement('div');
  const dot = document.createElement('i');
  const title = document.createElement('span');
  const news = document.createElement('small');
  box.className = 'carry';
  box.setAttribute('aria-hidden', 'true');
  dot.className = 'dot';
  if (kind) dot.dataset.kind = kind;
  title.textContent = words.textContent;
  box.append(dot, title, news);
  const size = getComputedStyle(words).fontSize;
  box.style.fontSize = size;
  document.body.append(box);

  const from = words.getClientRects()[0] ?? words.getBoundingClientRect();
  const own = Math.min(box.offsetWidth + 1, WIDEST, window.innerWidth - 12);
  /** Where in the capsule the hand is, so that at first its words lie exactly on the old ones. */
  const grip = Math.min(Math.max(hand.x - from.left + BEFORE_WORDS, 20), own - 16);
  let width = own;
  let room: number | undefined;
  const setWidth = (next: number) => {
    width = next;
    box.style.width = `${next}px`;
  };
  /** As wide as its words need. Its old width is where the growing begins. */
  const fit = () => {
    if (room !== undefined) return setWidth(Math.min(own, room));
    box.style.transition = 'none';
    box.style.width = 'auto';
    const needed = Math.min(box.offsetWidth + 1, news.textContent ? WIDEST_WITH_NEWS : own, window.innerWidth - 12);
    box.style.width = `${width}px`;
    void box.offsetWidth;
    box.style.transition = '';
    setWidth(needed);
  };
  const put = ({ x, y, isFinger }: Hand) => {
    const left = Math.max(6, Math.min(x - Math.min(grip, width - 14), window.innerWidth - width - 6));
    const middle = y - (isFinger ? ABOVE_FINGER : 0);
    box.style.transform = `translate(${left}px, ${middle}px) translateY(-50%)`;
    return { left, middle };
  };

  setWidth(own);
  const at = put(hand);
  if (!isStill() && box.animate) {
    const start = `${from.left - BEFORE_WORDS - at.left}px ${from.top + from.height / 2 - at.middle}px`;
    box.animate({ translate: [start, '0 0'], opacity: [0.4, 1] }, { duration: 180, easing: SOFT });
  }

  return {
    follow: (next: Hand) => void put(next),

    /** What it would become here. In a narrow place there is only room for its own words. */
    say(what: string, { isRefused = false, room: next }: { isRefused?: boolean; room?: number } = {}) {
      box.classList.toggle('is-no', isRefused);
      box.classList.toggle('is-small', next !== undefined);
      if (news.textContent === what && room === next) return;
      news.textContent = what;
      room = next;
      box.style.fontSize = room === undefined ? size : '';
      fit();
    },

    remove: () => box.remove(),

    /**
     * It sinks into the words of the thing in its new place and is gone. False when nobody would see
     * that, because they are out of sight in `view` or because nothing should move. Then it is just gone.
     */
    sinkInto(target: HTMLElement | null, view: DOMRect | undefined): boolean {
      const to = target?.getClientRects()[0];
      const isSeen = to && to.width > 0 && (!view || (to.top >= view.top && to.bottom <= view.bottom));
      if (!target || !isSeen || isStill() || !box.animate) {
        box.remove();
        return false;
      }
      const now = box.getBoundingClientRect();
      const duration = Math.min(300, 150 + Math.hypot(to.left - now.left, to.top - now.top) / 3);
      box.classList.add('is-down');
      box.style.fontSize = getComputedStyle(target).fontSize;
      // The words come with the capsule, so until then the ones in the list are not there twice.
      target.animate({ opacity: [0, 0] }, duration);
      box.animate(
        {
          transform: [
            `translate(${now.left}px, ${now.top + now.height / 2}px) translateY(-50%)`,
            `translate(${to.left - BEFORE_WORDS}px, ${to.top + to.height / 2}px) translateY(-50%)`
          ]
        },
        { duration, easing: SOFT, fill: 'forwards' }
      ).onfinish = () => {
        box.animate({ opacity: [1, 0] }, { duration: 90, fill: 'forwards' }).onfinish = () => box.remove();
      };
      return true;
    }
  };
}

export type Capsule = ReturnType<typeof liftOff>;
