import { cleanReminderTitle, detectDateAndTag, detectRepeat, parseReminderDraft } from './parseReminder';
import type { ReminderSchedule } from './types';

/** What stands in the line to add. A day that was chosen counts instead of what the words say. */
interface Written {
  title: string;
  schedule: ReminderSchedule | null;
}

/** Speech writes "5 p.m." and "um". Nobody types it that way, and "5 p.m." would not be understood. */
const asTyped = (spoken: string) =>
  spoken
    .replace(/\b(\d{1,2}(?::\d{2})?)\s*([ap])\.?\s?m\.?(?=\s|$|[,.!?])/gi, '$1$2m')
    .replace(/\b(?:[Uu]h+|[Uu]m+|[Hh]mm+)\b[,.]?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The words without the day in them, going on in the middle of a sentence. */
function withoutDay(words: string): string {
  const rest = cleanReminderTitle(words);
  const isName = words.includes(rest.split(' ')[0]);
  return isName ? rest : rest.charAt(0).toLowerCase() + rest.slice(1);
}

/**
 * Adds what was said to the words that are there, as if it was typed behind them. So a day in one
 * and a time in the other are understood together. Only when a day was chosen before, the one that is
 * said now takes its place, because then the words are not asked for it.
 */
export function addSpoken({ title, schedule }: Written, spoken: string, now: Date): Written {
  const words = asTyped(spoken);
  const heard = schedule && parseReminderDraft(words, now).schedule;
  const add = (more: string) => `${title.trim()} ${more}`.trim();
  if (!schedule || !heard) return { title: add(words), schedule };

  const { date, time } = detectDateAndTag(words, now);
  const { repeat } = detectRepeat(words);
  // Only a time or only a rhythm was said. The day that is there stays.
  const changed = repeat === 'none' ? schedule : { date: schedule.date, time: schedule.time, repeat };
  return { title: add(withoutDay(words)), schedule: date ? heard : { ...changed, time: time ?? changed.time } };
}
