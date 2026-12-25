import { useEffect, useState } from 'react';
import type { ActiveAlertItem } from '../components/ReminderAlertsContext';

/** Cards shown at once. The line above them says how many are due in all. */
const MAX_VISIBLE_ALERTS = 4;
/** All that belongs to the cards: the box, and the spot where somebody has just pressed. */
const CARDS = '.alert-toast-stack, .alert-toast-rest';

export const isOnCards = (part: EventTarget | null) => part instanceof Element && part.closest(CARDS) !== null;

/** One place in the box. Without an alert it is empty. */
interface Place {
  key: string;
  alert?: ActiveAlertItem;
}

const keysOf = (alerts: ActiveAlertItem[]) => alerts.map(({ occurrenceKey }) => occurrenceKey);

/** Asks where the mouse is, and not whether it left: when the button under it is gone, no browser has to say that. */
function useMouseOnCards(): boolean {
  const [isOn, setOn] = useState(false);
  useEffect(() => {
    const over = ({ target, pointerType }: PointerEvent) => pointerType === 'mouse' && setOn(isOnCards(target));
    const leaveWindow = () => setOn(false);
    document.addEventListener('pointerover', over);
    document.documentElement.addEventListener('pointerleave', leaveWindow);
    return () => {
      document.removeEventListener('pointerover', over);
      document.documentElement.removeEventListener('pointerleave', leaveWindow);
    };
  }, []);
  return isOn;
}

/**
 * Which card stands where in the box, from the top. The box is held at its lower edge, so when a card
 * goes, everything above it comes down. Under a mouse that would be another button all of a sudden, and
 * the next press would answer a card nobody has read. So as long as the mouse is on the box nothing in it
 * moves: a card that goes leaves its place empty, and a new one comes in above the others.
 */
export function useKeptPlaces(alerts: ActiveAlertItem[]): Place[] {
  const isHeld = useMouseOnCards();
  const newest = keysOf(alerts.slice(0, MAX_VISIBLE_ALERTS));
  const [stood, setStood] = useState(newest);

  // When nothing of what stood there is left, the next ones come in.
  const first = alerts.findIndex(({ occurrenceKey }) => stood.includes(occurrenceKey));
  const keys = isHeld && first >= 0 ? [...keysOf(alerts.slice(0, first)), ...stood] : newest;
  if (keys.join('\n') !== stood.join('\n')) setStood(keys);

  const byKey = new Map(alerts.map((alert) => [alert.occurrenceKey, alert]));
  return keys.map((key) => ({ key, alert: byKey.get(key) }));
}
