import {
  cleanConversationalNoiseLine,
  cleanReminderTitle,
  detectDateAndTag,
  parseReminderDraft
} from '../../domain/reminders/parseReminder';
import { toIsoDate } from '../../domain/reminders/schedule';
import type { ReminderSchedule, RepeatFrequency } from '../../domain/reminders/types';

export interface ParsedSpokenReminder {
  title: string;
  date: string | null;
  time: string | null;
  tag: 'General' | 'Today' | 'Urgent';
  /** Only there when it comes again, as in "every Monday" or "daily". */
  repeat?: Exclude<RepeatFrequency, 'none'>;
  /** The weekdays it comes on, 0 (Sun) to 6 (Sat), when they were named. */
  weeklyDays?: number[];
}

/** When it will come, to say so before it is saved. Without a day or a rhythm it counts for today. */
export function heardSchedule({ date, time, repeat, weeklyDays }: ParsedSpokenReminder, now: Date): ReminderSchedule {
  return {
    date: date ?? (repeat ? null : toIsoDate(now)),
    time,
    repeat: repeat ?? 'none',
    ...(weeklyDays && { weeklyDays })
  };
}

/** Whether the words also said when, so that they are more than a name. */
export const saysWhen = ({ date, time, repeat }: ParsedSpokenReminder) => Boolean(date || time || repeat);

function normalizeSpokenCommon(raw: string): string {
  return (
    raw
      .replace(/\s+/g, ' ')
      // Web Speech often outputs "5 p.m." / "9 a.m." with dots — normalize so date/time rules match cleanly.
      .replace(/\b(\d{1,2}(?::\d{2})?)\s*a\.?m\.?(?=\s|$|[,.!?])/gi, '$1am')
      .replace(/\b(\d{1,2}(?::\d{2})?)\s*p\.?m\.?(?=\s|$|[,.!?])/gi, '$1pm')
      // Strip pure vocal hesitation fillers ("uh", "um", "er", "ah", "like you know")
      .replace(/\b(?:uh+|um+|er+|ah+|hmm+|you know)\b[,\s]*/gi, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
  );
}

/**
 * Pure $0 local cleaner for spoken Note dictation.
 * Converts spoken formatting cues ("new paragraph", "new line", "comma", "period", "question mark")
 * and capitalizes sentence starts without spending any AI tokens.
 */
export function cleanSpokenNoteText(raw: string): string {
  const normalized = normalizeSpokenCommon(raw);
  if (!normalized) return '';

  let s = normalized
    .replace(/\b(?:new|next)\s+paragraph\b/gi, '\n\n')
    .replace(/\b(?:new|next)\s+line\b/gi, '\n')
    .replace(/(?:\s*\n)?\s*\b(?:bullet\s+point|dash)\b\s*/gi, '\n- ')
    .replace(/\bquestion\s+mark\b/gi, '?')
    .replace(/\bexclamation\s+(?:point|mark)\b/gi, '!')
    .replace(/\b(?:full\s+stop|period)\b/gi, '.')
    .replace(/\bcomma\b/gi, ',')
    // Clean whitespace around punctuation and line breaks
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/([,.!?])(?=[A-Za-z0-9])/g, '$1 ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  // Capitalize start of text and start of each sentence / newline
  s = s.replace(/(^|[.!?]\s+|\n|-\s+)([a-z])/g, (_, prefix: string, ch: string) => {
    return `${prefix}${ch.toUpperCase()}`;
  });

  return s;
}

/**
 * Pure $0 local parser for spoken Reminder dictation.
 * Strips filler ("uh remind me to ..."), extracts due date / time / urgency tag
 * using our shared date parser, and returns a crisp reminder title.
 */
export function parseSpokenReminder(
  raw: string,
  refDate = new Date()
): ParsedSpokenReminder {
  const normalized = normalizeSpokenCommon(raw);
  if (!normalized) {
    return { title: '', date: null, time: null, tag: 'General' };
  }

  const noiseTrimmed = cleanConversationalNoiseLine(normalized);
  const meta = detectDateAndTag(noiseTrimmed, refDate);
  const strippedTag = (cleanReminderTitle(noiseTrimmed) || noiseTrimmed)
    .replace(/\s+\b(?:urgent|asap)\b[,!.\s]*$/i, '')
    .trim();
  const cleanedTitle = strippedTag
    ? strippedTag.charAt(0).toUpperCase() + strippedTag.slice(1)
    : noiseTrimmed;

  const once = {
    title: cleanedTitle.slice(0, 140),
    date: meta.date,
    time: meta.time,
    tag: meta.tag
  };

  // The words for how often it comes are not in the title any more, so they have to be kept here.
  // It is read like a line typed on the Reminders page, so both start on the same day.
  const { schedule } = parseReminderDraft(noiseTrimmed, refDate);
  if (!schedule || schedule.repeat === 'none') return once;
  return {
    ...once,
    date: schedule.date,
    repeat: schedule.repeat,
    ...(schedule.weeklyDays && { weeklyDays: schedule.weeklyDays })
  };
}
