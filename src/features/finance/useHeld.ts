import { useState } from 'react';
import type { FinanceData } from '../../domain/finance/types';
import { nextToRead } from './reading';

/**
 * After an import the lines are on the page at once, and what the models say about them comes some seconds later, all of
 * it in one moment. Somebody may just be about to press something then. So from the import on, every part of the page
 * keeps a fixed height: 'reading' until the answers are there, and 'read' afterwards, until the person goes to another
 * time or another page. Null is the page as it usually is.
 */
export type Held = 'reading' | 'read' | null;

/** `many` lines are being read right now. Before that there is a moment in which an import only waits for it. */
export function useHeld(data: FinanceData, many: number): [Held, () => void] {
  const isReading = many > 0 || nextToRead(data) !== undefined;
  const [wasReading, setWasReading] = useState(false);
  if (isReading && !wasReading) setWasReading(true);
  return [isReading ? 'reading' : wasReading ? 'read' : null, () => setWasReading(false)];
}
