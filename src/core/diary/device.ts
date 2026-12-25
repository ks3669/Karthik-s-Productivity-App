import { browserKeys } from '../storage/accountStore';

/*
 * What the diary keeps in this browser: lines that wait until they are sent, encrypted, and a "no" to the
 * diary. Nothing else in the app reads or writes these.
 */
const WAITING = 'karthik_pg_diary_v1::';
const REFUSED = 'karthik_pg_diary_off_v1::';

/** The place for one part of a visit. */
export const slotName = (uid: string, visit: string, part: number) => `${WAITING}${uid}::${visit}::${part}`;
export const slotNames = (uid: string) => browserKeys().filter((name) => name.startsWith(`${WAITING}${uid}::`));

export function readSlotText(name: string): string | null {
  return window.localStorage.getItem(name);
}
export function store(name: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(name);
    else window.localStorage.setItem(name, value);
  } catch {
    // Storage is full or blocked. The lines are still in memory and will be sent from there.
  }
}

/** Whether they said "no" to the diary in this browser. */
export function isRefusedHere(uid: string): boolean {
  try { return window.localStorage.getItem(REFUSED + uid) !== null; } catch { return false; }
}
export const refuseHere = (uid: string, isRefused: boolean) => store(REFUSED + uid, isRefused ? '1' : null);

/** The accounts whose lines wait here. */
export const diaryOwners = (): string[] =>
  browserKeys().filter((name) => name.startsWith(WAITING)).map((name) => name.slice(WAITING.length).split('::')[0]);

/** Removes all that the diary of an account left in this browser. */
export function forgetDiaryHere(uid: string): void {
  slotNames(uid).forEach((name) => store(name, null));
  refuseHere(uid, false);
}
