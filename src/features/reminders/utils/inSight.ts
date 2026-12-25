/** What lies over the end of the page: the quiet line, with a little air. On a phone it can be two lines. */
const COVERED = { wide: 72, narrow: 116 };

/**
 * Whether one reminder can be seen right now, in a list or in the calendar. On a phone the letters
 * to type with can cover half of the page.
 */
export function isInSight(page: HTMLElement | null, id: string): boolean {
  const stage = page?.closest('.ws-stage-body')?.getBoundingClientRect();
  if (!page || !stage) return true;
  const letters = window.visualViewport;
  const covered = stage.width > 700 ? COVERED.wide : COVERED.narrow;
  const end = Math.min(stage.bottom, letters ? letters.offsetTop + letters.height : window.innerHeight) - covered;
  return [...page.querySelectorAll<HTMLElement>('[data-reminder-id]')].some((row) => {
    if (row.dataset.reminderId !== id) return false;
    const { top, bottom, height } = row.getBoundingClientRect();
    return height > 0 && top >= stage.top && bottom <= end;
  });
}
