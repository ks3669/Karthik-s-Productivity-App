/** One account on one day. A guest has no account id. */
export interface OneDay {
  scope: string | null;
  day: string;
}

let hiddenFor: OneDay | null = null;

/**
 * Remembers that "Not today" was pressed on the "Do this now" card, for one account on one
 * day. It is kept in memory only, so nothing is saved: the card stays away while the app is
 * open, also after a visit to another page, and comes back the next day or when the app is
 * opened afresh. Null forgets it.
 */
export function rememberNotToday(when: OneDay | null): void {
  hiddenFor = when;
}

/** The account and day "Not today" was last pressed for, if any. */
export function notTodayFor(): OneDay | null {
  return hiddenFor;
}
