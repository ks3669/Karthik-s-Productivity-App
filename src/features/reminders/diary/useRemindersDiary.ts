import { useEffect, useLayoutEffect, useRef } from 'react';
import { detailsJustNow, onDiaryBreak, record, safely, type DiaryBreak } from '../../../core/diary/record';
import { justNow, secondsSince, where } from '../../../core/diary/where';
import { countWords } from '../../../domain/diary/facts';
import { currentSprintStep } from '../../../domain/reminders/sprint';
import { factsById, page, type PageNow } from './page';
import { closePart, openPart } from './rowPart';

/** Fewer letters than this were hardly the start of a task. */
const FEWEST_LETTERS = 3;

/**
 * Writes down what people do on the Reminders page that does not change a task itself: looking for the
 * right one, starting a round, leaving a task half written. It only watches what the page shows, so the
 * page needs a single line for all of it.
 */
export function useRemindersDiary(now: PageNow): void {
  const last = useRef<PageNow | null>(null);
  useLayoutEffect(() => { page.now = now; });
  useEffect(safely(() => {
    const was = last.current;
    last.current = now;
    if (!was) return;
    watchDraft(was, now);
    watchLists(was, now);
    watchRounds(was, now);
  }));
  useEffect(() => {
    const stop = onDiaryBreak(finish);
    return () => {
      stop();
      safely(finish)('leave');
      page.now = null;
    };
  }, []);
}

/** The page is left, or may never come back. Whatever is still going on gets its line now. */
function finish(why: DiaryBreak): void {
  const { part } = page;
  if (why === 'hide') {
    if (part?.part !== 'date' || !part.count) return;
    closePart();
    return openPart(part.id, 'date');
  }
  closePart();
  if (!page.now) return;
  if (page.now.ignitionId) endTry(page.now.ignitionId);
  if (page.now.sprint) endSprint(page.now);
  dropDraft();
  // The page itself can still be up for a moment, while it fades out.
  page.now = { ...page.now, ignitionId: null, sprint: null };
}

function watchDraft({ draft: was }: PageNow, { draft }: PageNow): void {
  const title = draft.title.trim();
  if (!title) return dropDraft();
  if (title === was.title.trim()) return;
  page.draft ??= { since: Date.now(), how: 'typed', words: 0, letters: 0 };
  if (draft.voice.listening) page.draft.how = 'voice';
  page.draft.words = Math.max(page.draft.words, countWords(title));
  page.draft.letters = Math.max(page.draft.letters, title.length);
}

function dropDraft(): void {
  const { draft } = page;
  page.draft = null;
  if (draft && draft.letters >= FEWEST_LETTERS) {
    record('draft.drop', null, {
      kind: 'task', how: draft.how, words: draft.words, seconds: secondsSince(draft.since)
    });
  }
}

function watchLists(was: PageNow, now: PageNow): void {
  const onOff = (isOpen: boolean) => ({ to: isOpen ? 'on' as const : 'off' as const });
  // A link to a task opens the list that it stands in by itself.
  const wasLed = justNow(where.jumpedAt);
  if (now.displayMode !== was.displayMode && !wasLed) {
    record('list.layout', null, { layout: now.displayMode === 'agenda' ? 'week' : 'list' });
  }
  if (now.doneOpen !== null && was.doneOpen !== null && now.doneOpen !== was.doneOpen && !wasLed) {
    record('list.done', null, onOff(now.doneOpen));
  }
  if (now.mirrorOpen !== was.mirrorOpen) record('list.mirror', null, onOff(now.mirrorOpen));
  if (now.binOpen && !was.binOpen) record('bin.open', null, { kind: 'task', count: now.binCount });
}

function watchRounds(was: PageNow, now: PageNow): void {
  if (now.ignitionId !== was.ignitionId) {
    if (was.ignitionId && page.tryFrom) endTry(was.ignitionId);
    if (now.ignitionId) {
      page.tryFrom = Date.now();
      page.doneId = null;
      const from = detailsJustNow().from ?? (now.displayMode === 'agenda' ? 'calendar' : 'list');
      record('ignite.start', now.ignitionId, { ...factsById(now.ignitionId), from });
    }
  }

  if (now.sprint === was.sprint) return;
  if (now.sprint && !was.sprint) {
    page.sprintFrom = Date.now();
    const from = now.filters.filter === 'batch' ? 'batch' : 'late_bar';
    record('sprint.start', null, { from, count: now.sprint.ids.length });
  }
  if (now.sprint && was.sprint && now.sprint.skipped > was.sprint.skipped) {
    const id = now.sprint.ids[now.sprint.index - 1];
    record('sprint.skip', id, { ...factsById(id), place: now.sprint.index });
  }
  // Once it is through, only its last window is still up.
  if (!now.sprint) endSprint(was);
  else if (isThrough(now)) endSprint(now);
}

const isThrough = ({ sprint, reminders }: PageNow) => !currentSprintStep(sprint!, reminders);

function endTry(id: string): void {
  const why = page.doneId === id ? 'done' : justNow(where.focusAt) ? 'kept_going' : 'parked';
  record('ignite.stop', id, { why, seconds: secondsSince(page.tryFrom) });
  page.tryFrom = 0;
}

function endSprint(at: PageNow): void {
  if (!page.sprintFrom) return;
  const why = isThrough(at) ? 'finished' : justNow(where.focusAt) ? 'kept_going' : 'stopped';
  const count = at.sprint!.ids.length - at.sprint!.index;
  record('sprint.stop', null, { why, count, seconds: secondsSince(page.sprintFrom) });
  page.sprintFrom = 0;
}
