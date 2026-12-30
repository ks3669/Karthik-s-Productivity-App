import { useEffect, useMemo, useRef, useState } from 'react';
import { startNote } from '../../../core/bridge/playgroundBridge';
import { useSpeechToText } from '../../../core/voice/useSpeechToText';
import { parseSpokenReminder } from '../../../core/voice/voiceCleaner';
import { evaluateDuplicateReminder } from '../../../domain/reminders/dedupe';
import { scheduleWords } from '../../../domain/reminders/inWords';
import { parseReminderDraft } from '../../../domain/reminders/parseReminder';
import { updatedWords } from '../../../domain/reminders/saidWords';
import { createEmptySchedule, toIsoDate } from '../../../domain/reminders/schedule';
import { addSpoken } from '../../../domain/reminders/spokenWords';
import { isTooLong } from '../../../domain/reminders/title';
import type {
  CategoryFeedbackAction,
  ReminderCategory,
  ReminderItem,
  ReminderSchedule,
  ReminderTag
} from '../../../domain/reminders/types';
import type { PendingDuplicateConflict } from '../components/DuplicateQuestion';
import type { ReminderChanges, useReminderChanges } from './useReminderChanges';
import type { useReminders } from './useReminders';

export interface SourceNote {
  noteId: string;
  noteTitle: string;
}

/** A new reminder that says something else than one in the list. It waits for an answer. */
type WaitingDuplicate = PendingDuplicateConflict & {
  category: ReminderCategory | null;
  sourceNote: SourceNote | null;
  feedback: ReminderItem['categoryFeedback'];
  /** Whether its words stand in the line to add, which is empty after the answer. */
  isInLine: boolean;
};

/** What can be chosen for a new one next to its words. */
interface Chosen {
  tag: ReminderTag | null;
  schedule: ReminderSchedule | null;
  /** The day it was begun for, in the calendar. It counts when neither the words nor `schedule` name another. */
  day: string | null;
  category: ReminderCategory | null;
  sourceNote: SourceNote | null;
}
const NOTHING_CHOSEN: Chosen = { tag: null, schedule: null, day: null, category: null, sourceNote: null };

type SavedReminders = Pick<ReturnType<typeof useReminders>, 'reminders' | 'addReminder'>;

/** What becomes of a new reminder is said in the quiet line at the bottom. */
interface DraftOptions {
  say: Parameters<typeof useReminderChanges>[1]['say'];
  /** Lights up rows, so that the eye finds them. */
  light: (ids: string[]) => void;
  changes: ReminderChanges;
  learnCategory: LearnCategory;
  /** Goes to Notes, where a new note opens by itself. Without it nobody is sent there. */
  openNotes?: () => void;
  /** The line is empty again, because what stood in it was added. */
  onTaken?: () => void;
}

/** Tells the model on this device what became of a category, so that it guesses better. */
type LearnCategory = (choice: {
  title: string;
  category: ReminderCategory;
  action: CategoryFeedbackAction;
  updatedAt?: number;
}) => Promise<void>;

export type ReminderDraft = ReturnType<typeof useReminderDraft>;

/** How long the page offers alerts on this computer after a reminder with a day was added. */
const OFFER_MS = 8000;

/**
 * The reminder that is being written in the line on top of the page: its words, what they mean, and
 * what was chosen for it.
 */
export function useReminderDraft(
  saved: SavedReminders,
  { say, light, changes, learnCategory, openNotes, onTaken }: DraftOptions
) {
  const { reminders, addReminder } = saved;
  const [title, setTitle] = useState('');
  /**
   * Null as long as nobody chose one. Then the words decide: "urgent" makes it urgent. One that was
   * chosen stays for the next ones, so that several urgent ones can be added in a row.
   */
  const [chosenTag, setChosenTag] = useState<ReminderTag | null>(null);
  /** Said into the microphone. It is only for this one, like a typed "urgent". */
  const [saidTag, setSaidTag] = useState<ReminderTag | null>(null);
  const tag = saidTag ?? chosenTag;
  const setTag = (next: ReminderTag | null) => {
    setChosenTag(next);
    setSaidTag(null);
  };
  const [category, setCategory] = useState<ReminderCategory | null>(null);
  const [sourceNote, setSourceNote] = useState<SourceNote | null>(null);
  const [schedule, chooseSchedule] = useState<ReminderSchedule | null>(null);
  const [day, setDay] = useState<string | null>(null);
  /** Taken away again, it has no day at all, also when it was begun for one. */
  const setSchedule = (next: ReminderSchedule | null) => {
    chooseSchedule(next);
    if (!next) setDay(null);
  };
  /** Begins one for a day of the calendar. A day in its words still counts more. */
  const startOn = (next: string | null) => {
    chooseSchedule(null);
    setDay(next);
  };
  const chosen: Chosen = { tag, schedule, day, category, sourceNote };
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const [duplicate, setDuplicate] = useState<WaitingDuplicate | null>(null);
  const [offersAlerts, setOffersAlerts] = useState(false);
  useEffect(() => {
    if (!offersAlerts) return;
    const timerId = window.setTimeout(() => setOffersAlerts(false), OFFER_MS);
    return () => window.clearTimeout(timerId);
  }, [offersAlerts]);

  const lastSuggestedCategory = useRef<{ title: string; category: ReminderCategory } | null>(null);
  const categoryFeedback = useRef<ReminderItem['categoryFeedback']>(null);

  /** Says so when these words are too long for a reminder. Nothing of them is cut, a note takes them all. */
  const needsNote = (words: string): boolean => {
    if (!isTooLong(words)) return false;
    const start = async () => {
      if (await startNote(words).catch(() => null)) openNotes?.();
      else say('That was not saved');
    };
    say('That is too long for a reminder. A note has room for all of it', {
      also: openNotes && { label: 'Start a note', run: () => void start() }
    });
    return true;
  };

  /** What somebody types or pastes into the line. */
  const write = (words: string) => {
    if (!needsNote(words)) setTitle(words);
  };

  /** A whole reminder that was said into an empty line. */
  const takeSpoken = (spoken: string) => {
    const parsed = parseSpokenReminder(spoken);
    if (parsed.title) {
      setTitle(parsed.title);
    }
    if (parsed.date || parsed.time || parsed.repeat) {
      setSchedule({
        date: parsed.date || toIsoDate(new Date()),
        time: parsed.time,
        repeat: parsed.repeat ?? 'none',
        ...(parsed.weeklyDays && { weeklyDays: parsed.weeklyDays })
      });
    }
    if (parsed.tag !== 'General') {
      setSaidTag(parsed.tag);
    }
  };

  /** What stood in the line when somebody began to speak. It stays, and what is said comes after it. */
  const wordsBefore = useRef('');
  const microphone = useSpeechToText({
    continuous: false,
    onInterim: (interim) => {
      setTitle(`${wordsBefore.current} ${interim}`.trim());
    },
    onFinal: (spoken) => {
      const before = { title: wordsBefore.current, schedule };
      if (!before.title) return takeSpoken(spoken);
      const together = addSpoken(before, spoken, new Date());
      setTitle(together.title);
      setSchedule(together.schedule);
      if (together.title === before.title) return;
      say('Added to your words', {
        undo: () => {
          setTitle(before.title);
          setSchedule(before.schedule);
        },
        // After something was heard wrong it is said once more, and then the first words have to go.
        also: { label: 'Keep only the new ones', run: () => takeSpoken(spoken) }
      });
    }
  });
  const voice = {
    ...microphone,
    toggle: () => {
      if (!microphone.listening) wordsBefore.current = title.trim();
      microphone.toggle();
    }
  };

  const reset = () => {
    // What is heard after this would come back into the empty line.
    microphone.stop();
    categoryFeedback.current = null;
    lastSuggestedCategory.current = null;
    setTitle('');
    setSaidTag(null);
    setChosenTag((chosen) => (chosen === 'General' ? null : chosen));
    setCategory(null);
    setSourceNote(null);
    setSchedule(null);
    setScheduleOpen(false);
    onTaken?.();
  };

  /** What the words mean. A day chosen in the calendar counts instead of the words. */
  const meant = useMemo(
    () => (title.trim() && !schedule ? parseReminderDraft(title, undefined, day) : null),
    [title, schedule, day]
  );
  const begunFor = useMemo(() => (day ? { ...createEmptySchedule(), date: day } : null), [day]);

  const submissionFeedback = (cleanTitle: string, finalTitle: string) => {
    const feedback = categoryFeedback.current ?? null;
    const suggested = lastSuggestedCategory.current;
    // The offer only counts if it was visible for these exact words.
    if (feedback || category || !suggested || suggested.title !== cleanTitle) return feedback;
    const t = Date.now();
    void learnCategory({ title: finalTitle, category: suggested.category, action: 'ignored', updatedAt: t });
    return { s: 'ignored', c: suggested.category, t } as const;
  };

  /**
   * Adds what is in the line. Words from somewhere else, for example the ones nothing was found for,
   * get nothing of what is chosen in the line, and the line stays as it is.
   */
  const submit = (elsewhere?: string) => {
    const isInLine = elsewhere === undefined;
    const cleanTitle = (elsewhere ?? title).trim();
    // Something said into the microphone, or searched for, can be too long as well.
    if (!cleanTitle || needsNote(cleanTitle)) return;
    const { category, sourceNote, tag: finalTag, title: finalTitle, schedule: finalSchedule, parsed } =
      prepareReminder(cleanTitle, isInLine ? chosen : NOTHING_CHOSEN);
    const feedback = isInLine ? submissionFeedback(cleanTitle, finalTitle) : null;
    const decision = evaluateDuplicateReminder(reminders, {
      title: finalTitle,
      schedule: finalSchedule
    });

    if (decision.kind === 'conflict') {
      setDuplicate({
        existing: decision.existing,
        reason: decision.reason,
        incoming: {
          title: finalTitle,
          rawTitle: parsed?.rawTitle ?? cleanTitle,
          tag: finalTag,
          schedule: finalSchedule
        },
        category,
        sourceNote,
        feedback,
        isInLine
      });
      return;
    }

    if (decision.kind === 'auto-replace') {
      const { existing, nextSchedule } = decision;
      const when = scheduleWords(nextSchedule, new Date());
      const updated = updatedWords({ ...existing, schedule: nextSchedule }, new Date());
      const words = {
        'same-schedule': `Already in your list: ${existing.title}`,
        'newer-date': updated,
        'more-info': updated,
        'keep-existing-richer': `Kept existing “${existing.title}”${when ? ` (${when})` : ''}`
      }[decision.reason];
      const news = { schedule: nextSchedule, tag: finalTag, category, sourceNote, categoryFeedback: feedback };
      changes.merge(existing, news, words);
      if (isInLine) reset();
      return;
    }

    const id = addReminder(finalTitle, finalTag, finalSchedule, category, sourceNote, feedback);
    const readFromWords = Boolean(parsed?.schedule && parsed.didStrip);
    if (id) {
      changes.added(
        { id, title: finalTitle, tag: finalTag, completed: false, schedule: finalSchedule, subReminders: [] },
        parsed && readFromWords
          ? { label: 'Keep original', run: () => changes.keepWords(id, parsed.rawTitle) }
          : undefined
      );
    }
    setOffersAlerts(readFromWords);
    if (isInLine) reset();
  };

  const clearCategory = () => {
    setCategory(null);
    categoryFeedback.current = null;
  };

  const takeCategory = (suggested: ReminderCategory) => {
    const nowMs = Date.now();
    setCategory(suggested);
    categoryFeedback.current = { s: 'applied', c: suggested, t: nowMs };
    lastSuggestedCategory.current = null;
    void learnCategory({ title, category: suggested, action: 'applied', updatedAt: nowMs });
  };

  const dismissCategory = (suggested: ReminderCategory) => {
    lastSuggestedCategory.current = null;
    void learnCategory({ title, category: suggested, action: 'dismissed' });
  };

  /** Remembers which category was offered for which words, to know later that it was passed over. */
  const rememberSuggestion = (suggested: ReminderCategory | null) => {
    const cleanTitle = title.trim();
    lastSuggestedCategory.current =
      suggested && cleanTitle ? { title: cleanTitle, category: suggested } : null;
  };

  const addAsStep = (parentId: string, parentTitle: string) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    if (!reminders.some((r) => r.id === parentId && !r.completed)) return;
    changes.addStep(parentId, parentTitle, cleanTitle);
    reset();
  };

  const settle = (answer: (asked: WaitingDuplicate) => void) => () => {
    if (!duplicate) return;
    answer(duplicate);
    setDuplicate(null);
    if (duplicate.isInLine) reset();
  };

  /** The three answers to "this one is there already", and leaving the question open. */
  const answerDuplicate = {
    keepExisting: settle(({ existing }) => changes.pointTo(existing.id, `Kept existing “${existing.title}”`)),
    takeNew: settle(({ existing, incoming: { schedule, tag }, category, sourceNote, feedback }) => {
      const news = { schedule, tag, category, sourceNote, categoryFeedback: feedback };
      changes.merge(existing, news, updatedWords({ ...existing, schedule }, new Date()));
    }),
    keepBoth: settle(({ existing, incoming, category, sourceNote, feedback }) => {
      const { title, tag, schedule } = incoming;
      const id = addReminder(title, tag, schedule, category, sourceNote, feedback);
      if (!id) return;
      const added = { id, title, tag, schedule, completed: false, subReminders: [] };
      changes.added(added, undefined, `Kept both reminders for “${title}”`);
      light([existing.id, id]);
    }),
    cancel: () => setDuplicate(null)
  };

  return {
    title,
    setTitle,
    write,
    tag: tag ?? meant?.tag ?? 'General',
    setTag,
    category,
    clearCategory,
    sourceNote,
    setSourceNote,
    schedule,
    setSchedule,
    startOn,
    /** The day and time it gets: the chosen one, what the words say, or the day it was begun for. */
    when: schedule ?? (meant ? meant.schedule : begunFor),
    scheduleOpen,
    setScheduleOpen,
    voice,
    submit,
    takeCategory,
    dismissCategory,
    rememberSuggestion,
    addAsStep,
    duplicate,
    answerDuplicate,
    offersAlerts,
    dismissAlertsOffer: () => setOffersAlerts(false)
  };
}

/** An explicit schedule wins over one found in the words. */
function prepareReminder(cleanTitle: string, { schedule, day, tag, category, sourceNote }: Chosen) {
  const parsed = schedule ? null : parseReminderDraft(cleanTitle, undefined, day);
  return {
    title: parsed?.title ?? cleanTitle,
    schedule: schedule ?? parsed?.schedule ?? null,
    tag: tag ?? parsed?.tag ?? 'General',
    parsed, category, sourceNote
  };
}
