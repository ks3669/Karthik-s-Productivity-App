import { useEffect, useRef } from 'react';
import { countWords } from '../../domain/diary/facts';
import { SHARED_NOTE_ID_PREFIX } from '../contributions/sharedSearchCache';
import { forgetQuiet, record, recordWhenQuiet, safely } from './record';
import { where } from './where';

/** Shared notes have another id in a search than in the rest of the app. */
const realId = ({ id }: { id: string }) => (id.startsWith(SHARED_NOTE_ID_PREFIX) ? id.slice(SHARED_NOTE_ID_PREFIX.length) : id);

/** Notes that they searched, and how much was found. Never what they searched for. */
export function useSearchDiary(
  query: string, tasks: readonly { id: string }[], notes: readonly { id: string }[]
): void {
  const text = query.trim();
  const mine = useRef<typeof where.found>(null);
  useEffect(safely(() => {
    if (text) {
      where.found = mine.current = { tasks: tasks.map(({ id }) => id), notes: notes.map(realId) };
    } else if (where.found === mine.current) {
      where.found = null;
    }
  }), [text, tasks, notes]);

  useEffect(() => {
    if (!text) return forgetQuiet('search');
    const from = where.command ? 'command' : undefined;
    recordWhenQuiet('search', () => record('search.run', null, {
      words: countWords(text), results: (mine.current?.tasks.length ?? 0) + (mine.current?.notes.length ?? 0),
      screen: where.screen, from
    }));
  }, [text]);

  useEffect(() => () => {
    if (where.found === mine.current) where.found = null;
  }, []);
}
