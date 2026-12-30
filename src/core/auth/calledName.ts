/** Long enough for a first name with a second one. The server cuts at the same place (`normalizeCalledName`). */
export const CALLED_MAX = 40;

/**
 * What somebody wants to be called, in any letters. Unlike a username it is for nobody else, so two people may have the
 * same one, and none at all is fine too.
 */
export function cleanCalledName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const oneLine = raw.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return [...oneLine].slice(0, CALLED_MAX).join('').trim();
}

interface Person {
  username: string;
  /** What they said when they made the account. */
  called?: string;
}

/** What to call somebody: what they changed it to in Settings, or what they said at the start, or else their username. */
export function nameFor(user: Person | null, changed?: string): string {
  return user ? (changed ?? user.called) || user.username : '';
}
