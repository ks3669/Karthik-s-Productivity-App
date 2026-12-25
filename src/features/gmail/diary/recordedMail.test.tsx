// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { closePage, openPage, pass, writing, written } from '../../../core/diary/testPage';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { EMPTY_EMAIL_REVIEW_STATE, type EmailReminderCandidate } from '../types';
import { useEmailReview } from '../useEmailReview';

const find = (id: string, title: string): EmailReminderCandidate =>
  ({ id, title, date: '2027-01-08', time: null, tag: 'General', sourceSubject: 'Your invoice', reason: 'due' });
let mail: ReturnType<typeof useEmailReview>;
function Page() {
  mail = useEmailReview();
  return null;
}

beforeEach(() => openPage(new Date(2027, 0, 5, 10), 'reminder', <Page />, () => localStore.set(STORAGE_KEYS.EMAIL_REVIEW, {
  ...EMPTY_EMAIL_REVIEW_STATE, status: 'ready',
  items: [find('mail1', 'Pay the plumber'), find('mail2', 'Answer Sam'), find('mail3', 'Renew the passport'), find('mail4', 'Call Kim')]
})));
afterEach(() => closePage(/plumber|sam\b|passport|kim\b|invoice/i));

it('says what became of the tasks that were found in mails', async () => {
  expect(await writing(() => mail.approveCandidate('mail1'))).toEqual([expect.stringMatching(/^task\.add \S+ how=mail$/)]);
  expect(await writing(() => mail.dismissCandidate('mail2'))).toEqual(['mail.refuse count=1']);
  // Each letter that they type comes in here.
  for (const title of ['Renew the passpor', 'Renew the passpo']) {
    expect(await writing(() => mail.updateCandidate('mail3', { title }))).toEqual([]);
  }
  await pass(3);
  expect(written()).toEqual(['mail.edit']);
  expect(await writing(() => mail.clearReviewQueue())).toEqual(['mail.refuse count=2']);
  expect(mail.reviewState.items).toEqual([]);
});

it('gives the page the same functions as long as it is open', async () => {
  const { dismissCandidate, updateCandidate, clearReviewQueue } = mail;
  await writing(() => dismissCandidate('mail1'));
  await writing(() => dismissCandidate('mail2'));
  expect(mail).toMatchObject({ dismissCandidate, updateCandidate, clearReviewQueue });
  expect(mail.reviewState.items.map(({ id }) => id)).toEqual(['mail3', 'mail4']);
});
