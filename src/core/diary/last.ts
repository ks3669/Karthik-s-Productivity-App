import type { SayOptions } from '../ui/useSay';
import { record, withDetails } from './record';

/*
 * The quiet line at the bottom says what somebody just did (core/ui/useSay.ts). It can have two buttons.
 */

/** "Undo". Whatever it changes back gets lines that say so. */
const takingBack = (undo: () => void) => () => {
  record('last.undo');
  withDetails({ how: 'undo' }, undo);
};

/** The other button, such as "Move the others too". */
const goingOn = (run: () => void) => () => {
  record('last.more');
  withDetails({ from: 'last' }, run);
};

/** The same two buttons, but pressing one of them is written down. */
export const recordedAnswers = ({ undo, also }: SayOptions): SayOptions => ({
  undo: undo && takingBack(undo),
  also: also && { ...also, run: goingOn(also.run) }
});
