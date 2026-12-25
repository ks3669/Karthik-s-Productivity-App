import { record, recordWhenQuiet } from '../../../core/diary/record';
import { useRecorded, type Recorders } from '../../../core/diary/useRecorded';
import type { EmailReviewState } from '../types';

/** The answers to the tasks that were found in mails. */
interface Mail {
  reviewState: EmailReviewState;
  updateCandidate: (id: string, patch: object) => Promise<void>;
  dismissCandidate: (id: string) => Promise<void>;
  clearReviewQueue: () => Promise<void>;
}

/** Writes a line in the action diary for each of them. A task that was taken gets its line where it is added. */
export const useRecordedMail = <T extends Mail>(mail: T): T => useRecorded(mail, recorders);

function recorders(mail: () => Mail): Recorders<Mail> {
  return {
    dismissCandidate: () => record('mail.refuse', null, { count: 1 }),
    clearReviewQueue: () => record('mail.refuse', null, { count: mail().reviewState.items.length }),
    updateCandidate: (id) => recordWhenQuiet(`mail ${id}`, () => record('mail.edit'), 3000)
  };
}
