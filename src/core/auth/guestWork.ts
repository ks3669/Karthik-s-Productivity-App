import { validateEmail } from './crypto';

/**
 * Whether the work from before signing in moves into the account: yes, no, or only into the account with
 * this address. A tick set by hand is a yes. While a mail is on the way the tick is remembered, and from
 * then on it belongs to the address it was set for, because somebody else may be the next to sign in.
 */
export type GuestWork = boolean | string;

/** Asked for what the window shows, and once more when it is clear who has signed in. */
export const movesTo = (work: GuestWork, email: string): boolean =>
  typeof work === 'string' ? work === validateEmail(email).value : work;
