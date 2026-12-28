/** Where the mouse or the finger is, in the window. */
export interface Hand {
  x: number;
  y: number;
  isFinger: boolean;
}

/** The same curve as `--soft`. */
const SOFT = 'cubic-bezier(0.3, 0.6, 0.25, 1)';
/** A finger would cover something as small as a reminder in the calendar, so there it rises above the finger. */
const SMALL_PX = 40;
const ABOVE_FINGER = 34;
/** Leaning, a wide card would reach far up and down. So its ends move no further than this, and none leans more than that. */
const LEAN_PX = 9;
const MOST_LEAN = 2;
/** With many steps below it only its first line comes along, or it would cover the places it can go to. */
const TALL_PX = 260;
/** What the styles of a reminder need around them: the calendar it lies in, or else the page. */
const AROUND = ['cal-week', 'cal-month', 'reminders'];

const isStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;

/** All that belongs to these words: the whole row in the list, or the small box in the calendar. */
const cardOf = (words: HTMLElement) => words.closest<HTMLElement>('.row, .cal-ev') ?? words;

/** A picture of the card that looks just like it, also away from its list. Nobody can find it by its name. */
function pictureOf(card: HTMLElement, { width, height }: DOMRect) {
  const picture = card.cloneNode(true) as HTMLElement;
  // In the calendar some of it is hidden or has another colour only because of how much room there is.
  const parts = card.matches('.cal-ev') ? [...card.querySelectorAll('*')] : [];
  const looks = parts.map((part) => getComputedStyle(part)).map(({ display, color }) => ({ display, color }));
  const style = getComputedStyle(card);
  const { fontSize, lineHeight } = style;
  const pad = style.getPropertyValue('--row-pad');

  picture.querySelectorAll<HTMLElement>('*').forEach((part, index) => {
    const look = looks[index];
    if (!look) return;
    part.style.color = look.color;
    if (look.display === 'none') part.style.display = 'none';
  });
  for (const part of [picture, ...picture.querySelectorAll('*')]) {
    for (const name of ['id', 'aria-label', 'data-reminder-id']) part.removeAttribute(name);
  }
  if (height > TALL_PX && card.matches('.row')) picture.replaceChildren(...[...picture.children].slice(0, 1));
  picture.style.width = `${width}px`;

  const around = document.createElement('div');
  around.className = AROUND.find((name) => card.closest(`.${name}`)) ?? '';
  around.style.cssText = `display:block;margin:0;font-size:${fontSize};line-height:${lineHeight}`;
  if (pad) around.style.setProperty('--row-pad', pad);
  around.append(picture);
  return around;
}

/**
 * What lies in the hand: the card itself, lifted off the page. It begins exactly where it was, leans a little,
 * and says at its upper edge what it would become where it is let go. It is only paint, so nobody can press it
 * or hear it. It is made here and not by React, because it follows the hand on every frame and lives a little
 * longer than the carry. Only `transform` and `opacity` move, so the page is never laid out for it.
 */
export function liftOff(words: HTMLElement, hand: Hand) {
  const card = cardOf(words);
  const from = card.getBoundingClientRect();
  /** Where in the card the hand is. It holds on to that point, and the card leans around it. */
  const grip = { x: hand.x - from.left, y: hand.y - from.top };
  const box = document.createElement('div');
  const paper = document.createElement('div');
  const news = document.createElement('small');
  box.className = 'carry';
  box.classList.toggle('is-small', card.matches('.cal-ev'));
  // The hand must not lie on the news.
  box.classList.toggle('is-held-right', grip.x > from.width / 2);
  box.setAttribute('aria-hidden', 'true');
  box.inert = true;
  paper.className = 'carry-card';
  paper.style.transformOrigin = `${grip.x}px ${grip.y}px`;
  paper.style.setProperty('--lean', `${Math.min(MOST_LEAN, (LEAN_PX * 360) / (Math.PI * Math.max(from.width, 1)))}deg`);
  if (hand.isFinger && from.height < SMALL_PX) paper.style.setProperty('--rise', `${-ABOVE_FINGER}px`);
  paper.append(pictureOf(card, from), news);
  box.append(paper);

  let at = '';
  const put = ({ x, y }: Hand) => {
    const next = `translate3d(${x - grip.x}px, ${y - grip.y}px, 0)`;
    if (next !== at) box.style.transform = at = next;
  };
  put(hand);
  document.body.append(box);
  // It has to lie flat for one moment, or there would be nothing to rise from.
  void box.offsetWidth;
  box.classList.add('is-up');

  return {
    follow: put,

    /** What it would become here, and whether it can be put down here at all. */
    say(what: string, { isRefused = false } = {}) {
      box.classList.toggle('is-no', isRefused);
      if (news.textContent !== what) news.textContent = what;
    },

    remove: () => box.remove(),

    /**
     * It settles flat into its new place and is gone. False when nobody would see that, because its words are
     * out of sight in `view` or because nothing should move. Then it is just gone.
     */
    settleInto(target: HTMLElement | null, view: DOMRect | undefined): boolean {
      const seen = target?.getClientRects()[0];
      const isSeen = seen && seen.width > 0 && (!view || (seen.top >= view.top && seen.bottom <= view.bottom));
      if (!target || !isSeen || isStill() || !box.animate) {
        box.remove();
        return false;
      }
      const place = cardOf(target);
      const to = place.getBoundingClientRect();
      const now = new DOMMatrixReadOnly(at);
      const duration = Math.min(320, 200 + Math.hypot(to.left - now.e, to.top - now.f) / 3);
      box.style.setProperty('--settling', `${duration}ms`);
      box.classList.replace('is-up', 'is-down');
      box.classList.remove('is-no');
      // The card is still on its way, so until then the one in the list is not there twice.
      place.animate({ opacity: [0, 0] }, duration);
      box.animate(
        { transform: [at, `translate3d(${to.left}px, ${to.top}px, 0)`] },
        { duration, easing: SOFT, fill: 'forwards' }
      ).onfinish = () => {
        box.animate({ opacity: [1, 0] }, { duration: 90, fill: 'forwards' }).onfinish = () => box.remove();
      };
      return true;
    }
  };
}

export type LiftedCard = ReturnType<typeof liftOff>;
