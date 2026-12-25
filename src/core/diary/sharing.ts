import type { DiaryAction, DiaryDetails } from '../../domain/diary/actions';
import { countWords, noteLength } from '../../domain/diary/facts';
import { record, recordWhenQuiet, safely } from './record';

/** What a person can do with a shared note. The app asks the server for more by itself. */
const ACTIONS: Record<string, DiaryAction> = {
  invite: 'share.invite', accept: 'share.accept', decline: 'share.refuse', permission: 'share.access',
  revoke: 'share.stop', leave: 'share.leave', combine: 'share.join', delete: 'share.tidy', delete_all: 'share.erase'
};
/** After a longer pause, writing on is another sitting. */
const PAUSE_MS = 120_000;
let writing: { id: string; since: number } | null = null;

/** Writes a line in the action diary once the server has done it. Never with whom. */
export const recordSharing = safely((action: string, args: object, answer: unknown) => {
  const { id, source, access, others } = args as {
    id?: string; source?: string; access?: DiaryDetails['access']; others?: object;
  };
  // Saves come every few seconds while someone writes.
  if (action === 'document' && id) {
    if (writing?.id !== id) writing = { id, since: Date.now() };
    const seconds = (Date.now() - writing.since) / 1000;
    recordWhenQuiet('share-edit', () => {
      writing = null;
      record('share.edit', id, { seconds });
    }, PAUSE_MS);
  }
  if (!Object.hasOwn(ACTIONS, action)) return;
  record(ACTIONS[action], id ?? (typeof answer === 'string' ? answer : null), {
    note: source, access, count: others && Object.keys(others).length + 1
  });
});

/** They open the news about shared notes, with this many that they had not seen. */
export const recordedNews = (count: number, open: () => void) => () => {
  record('share.news', null, { count });
  open();
};

/** Sharing had ended, and they kept its text as a note of their own. */
export const recordKept = safely((id: string, title: string, html: string) =>
  record('note.add', id, { words: countWords(title), chars: noteLength(html), how: 'shared' }));
