import { useState, type DragEvent, type HTMLAttributes } from 'react';
import type { OrderKey } from '../../../domain/reminders/ownOrder';

/** What a row needs so that it can be dragged with the mouse. */
export interface RowDrag {
  /** The class of a row that is in the hand, or that another one would land at. */
  look: '' | ' is-dragged' | ' is-drop';
  handlers: HTMLAttributes<HTMLElement>;
}

/** Dragging with the mouse: a row can be put where another one of its group stands. */
export function useDragToPlace(reorder: (id: string, targetId: string, group: OrderKey) => void) {
  const [dragged, setDragged] = useState<{ id: string; group: OrderKey } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const end = () => {
    setDragged(null);
    setOver(null);
  };

  return (id: string, group: OrderKey): RowDrag => {
    const canLand = dragged !== null && dragged.id !== id && dragged.group === group;
    const onDragOver = (event: DragEvent) => {
      if (!canLand) return;
      event.preventDefault();
      setOver(id);
    };
    return {
      look: dragged?.id === id ? ' is-dragged' : canLand && over === id ? ' is-drop' : '',
      handlers: {
        onDragStart: (event) => {
          event.dataTransfer.effectAllowed = 'move';
          setDragged({ id, group });
        },
        onDragEnd: end,
        onDragEnter: onDragOver,
        onDragOver,
        // The next row is entered before this one is left.
        onDragLeave: ({ currentTarget, relatedTarget }) => {
          if (!currentTarget.contains(relatedTarget as Node | null)) setOver((now) => (now === id ? null : now));
        },
        onDrop: (event) => {
          if (!canLand) return;
          event.preventDefault();
          reorder(dragged.id, id, group);
          end();
        }
      }
    };
  };
}
