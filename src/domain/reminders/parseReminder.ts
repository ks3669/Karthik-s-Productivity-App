import { titleFrom } from '../notes/title';
import { findWhen, takeOut, type Place } from './findWhen';
import { toIsoDate } from './schedule';
import type { ReminderSchedule } from './types';

/** Remove page markers and conversational filler from one line of captured text. */
export function cleanConversationalNoiseLine(line: string): string {
  const withoutTrailing = line.trimEnd();
  if (!withoutTrailing) return '';
  if (/^\s*(?:page\s+\d+(?:\s+of\s+\d+)?|\d+\s*\/\s*\d+)\s*$/i.test(withoutTrailing)) {
    return '';
  }

  let s = withoutTrailing
    // Strip parenthetical hype/filler tokens like (super imp!!), (lol), (idk)
    .replace(/\s*\((?:super\s+imp(?:ortant)?|very\s+imp(?:ortant)?|imp(?:ortant)?|lol|lmao|idk|fyi)[!.\s]*\)/gi, '')
    // Normalize stacked exclamation/question punctuation before trimming emotions
    .replace(/!!+/g, '!')
    .replace(/\?\?+/g, '?')
    // Drop conversational hedge/filler prefixes at line start
    .replace(/^\s*(?:oh\s+yeah|yeah|ok\s+so|okay\s+so|btw|anyway|uh|um)[,\s]+/i, '')
    // Drop inline lol/lmao/idk tokens
    .replace(/\b(?:lol|lmao|idk)\b[,!.\s]*/gi, ' ')
    // Convert "oops forgot #2 ->", "dont forget ->", "remind me to" into crisp TODO marker
    .replace(
      /^\s*(?:oops(?:\s+forgot(?:\s*#?\d+)?)?|don'?t\s+forget|remember\s+to|remind\s+me\s+to)\s*(?:->|:|-+)?\s*/i,
      'TODO: '
    )
    // Normalize loud URGENT! prefix cleanly
    .replace(/^\s*URGENT[!:\s-]+/i, 'URGENT: ')
    // Strip single trailing conversational ! when not needed
    .replace(/!\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Keep markdown/todo markers clean
  s = s.replace(/^TODO:\s*->\s*/i, 'TODO: ');
  return s;
}

const isUrgent = (words: string) => /\b(?:urgent|asap|exam|final|overdue|critical)\b/i.test(words);

function tagOf(words: string): 'General' | 'Today' | 'Urgent' {
  if (isUrgent(words)) return 'Urgent';
  return /\btoday\b/i.test(words) ? 'Today' : 'General';
}

export interface ParsedReminderDraft {
  /** The typed words without the ones that say when (never empty). */
  title: string;
  /** Original trimmed user input (used for 1-click "Keep original" undo). */
  rawTitle: string;
  /** True when something was taken out of the words. */
  didStrip: boolean;
  /** Parsed schedule (date, time, and/or repeat), or null when nothing explicit was found. */
  schedule: ReminderSchedule | null;
  tag: 'General' | 'Today' | 'Urgent';
}

/** "Remind me to" is said to the app. It is not part of what there is to do. */
function askedAt(words: string): Place | null {
  const [asked] = /^\s*remind\s+me\s+(?:to|that|about)\s+(?=\S)/i.exec(words) ?? [];
  return asked ? [0, asked.length] : null;
}

const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

/**
 * Single canonical parser for typed and spoken reminders.
 * Returns both the title and the resolved schedule (with repeat + safe
 * next-day rollover when only a past clock time is typed).
 */
export function parseReminderDraft(raw: string, refDate = new Date()): ParsedReminderDraft {
  const rawTitle = raw.replace(/\s+/g, ' ').trim();
  if (!rawTitle) {
    return { title: '', rawTitle: '', didStrip: false, schedule: null, tag: 'General' };
  }

  const { date, time, repeat, weeklyDays, places } = findWhen(rawTitle, refDate);
  const asked = askedAt(rawTitle);
  const out = asked ? [asked, ...places] : places;
  const rest = out.length > 0 ? takeOut(rawTitle, out) : rawTitle;
  // "Tomorrow 8pm" has nothing else to say, so it is the title as well.
  const didStrip = out.length > 0 && /[\p{L}\p{N}]/u.test(rest);
  const title = didStrip ? titleFrom(rest) : rawTitle;
  const tag = tagOf(rawTitle);
  if (!date && !time && repeat === 'none') return { title, rawTitle, didStrip, schedule: null, tag };

  const isOver = time !== null && minutesOf(time) <= refDate.getHours() * 60 + refDate.getMinutes();
  const inDays = (days: number) =>
    toIsoDate(new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + days));
  /** The first day of something for which no day was named. */
  const firstDay = () => {
    if (weeklyDays?.length) {
      const away = weeklyDays.map((day) => (day - refDate.getDay() + 7) % 7 || (isOver ? 7 : 0));
      return inDays(Math.min(...away));
    }
    if (time) return inDays(isOver ? 1 : 0);
    // Without a first day, these two would never come. The others know their days without one.
    return repeat === 'weekly' || repeat === 'yearly' ? inDays(0) : null;
  };

  return {
    title,
    rawTitle,
    didStrip,
    schedule: { date: date ?? firstDay(), time, repeat, ...(weeklyDays && { weeklyDays }) },
    tag
  };
}
