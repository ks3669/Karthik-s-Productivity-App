import { useState } from 'react';
import type { OrderKey } from '../../../domain/reminders/ownOrder';

/** Dragging with the mouse: a row can be put where another one of its group stands. */
export function useDragToPlace(reorder: (id: string, targetId: string, group: OrderKey) => void) {
  const [dragged, setDragged] = useState<{ id: string; group: OrderKey } | null>(null);

  /** What one row needs for it. A row that stands in no group stays where it is. */
  return (id: string, group: OrderKey | undefined) => ({
    onDragStartCard: () => setDragged(group ? { id, group } : null),
    canDropHere: dragged !== null && dragged.id !== id && dragged.group === group,
    onDropOnCard: () => {
      if (dragged) reorder(dragged.id, id, dragged.group);
      setDragged(null);
    }
  });
}
