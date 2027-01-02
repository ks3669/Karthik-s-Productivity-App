import { isSite, partsOf, type Group } from './types';

/** What the price check says. The sentences about an offer are the site's own and stand in quotes. */

/** 'Spotify’s', and 'Wendy’s' stays as it is. */
const ownOf = (name: string): string => (/['’]s$/i.test(name) ? name : `${name}’s`);

export const lookingWords = (name: string): string => `Looking at ${ownOf(name)} own pages …`;

export const nothingWords = (pages: number): string =>
  pages === 1
    ? 'The one page that was read names no lower price for students or another group of people.'
    : `None of the ${pages} pages that were read names a lower price for students or another group of people.`;

const FOR: Record<Group, readonly string[]> = {
  students: ['students'],
  military: ['military', 'veterans'],
  teachers: ['teachers'],
  seniors: ['seniors'],
  responders: ['first responders'],
  medical: ['nurses', 'medical staff'],
  assistance: ['people who get government help']
};

/** 'For students', 'For military and veterans', 'For teachers, military and veterans'. */
export function groupWords(groups: readonly Group[]): string {
  const people = groups.flatMap((group) => FOR[group]);
  const last = people.pop() ?? '';
  return people.length ? `For ${people.join(', ')} and ${last}` : `For ${last}`;
}

const MINUTE = 60_000;
const [HOUR, DAY] = [60 * MINUTE, 24 * 60 * MINUTE];
const STEPS = [[DAY, 'day'], [HOUR, 'hour'], [MINUTE, 'minute']] as const;

/** How long ago the pages were read: 'read just now' only within the first minute, then 'read 4 minutes ago'. */
export function readWords(read: string, now: number): string {
  const age = now - Date.parse(read);
  const step = STEPS.find(([length]) => age >= length);
  if (!step) return 'read just now';
  const many = Math.floor(age / step[0]);
  return `read ${many} ${step[1]}${many === 1 ? '' : 's'} ago`;
}

/** So many milliseconds until `readWords` says something else. */
export function untilNextWords(read: string, now: number): number {
  const age = Math.max(0, now - Date.parse(read));
  const length = age >= DAY ? DAY : age >= HOUR ? HOUR : MINUTE;
  return length - (age % length);
}

/** An address as somebody reads it: without 'https://', 'www.' and the last slash. */
export const linkWords = (link: string): string =>
  (partsOf(link)?.href ?? link).replace(/^https:\/\/(?:www\.)?/, '').replace(/\/$/, '');

/** The bare name of the website in whatever somebody typed or pasted: 'https://www.Spotify.com/us' gives 'spotify.com'. */
export function siteIn(typed: string): string | null {
  const words = typed.trim();
  // An address for mail is about a person.
  if (!words || words.includes('@')) return null;
  const host = partsOf(/^https?:\/\//i.test(words) ? words : `https://${words}`)?.hostname.replace(/^www\./, '').replace(/\.$/, '');
  return isSite(host) ? host : null;
}
