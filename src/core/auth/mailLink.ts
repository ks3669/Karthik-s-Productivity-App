/**
 * What a link from one of our mails said when it opened this page. `public/link-init.js` reads it before
 * anything else runs, takes it out of the address and leaves only this word.
 */
export type MailLink = 'confirmed' | 'old' | 'failed';

/** Gives the word away once. */
export function takeMailLink(): MailLink | null {
  const page = document.documentElement;
  const word = page.dataset.mailLink;
  delete page.dataset.mailLink;
  return word === 'confirmed' || word === 'old' || word === 'failed' ? word : null;
}
