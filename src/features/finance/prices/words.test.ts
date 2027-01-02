import { expect, it } from 'vitest';
import { isSite } from './types';
import { groupWords, linkWords, lookingWords, nothingWords, readWords, siteIn, untilNextWords } from './words';

const READ = '2027-01-01T22:19:30.000Z';
const after = (ms: number) => Date.parse(READ) + ms;
const [SECOND, MINUTE, HOUR, DAY] = [1000, 60_000, 3_600_000, 86_400_000];

it('says "just now" only within the first minute', () => {
  const words: Array<[number, string]> = [
    [0, 'read just now'], [59 * SECOND, 'read just now'], [MINUTE, 'read 1 minute ago'], [4 * MINUTE + 59 * SECOND, 'read 4 minutes ago'],
    [HOUR - 1, 'read 59 minutes ago'], [HOUR, 'read 1 hour ago'], [2 * HOUR, 'read 2 hours ago'], [DAY, 'read 1 day ago'], [3 * DAY + HOUR, 'read 3 days ago'],
    // A clock that is a little behind.
    [-5 * SECOND, 'read just now']
  ];
  for (const [ms, said] of words) expect(readWords(READ, after(ms)), said).toBe(said);
});

it('knows when it has to say something else', () => {
  for (const ms of [0, 30 * SECOND, MINUTE, 90 * SECOND, HOUR - 1, HOUR, 5 * HOUR + 1, DAY, 2 * DAY + 7]) {
    const wait = untilNextWords(READ, after(ms));
    expect(wait).toBeGreaterThan(0);
    expect(readWords(READ, after(ms + wait)), `${ms}`).not.toBe(readWords(READ, after(ms)));
    expect(readWords(READ, after(ms + wait - 1)), `${ms}`).toBe(readWords(READ, after(ms)));
  }
});

it('names the groups in plain words', () => {
  expect(groupWords(['students'])).toBe('For students');
  expect(groupWords(['military'])).toBe('For military and veterans');
  expect(groupWords(['teachers'])).toBe('For teachers');
  expect(groupWords(['seniors'])).toBe('For seniors');
  expect(groupWords(['responders'])).toBe('For first responders');
  expect(groupWords(['medical'])).toBe('For nurses and medical staff');
  expect(groupWords(['assistance'])).toBe('For people who get government help');
  expect(groupWords(['students', 'teachers'])).toBe('For students and teachers');
  expect(groupWords(['teachers', 'military'])).toBe('For teachers, military and veterans');
  expect(groupWords(['teachers', 'military', 'medical'])).toBe('For teachers, military, veterans, nurses and medical staff');
});

it('says how many pages were read, and whose', () => {
  expect(nothingWords(8)).toBe('None of the 8 pages that were read names a lower price for students or another group of people.');
  expect(nothingWords(1)).toBe('The one page that was read names no lower price for students or another group of people.');
  expect(lookingWords('Spotify')).toBe('Looking at Spotify’s own pages …');
  expect(lookingWords("Wendy's")).toBe("Looking at Wendy's own pages …");
});

it('writes an address as somebody reads it', () => {
  expect(linkWords('https://www.spotify.com/us/student/')).toBe('spotify.com/us/student');
  expect(linkWords('https://netflix.com/')).toBe('netflix.com');
  expect(linkWords('https://help.tunehaven.example/a?b=1')).toBe('help.tunehaven.example/a?b=1');
  // The browser leads to the address that it reads in these letters, so that one is shown.
  expect(linkWords('HTTPS://WWW.Spotify.com/us/../gb/')).toBe('spotify.com/gb');
});

it('takes only the bare name of a site from what somebody typed', () => {
  for (const typed of ['ironwoodfitness.example', ' Ironwoodfitness.Example ', 'www.ironwoodfitness.example', 'https://www.ironwoodfitness.example/join?me=Pat#top',
    'http://ironwoodfitness.example:8080/a', 'ironwoodfitness.example.'])
    expect(siteIn(typed), typed).toBe('ironwoodfitness.example');
  for (const typed of ['', '   ', 'ironwood', 'Ironwood Fitness', 'pat@ironwoodfitness.example', 'https://pat:word@ironwoodfitness.example', '10.0.0.8', 'localhost', 'javascript:alert(1)', '[::1]'])
    expect(siteIn(typed), typed).toBeNull();
  const punycode = siteIn('café.example');
  expect(punycode).toBe('xn--caf-dma.example');
  expect(isSite(punycode)).toBe(true);
});
