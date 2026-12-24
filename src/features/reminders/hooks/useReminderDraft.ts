import { useEffect, useMemo, useRef, useState } from 'react';
import { useSpeechToText } from '../../../core/voice/useSpeechToText';
import { parseSpokenReminder } from '../../../core/voice/voiceCleaner';
import { evaluateDuplicateReminder } from '../../../domain/reminders/dedupe';
import { parseReminderDraft } from '../../../domain/reminders/parseReminder';
import { formatScheduleSummary, toIsoDate } from '../../../domain/reminders/schedule';
import { addSpoken } from '../../../domain/reminders/spokenWords';
import type {
  CategoryFeedbackAction,
  ReminderCategory,
  ReminderItem,
  ReminderSchedule,
  ReminderTag
} from '../../../domain/reminders/types';
import type { PendingDuplicateConflict } from '../components/DuplicateConflictModal';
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
};

type SavedReminders = Pick<ReturnType<typeof useReminders>, 'reminders' | 'addReminder' | 'restoreOriginalReminder'>;

/** What becomes of a new reminder is said in the quiet line at the bottom. */
interface DraftOptions {
  say: Parameters<typeof useReminderChanges>[1]['say'];
  /** Lights up rows, so that the eye finds them. */
  light: (ids: string[]) => void;
  changes: ReminderChanges;
  learnCategory: LearnCategory;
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
export function useReminderDraft(saved: SavedReminders, { say, light, changes, learnCategory }: DraftOptions) {
  const { reminders, addReminder, restoreOriginalReminder } = saved;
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
  const [schedule, setSchedule] = useState<ReminderSchedule | null>(null);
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

  /** A whole reminder that was said into an empty line. */
  const takeSpoken = (spoken: string) => {
    const parsed = parseSpokenReminder(spoken);
    if (parsed.title) {
      setTitle(parsed.title);
    }
    if (parsed.date || parsed.time) {
      setSchedule({
        date: parsed.date || toIsoDate(new Date()),
        time: parsed.time,
        repeat: 'none'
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
      setTitle(`${wordsBefore.current} ${interim}`.trim().slice(0, 140));
    },
    onFinal: (spoken) => {
      const before = { title: wordsBefore.current, schedule };
      if (!before.title) return takeSpoken(spoken);
      const together = addSpoken(before, spoken, new Date());
      setTitle(together.title.slice(0, 140));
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
  };

  /** What the words mean. A day chosen in the calendar counts instead of the words. */
  const meant = useMemo(
    () => (title.trim() && !schedule ? parseReminderDraft(title) : null),
    [title, schedule]
  );

  /** Adds what is in the line, or other words, for example the ones nothing was found for. */
  const submit = (words: string = title) => {
    const cleanTitle = words.trim();
    if (!cleanTitle) return;
    const parsed = !schedule ? parseReminderDraft(cleanTitle) : null;
    const finalTitle = parsed ? parsed.title : cleanTitle;
    const finalSchedule = schedule ?? parsed?.schedule ?? null;
    const finalTag = tag ?? parsed?.tag ?? 'General';
    let feedback = categoryFeedback.current ?? null;
    const suggested = lastSuggestedCategory.current;
    // Record soft `ignored` signal when a category suggestion was visible
    // for this exact title and the user submitted without clicking Apply or Dismiss.
    if (!feedback && !category && suggested && suggested.title === cleanTitle) {
      feedback = { s: 'ignored', c: suggested.category, t: Date.now() };
      void learnCategory({
        title: finalTitle,
        category: suggested.category,
        action: 'ignored',
        updatedAt: feedback.t
      });
    }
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
        feedback
      });
      return;
    }

    if (decision.kind === 'auto-replace') {
      const { existing, nextSchedule } = decision;
      const when = formatScheduleSummary(nextSchedule);
      const words = {
        'same-schedule': `“${existing.title}” is already in your list.`,
        'newer-date': `Updated “${existing.title}” from an older date to ${when}.`,
        'more-info': `Updated existing “${existing.title}” to ${when}.`,
        'keep-existing-richer': `Kept existing “${existing.title}”${when ? ` (${when})` : ''}.`
      }[decision.reason];
      const news = { schedule: nextSchedule, tag: finalTag, category, sourceNote, categoryFeedback: feedback };
      changes.merge(existing, news, words);
      reset();
      return;
    }

    const id = addReminder(finalTitle, finalTag, finalSchedule, category, sourceNote, feedback);
    const readFromWords = Boolean(parsed?.schedule && parsed.didStrip);
    if (id) {
      changes.added(
        { id, title: finalTitle, tag: finalTag, completed: false, schedule: finalSchedule, subReminders: [] },
        // Puts the words back as they were typed, with the day and time still in them.
        parsed && readFromWords
          ? {
              label: 'Keep original',
              run: () => {
                restoreOriginalReminder(id, parsed.rawTitle);
                say('Kept the way you typed it');
              }
            }
          : undefined
      );
    }
    setOffersAlerts(readFromWords);
    reset();
  };

  const clearCategory = () => {
    setCategory(null);
    categoryFeedback.current = null;
  };

  const takeSuggestion = (next: {
    schedule?: ReminderSchedule | null;
    category?: ReminderCategory | null;
  }) => {
    if (next.schedule !== undefined) {
      setSchedule(next.schedule);
      setScheduleOpen(false);
    }
    if (next.category !== undefined) {
      setCategory(next.category);
      if (next.category) {
        const nowMs = Date.now();
        categoryFeedback.current = { s: 'applied', c: next.category, t: nowMs };
        lastSuggestedCategory.current = null;
        void learnCategory({
          title,
          category: next.category,
          action: 'applied',
          updatedAt: nowMs
        });
      }
    }
  };

  const dismissSuggestion = (suggested: ReminderCategory | null) => {
    lastSuggestedCategory.current = null;
    if (suggested) {
      void learnCategory({ title, category: suggested, action: 'dismissed' });
    }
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
    reset();
  };

  /** The three answers to "this one is there already", and leaving the question open. */
  const answerDuplicate = {
    keepExisting: settle(({ existing }) => changes.pointTo(existing.id, `Kept existing “${existing.title}”.`)),
    takeNew: settle(({ existing, incoming, category, sourceNote, feedback }) => {
      const when = formatScheduleSummary(incoming.schedule);
      const news = { schedule: incoming.schedule, tag: incoming.tag, category, sourceNote, categoryFeedback: feedback };
      changes.merge(existing, news, `Updated “${existing.title}”${when ? ` to ${when}` : ''}.`);
    }),
    keepBoth: settle(({ existing, incoming, category, sourceNote, feedback }) => {
      const { title, tag, schedule } = incoming;
      const id = addReminder(title, tag, schedule, category, sourceNote, feedback);
      if (!id) return;
      const added = { id, title, tag, schedule, completed: false, subReminders: [] };
      changes.added(added, undefined, `Kept both reminders for “${title}”.`);
      light([existing.id, id]);
    }),
    cancel: () => setDuplicate(null)
  };

  return {
    title,
    setTitle,
    tag: tag ?? meant?.tag ?? 'General',
    setTag,
    category,
    clearCategory,
    sourceNote,
    setSourceNote,
    schedule,
    setSchedule,
    /** The day and time it gets: the chosen one, or what the words say. */
    when: schedule ?? meant?.schedule ?? null,
    scheduleOpen,
    setScheduleOpen,
    voice,
    submit,
    takeSuggestion,
    dismissSuggestion,
    rememberSuggestion,
    addAsStep,
    duplicate,
    answerDuplicate,
    offersAlerts,
    dismissAlertsOffer: () => setOffersAlerts(false)
  };
}
