import { useEffect, useRef, useState } from 'react';
import { useSpeechToText } from '../../../core/voice/useSpeechToText';
import { parseSpokenReminder } from '../../../core/voice/voiceCleaner';
import { evaluateDuplicateReminder } from '../../../domain/reminders/dedupe';
import { parseReminderDraft } from '../../../domain/reminders/parseReminder';
import { formatScheduleSummary, toIsoDate } from '../../../domain/reminders/schedule';
import type {
  CategoryFeedbackAction,
  ReminderCategory,
  ReminderItem,
  ReminderSchedule,
  ReminderTag
} from '../../../domain/reminders/types';
import type { PendingDuplicateConflict } from '../components/DuplicateConflictModal';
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

type SavedReminders = Pick<
  ReturnType<typeof useReminders>,
  'reminders' | 'addReminder' | 'mergeDuplicateReminder' | 'restoreOriginalReminder' | 'addSubReminder'
>;

/** Tells the model on this device what became of a category, so that it guesses better. */
type LearnCategory = (choice: {
  title: string;
  category: ReminderCategory;
  action: CategoryFeedbackAction;
  updatedAt?: number;
}) => Promise<void>;

export type ReminderDraft = ReturnType<typeof useReminderDraft>;

/** Something to say that goes away by itself after `stays` milliseconds. */
function useShortNotice<T>(stays: number) {
  const [notice, setNotice] = useState<T | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timerId = window.setTimeout(() => setNotice(null), stays);
    return () => window.clearTimeout(timerId);
  }, [notice, stays]);
  return [notice, setNotice] as const;
}

/**
 * The reminder that is being written in the line on top of the page: its words, what was chosen
 * for it, and what there is to say once it is added.
 */
export function useReminderDraft(saved: SavedReminders, learnCategory: LearnCategory) {
  const { reminders, addReminder, mergeDuplicateReminder, restoreOriginalReminder, addSubReminder } = saved;
  const [title, setTitle] = useState('');
  const [tag, setTag] = useState<ReminderTag>('General');
  const [category, setCategory] = useState<ReminderCategory | null>(null);
  const [sourceNote, setSourceNote] = useState<SourceNote | null>(null);
  const [schedule, setSchedule] = useState<ReminderSchedule | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const [duplicate, setDuplicate] = useState<WaitingDuplicate | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useShortNotice<string>(6000);
  const [stepNotice, setStepNotice] = useShortNotice<{ childTitle: string; parentTitle: string }>(5000);
  const [parsedNotice, setParsedNotice] = useShortNotice<{
    id: string;
    rawTitle: string;
    savedTitle: string;
    schedSummary: string;
  }>(8000);

  const lastSuggestedCategory = useRef<{ title: string; category: ReminderCategory } | null>(null);
  const categoryFeedback = useRef<ReminderItem['categoryFeedback']>(null);

  const voice = useSpeechToText({
    continuous: false,
    onInterim: (interim) => {
      setTitle(interim.slice(0, 140));
    },
    onFinal: (spoken) => {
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
        setTag(parsed.tag);
      }
    }
  });

  const reset = () => {
    categoryFeedback.current = null;
    lastSuggestedCategory.current = null;
    setTitle('');
    setTag('General');
    setCategory(null);
    setSourceNote(null);
    setSchedule(null);
    setScheduleOpen(false);
  };

  const submit = () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const parsed = !schedule ? parseReminderDraft(cleanTitle) : null;
    const finalTitle = parsed ? parsed.title : cleanTitle;
    const finalSchedule = schedule ?? parsed?.schedule ?? null;
    const finalTag = tag !== 'General' ? tag : (parsed?.tag ?? tag);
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
      mergeDuplicateReminder(decision.existing.id, {
        schedule: decision.nextSchedule,
        tag: finalTag,
        category,
        sourceNote,
        categoryFeedback: feedback
      });
      setParsedNotice(null);
      const when = formatScheduleSummary(decision.nextSchedule);
      if (decision.reason === 'same-schedule') {
        setDuplicateNotice(`“${decision.existing.title}” is already in your list.`);
      } else if (decision.reason === 'newer-date') {
        setDuplicateNotice(`Updated “${decision.existing.title}” from an older date to ${when}.`);
      } else if (decision.reason === 'more-info') {
        setDuplicateNotice(`Updated existing “${decision.existing.title}” to ${when}.`);
      } else {
        setDuplicateNotice(`Kept existing “${decision.existing.title}”${when ? ` (${when})` : ''}.`);
      }
      reset();
      return;
    }

    setDuplicateNotice(null);
    const createdId = addReminder(finalTitle, finalTag, finalSchedule, category, sourceNote, feedback);
    if (createdId && parsed?.schedule && parsed.didStrip) {
      setParsedNotice({
        id: createdId,
        rawTitle: parsed.rawTitle,
        savedTitle: finalTitle,
        schedSummary: formatScheduleSummary(parsed.schedule)
      });
    } else {
      setParsedNotice(null);
    }
    reset();
  };

  /** Puts the words back as they were typed, with the day and time still in them. */
  const keepOriginalWords = () => {
    if (!parsedNotice) return;
    restoreOriginalReminder(parsedNotice.id, parsedNotice.rawTitle);
    setParsedNotice(null);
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
    addSubReminder(parentId, cleanTitle);
    reset();
    setStepNotice({ childTitle: cleanTitle, parentTitle });
  };

  const settleDuplicate = (notice: string) => {
    setDuplicateNotice(notice);
    setDuplicate(null);
    reset();
  };

  /** The three answers to "this one is there already", and leaving the question open. */
  const answerDuplicate = {
    keepExisting: () => {
      if (duplicate) settleDuplicate(`Kept existing “${duplicate.existing.title}”.`);
    },
    takeNew: () => {
      if (!duplicate) return;
      mergeDuplicateReminder(duplicate.existing.id, {
        schedule: duplicate.incoming.schedule,
        tag: duplicate.incoming.tag,
        category: duplicate.category,
        sourceNote: duplicate.sourceNote,
        categoryFeedback: duplicate.feedback
      });
      const when = formatScheduleSummary(duplicate.incoming.schedule);
      settleDuplicate(`Updated “${duplicate.existing.title}”${when ? ` to ${when}` : ''}.`);
    },
    keepBoth: () => {
      if (!duplicate) return;
      const { incoming } = duplicate;
      addReminder(
        incoming.title,
        incoming.tag,
        incoming.schedule,
        duplicate.category,
        duplicate.sourceNote,
        duplicate.feedback
      );
      settleDuplicate(`Kept both reminders for “${incoming.title}”.`);
    },
    cancel: () => setDuplicate(null)
  };

  return {
    title,
    setTitle,
    tag,
    setTag,
    category,
    clearCategory,
    sourceNote,
    setSourceNote,
    schedule,
    setSchedule,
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
    duplicateNotice,
    dismissDuplicateNotice: () => setDuplicateNotice(null),
    parsedNotice,
    dismissParsedNotice: () => setParsedNotice(null),
    keepOriginalWords,
    stepNotice,
    dismissStepNotice: () => setStepNotice(null)
  };
}
