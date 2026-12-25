import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { carry } from '../../../core/ui/glide';

const TRAVEL_MS = 280;
const LIGHT_MS = 3050;

const bigTitle = () => document.querySelector<HTMLElement>('.note-leaf .note-title');
const rowTitle = (id: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-note-id]')]
    .find((row) => row.dataset.noteId === id)
    ?.querySelector<HTMLElement>('.note-library-title') ?? null;

function isInSight(part: HTMLElement): boolean {
  const { top, bottom } = part.getBoundingClientRect();
  const page = part.closest('.ws-stage-body')?.getBoundingClientRect();
  return !page || (bottom > page.top && top < page.bottom);
}

/**
 * The title of a note that was pressed in the list becomes the big title of the open note, and small
 * again on the way back. There its line is lit for a moment, so the eye finds the place at once.
 * The keyboard goes with it. Whoever writes, or comes from another page, has another place for it.
 */
export function useTitleTravel(openId: string | undefined) {
  const left = useRef<{ land: ReturnType<typeof carry> } | null>(null);
  const wasOpen = useRef(openId);
  const isListNew = useRef(false);
  const [litId, setLitId] = useState<string>();

  useLayoutEffect(() => {
    const land = left.current?.land;
    const from = left.current ? wasOpen.current : undefined;
    left.current = null;
    wasOpen.current = openId;
    if (openId) {
      if (land) bigTitle()?.focus({ preventScroll: true });
      return land?.(bigTitle());
    }
    const row = from ? rowTitle(from) : null;
    if (!row) return;
    row.focus({ preventScroll: true });
    if (isListNew.current && !isInSight(row)) row.scrollIntoView({ block: 'center' });
    isListNew.current = false;
    if (!isInSight(row)) return;
    setLitId(from);
    if (!land || row.getClientRects().length > 1) return;
    // Words in a line can only move as a box of their own.
    row.style.display = 'inline-block';
    land(row);
    const timer = window.setTimeout(() => row.style.removeProperty('display'), TRAVEL_MS);
    return () => {
      window.clearTimeout(timer);
      row.style.removeProperty('display');
    };
  }, [openId]);

  useEffect(() => {
    if (!litId) return;
    const timer = window.setTimeout(() => setLitId(undefined), LIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [litId]);

  return {
    /** Call it right before a note opens or closes. Without it the page changes with nothing lit. */
    leave: (opening?: string) => {
      setLitId(undefined);
      left.current = { land: carry(opening ? rowTitle(opening) : bigTitle()) };
    },
    /**
     * Call it instead when another page opens a note. The list was not seen by then, so it has no
     * place to go back to, and later it opens at this note.
     */
    comeIn: () => {
      isListNew.current = true;
    },
    litId,
    stopLight: () => setLitId(undefined)
  };
}
