import { useEffect, useEffectEvent, useRef } from 'react';
import { hasWindow } from '../../../core/ui/useFocusTrap';
import type { Paper } from '../components/NoteEditing';

/**
 * Puts the keyboard where writing begins, also when the editor is still on its way. Somebody may be writing in a window
 * on top of it, like a password, and stays there.
 */
export function useBeginWriting(isWriting: boolean, startsWithTitle: boolean, paper: Paper | null) {
  const title = useRef<HTMLTextAreaElement>(null);
  /** The simple field for plain lines, until the editor has arrived. */
  const field = useRef<HTMLTextAreaElement>(null);
  /** Nothing could be written yet, and the keyboard was here. */
  const waiting = useRef<{ keyboard: Element | null } | null>(null);

  // Read the latest title on entry, without moving the cursor on every title edit.
  const begin = useEffectEvent(() => {
    if (hasWindow()) return;
    if (!startsWithTitle && paper) return paper.start();
    const first = startsWithTitle ? title.current : field.current;
    first?.focus({ preventScroll: true });
    first?.setSelectionRange(first.value.length, first.value.length);
    if (!first) waiting.current = { keyboard: document.activeElement };
  });
  useEffect(() => {
    if (isWriting) begin();
    return () => {
      waiting.current = null;
    };
  }, [isWriting]);
  // Whoever went to another place with the keyboard meanwhile stays there.
  useEffect(() => {
    if (paper && waiting.current?.keyboard === document.activeElement && !hasWindow()) paper.start();
    if (paper) waiting.current = null;
  }, [paper]);

  return {
    title,
    field,
    /** From the title into the text. */
    goToText: () => {
      if (paper) return paper.startAtTop();
      field.current?.focus();
      field.current?.setSelectionRange(0, 0);
    }
  };
}
