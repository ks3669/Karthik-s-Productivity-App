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
 */
export function useTitleTravel(openId: string | undefined) {
  const arrive = useRef<ReturnType<typeof carry>>(undefined);
  const wasOpen = useRef(openId);
  const [litId, setLitId] = useState<string>();

  useLayoutEffect(() => {
    const [land, from] = [arrive.current, wasOpen.current];
    arrive.current = undefined;
    wasOpen.current = openId;
    if (openId) return land?.(bigTitle());
    const row = from ? rowTitle(from) : null;
    if (!row || !isInSight(row)) return;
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
    /** Call it right before a note opens or closes. */
    leave: (opening?: string) => {
      setLitId(undefined);
      arrive.current = carry(opening ? rowTitle(opening) : bigTitle());
    },
    litId,
    stopLight: () => setLitId(undefined)
  };
}
