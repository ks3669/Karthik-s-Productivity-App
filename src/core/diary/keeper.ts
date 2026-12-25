import { cleanDiaryDetails } from '../../domain/diary/actions';
import { fromBase64, openText, sealText } from '../crypto/sealedBox';
import { onVaultLocking } from '../crypto/e2eeSession';
import { getAccountKey } from '../storage/accountKey';
import { isCloudSyncConfigured } from '../storage/cloudSyncAdapter';
import { getActiveUserScopeId, onAccountLeft } from '../storage/scope';
import { uid as newId } from '../utils/uid';
import { tidyDiary } from './book';
import { isRefusedHere, readSlotText, refuseHere, slotName, slotNames, store } from './device';
import { guessOf } from './guess';
import { packDiary, type DiaryEntry, type DiaryVisit } from './pack';
import { setDiaryKeeper, type DiaryLine } from './record';
import { asDiaryState, askDiary, NoDiary, Refused, sealPack, type DiaryState, type PackRow } from './server';
import { factsNow, setGuess } from './tasks';

/*
 * Keeps the lines of this visit. Three places, so that hardly anything can get lost:
 *
 * 1. In memory, at once.
 * 2. In this browser within a second, encrypted. It stays there while there is no connection, and any
 *    later visit of the same account sends it.
 * 3. In the database, about a minute after an action and whenever the app is left.
 *
 * A visit is cut into parts. The part that is being written is sent again and again, each time with
 * more lines, and the database keeps the fullest one. So sending twice does no harm.
 */
const PART_LINES = 500;
const KEEP_AFTER_MS = 1000;
const SEND_AFTER_MS = 60_000;
const RETRY_AT_MOST_MS = 15 * 60_000;
/** Lines that wait for a connection may not take the room that notes need. */
const MOST_WAITING_LETTERS = 1_000_000;
const PACKS_AT_ONCE = 20;
/** Browsers refuse more than 64 KB in a request that has to outlive the page. */
const LAST_WORDS = 60_000;

interface Visit { uid: string; info: DiaryVisit; part: number; n: number; lines: DiaryEntry[]; kept: number; sent: number }

let visit: Visit | null = null;
let known: { uid: string; state: DiaryState } | null = null;
let keepTimer: ReturnType<typeof setTimeout> | undefined;
let sendTimer: ReturnType<typeof setTimeout> | undefined;
let sending: Promise<void> | null = null;
let failures = 0;
/** How far the clock of this device is off, in milliseconds. The database knows the right time. */
let skew = 0;
const listeners = new Set<() => void>();

export const getDiaryState = (uid: string): DiaryState => (known?.uid === uid ? known.state : 'checking');
export function diaryStateNow(): DiaryState {
  const uid = getActiveUserScopeId();
  return uid ? getDiaryState(uid) : 'none';
}
export function subscribeDiary(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const nameOf = ({ uid, info, part }: Visit) => slotName(uid, info.id, part);
const label = (uid: string) => `diary-slot:${uid}`;

function setState(uid: string, state: DiaryState) {
  if (uid !== getActiveUserScopeId()) return;
  if (state !== 'on' && state !== 'checking') {
    // Nothing is kept for later either: off means off, also for the last minute.
    slotNames(uid).forEach((name) => store(name, null));
    if (visit?.uid === uid) visit = null;
    clearTimeout(keepTimer);
    clearTimeout(sendTimer);
    keepTimer = sendTimer = undefined;
  }
  if (state === 'on' || state === 'off') refuseHere(uid, state === 'off');
  if (known?.uid === uid && known.state === state) return;
  known = { uid, state };
  listeners.forEach((listener) => listener());
}

/** Before the database has answered, this browser remembers a "no" that was given here. */
const mayWrite = (uid: string) => {
  const state = getDiaryState(uid);
  return state === 'checking' ? !isRefusedHere(uid) : state === 'on';
};

const matches = (query: string) => typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

function openVisit(uid: string): Visit {
  return {
    uid, part: 0, n: 0, lines: [], kept: 0, sent: 0,
    info: {
      id: newId(), skew, touch: matches('(pointer: coarse)'), wide: matches('(min-width: 768px)'),
      installed: matches('(display-mode: standalone)')
    }
  };
}

/** The first lines of a visit were written before the table of words was there. */
function withGuess(line: DiaryLine): DiaryLine {
  if (line.details?.category !== 'none') return line;
  const { guess, sure } = factsNow(line.item);
  return { ...line, details: { ...line.details, ...cleanDiaryDetails({ guess, sure }) } };
}

function take(uid: string, line: DiaryLine, early = false) {
  if (!mayWrite(uid)) return;
  if (visit?.uid !== uid) visit = openVisit(uid);
  visit.lines.push({ n: ++visit.n, ...(early ? withGuess(line) : line) });
  if (visit.lines.length % PART_LINES === 0 && keep()) {
    visit.part++;
    visit.lines = [];
    visit.kept = visit.sent = 0;
    void send(uid);
    return;
  }
  // The page may never come back to the front, so there may be no second and no minute left.
  if (document.visibilityState === 'hidden') {
    if (!lastLines) queueMicrotask(leave);
    lastLines = true;
    return;
  }
  keepTimer ??= setTimeout(keep, KEEP_AFTER_MS);
  sendTimer ??= setTimeout(() => void send(uid), SEND_AFTER_MS);
}

/** Several lines can come at once when the page is left. They go out together. */
let lastLines = false;
function leave() {
  lastLines = false;
  keep();
  if (visit && visit.lines.length > visit.sent) void send(visit.uid, true);
}

/** The part that is being written, ready to be sent. Null while the vault is locked. */
function currentPack({ uid, info, part, lines }: Visit): PackRow | null {
  if (!lines.length) return null;
  const content = sealPack(uid, packDiary([{ visit: info, entries: lines }]));
  return content && [info.id, part, lines[0].at + info.skew, lines.at(-1)!.at + info.skew, lines.length,
    content.sealed, content.body];
}

/** Saves the current part in this browser, encrypted. True when it is there. */
function keep(): boolean {
  clearTimeout(keepTimer);
  keepTimer = undefined;
  try {
    return keepHere();
  } catch {
    return false; // This browser stores nothing. The lines are still in memory and will be sent from there.
  }
}
function keepHere(): boolean {
  if (!visit || visit.kept === visit.lines.length) return !!visit;
  const key = getAccountKey(visit.uid);
  const pack = key && currentPack(visit);
  if (!key || !pack) return false;
  const name = nameOf(visit);
  const others = slotNames(visit.uid).filter((other) => other !== name);
  const used = others.reduce((sum, other) => sum + (readSlotText(other)?.length ?? 0), 0);
  if (used > MOST_WAITING_LETTERS) return false;
  const text = sealText(key, label(visit.uid), JSON.stringify(pack));
  store(name, text);
  if (readSlotText(name) !== text) return false;
  visit.kept = visit.lines.length;
  return true;
}

function readSlot(uid: string, name: string): { name: string; text: string; pack: PackRow } | null {
  const key = getAccountKey(uid);
  const text = readSlotText(name);
  if (!key || !text) return null;
  try {
    const pack = JSON.parse(openText(key, label(uid), text)) as PackRow;
    if (!pack[5]) {
      // Written before the vault was turned on, maybe. It must not leave this device readable now.
      const content = sealPack(uid, fromBase64(pack[6]));
      if (!content) return null;
      pack[5] = content.sealed;
      pack[6] = content.body;
    }
    return { name, text, pack };
  } catch {
    store(name, null); // Damaged, or from another key. Nobody can read it any more.
    return null;
  }
}

/** Finds out where this account stands, and how far the clock of this device is off. */
async function ask(uid: string) {
  const before = Date.now();
  const answer = await askDiary<{ state?: unknown; now?: unknown } | null>(uid, 'state');
  if (typeof answer?.now === 'number') {
    const off = answer.now - (before + Date.now()) / 2;
    // The answer takes time to arrive, so a small difference says nothing.
    skew = Math.abs(off) < 2000 ? 0 : Math.round(off);
    if (visit?.uid === uid && visit.info.skew !== skew) {
      visit.info.skew = skew;
      visit.kept = 0;
    }
  }
  setState(uid, asDiaryState(answer?.state));
}

/** Sends everything that is not in the database yet, also from earlier visits. One at a time. */
export function send(uid: string, leaving = false): Promise<void> {
  if (sending && !leaving) return sending;
  const run = sendAll(uid, leaving).then(() => { failures = 0; }, (error) => {
    if (error instanceof NoDiary) return setState(uid, 'none');
    failures++;
  }).finally(() => {
    if (sending === run) sending = null;
    const unsent = visit?.uid === uid && visit.lines.length > visit.sent;
    if ((failures || unsent) && getActiveUserScopeId() === uid && getDiaryState(uid) !== 'none') {
      sendTimer ??= setTimeout(() => void send(uid), Math.min(SEND_AFTER_MS * 2 ** failures, RETRY_AT_MOST_MS));
    }
  });
  sending = run;
  return run;
}

async function sendAll(uid: string, leaving: boolean) {
  clearTimeout(sendTimer);
  sendTimer = undefined;
  if (getDiaryState(uid) === 'checking') {
    if (leaving) return; // It is safe in this browser, and there may be no time for two requests.
    await ask(uid);
  }
  if (getDiaryState(uid) !== 'on' || getActiveUserScopeId() !== uid) return;
  keep();
  const mine = visit?.uid === uid ? visit : null;
  const part = mine?.part;
  const lines = mine?.lines.length ?? 0;
  const current = mine && lines > mine.sent ? currentPack(mine) : null;
  const currentName = mine && nameOf(mine);
  const slots = slotNames(uid).flatMap((name) => (name === currentName ? [] : readSlot(uid, name) ?? []));
  const own = currentName ? { name: currentName, text: readSlotText(currentName) } : null;
  // The newest lines go first. When there is little time, they matter most.
  const packs = [...(current ? [{ ...own!, pack: current }] : []), ...slots];
  for (let from = 0, atOnce = PACKS_AT_ONCE; from < packs.length;) {
    let batch = packs.slice(from, from + atOnce);
    if (leaving) {
      let size = 0;
      batch = batch.filter(({ pack }) => (size += pack[6].length + 200) < LAST_WORDS);
      if (!batch.length) return;
    }
    let answer: unknown;
    try {
      answer = await askDiary<unknown>(uid, 'save', { packs: batch.map(({ pack }) => pack) }, leaving);
    } catch (error) {
      if (!(error instanceof Refused) || leaving) throw error;
      if (atOnce > 1) {
        atOnce = 1; // One of them is damaged. It must not hold up the others, so now they go one by one.
        continue;
      }
      answer = 'refused';
    }
    const isCurrent = batch[0].pack === current;
    if (answer === 'forgotten' || (answer === 'refused' && isCurrent)) {
      // The diary was deleted in another tab or on another device. Lines from before must not come back.
      if (visit === mine) visit = null;
    } else if (answer !== 'on' && answer !== 'refused') {
      return setState(uid, asDiaryState(answer));
    }
    if (isCurrent && visit && visit === mine && visit.part === part) visit.sent = lines;
    // Only what was sent goes. Another tab may have written more in the meantime.
    batch.forEach(({ name, text }) => { if (readSlotText(name) === text) store(name, null); });
    if (leaving) return;
    from += atOnce;
  }
}

/** The person's own choice. "No" also throws away what was not sent yet. */
export async function chooseDiary(uid: string, allow: boolean): Promise<void> {
  setState(uid, asDiaryState(await askDiary(uid, 'choose', { allow })));
}

/** Deletes the whole diary, here and in the database. What they do from now on starts a new one. */
export async function forgetDiary(uid: string): Promise<void> {
  await sending;
  await askDiary(uid, 'forget');
  if (getActiveUserScopeId() !== uid) return;
  slotNames(uid).forEach((name) => store(name, null));
  if (visit?.uid === uid) visit = null;
}

/** Once for each visit: finds out where a person stands, sends what waited in this browser, and tidies. */
export async function openDiary(uid: string): Promise<void> {
  await send(uid);
  // Also when nothing new is written, because the vault can be turned on after the diary was turned off.
  if (['on', 'off', 'full'].includes(getDiaryState(uid))) await tidyDiary(uid).catch(() => { /* The next visit tries again. */ });
}

let started = false;
export function startDiary(): void {
  if (started || !isCloudSyncConfigured()) return;
  started = true;
  setGuess(guessOf);
  setDiaryKeeper({
    take,
    settle: async () => {
      keep();
      const uid = getActiveUserScopeId();
      if (uid) await send(uid);
    }
  });
  onVaultLocking(keep);
  onAccountLeft(() => {
    visit = known = null;
    failures = 0;
    clearTimeout(keepTimer);
    clearTimeout(sendTimer);
    keepTimer = sendTimer = undefined;
    listeners.forEach((listener) => listener());
  });
  window.addEventListener('pagehide', leave);
  window.addEventListener('online', () => {
    const uid = getActiveUserScopeId();
    failures = 0;
    if (uid) void send(uid);
  });
}
