// Somebody made an account and waits for the mail with the link. When they come back from their mail, a
// phone often loads the page anew. So this stays in the tab until they are signed in. Never the password.

export interface PendingMail {
  email: string;
  /** When this page last had the mail sent. Not known when it was sent from somewhere else. */
  at: number | null;
  /** This address was tried before in this tab, so there is an older password. */
  again: boolean;
  /** Whether the work from before signing in should come along. */
  bring: boolean;
  /** Whether "Check your mail" is on the screen, so that it is there again after a reload. */
  open: boolean;
  /** The link opened in this tab, so only signing in is left. */
  confirmed?: boolean;
}

const KEY = 'karthik_pg_pending_mail_v1';
const DAY_MS = 24 * 60 * 60 * 1000;
/** The next mail has to wait this long. It is our own clock, and the same for everybody. */
const PAUSE_MS = 60_000;

/** How long until the mail can be sent again. */
export function pauseLeft(at: number | null): number {
  return at === null ? 0 : Math.max(0, Math.min(PAUSE_MS, at + PAUSE_MS - Date.now()));
}

export function keepPendingMail(mail: PendingMail): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...mail, since: Date.now() }));
  } catch {
    // Then it is only there until the page is loaded again.
  }
}

/** When the last mail went to this address, as long as another one would be refused. */
export function justSentTo(email: string): number | null {
  const mail = readPendingMail();
  return mail?.email === email && pauseLeft(mail.at) > 0 ? mail.at : null;
}

export function forgetPendingMail(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function readPendingMail(): PendingMail | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as (Partial<PendingMail> & { since?: unknown }) | null;
    if (typeof saved?.email !== 'string' || typeof saved.since !== 'number') return null;
    // A browser can bring back a tab from last week. The link is of no use by then.
    if (Math.abs(Date.now() - saved.since) > DAY_MS) return null;
    return {
      email: saved.email,
      at: typeof saved.at === 'number' ? saved.at : null,
      again: saved.again === true,
      bring: saved.bring === true,
      open: saved.open === true,
      ...(saved.confirmed === true && { confirmed: true })
    };
  } catch {
    return null;
  }
}
