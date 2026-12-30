import { titleFrom } from '../notes/title';
import { isOver, onItsFirstDay } from './choosing';
import { findWhen, takeOut } from './findWhen';
import { addDays } from './occurrence';
import { createEmptySchedule, toIsoDate } from './schedule';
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
const ASKED = /^\s*remind\s+me\s+(?:to|that|about)\s+(?=\S)/i;

/**
 * Single canonical parser for typed and spoken reminders.
 * Returns both the title and the resolved schedule (with repeat + safe
 * next-day rollover when only a past clock time is typed). `day` (YYYY-MM-DD) is the one it is for when the
 * words name none, as when somebody writes on one day of the calendar.
 */
export function parseReminderDraft(raw: string, refDate = new Date(), day: string | null = null): ParsedReminderDraft {
  const rawTitle = raw.replace(/\s+/g, ' ').trim();
  if (!rawTitle) {
    return { title: '', rawTitle: '', didStrip: false, schedule: null, tag: 'General' };
  }

  const { places, ...when } = findWhen(rawTitle, refDate);
  // First the day, because it can stand in between: "remind me tomorrow to call mom".
  const rest = (places.length > 0 ? takeOut(rawTitle, places) : rawTitle).replace(ASKED, '');
  // "Tomorrow 8pm" has nothing else to say, so it is the title as well.
  const didStrip = rest !== rawTitle && /[\p{L}\p{N}]/u.test(rest);
  const title = didStrip ? titleFrom(rest) : rawTitle;
  const tag = tagOf(rawTitle);
  const { date, time, repeat, weeklyDays } = when;
  if (!date && !time && repeat === 'none') {
    return { title, rawTitle, didStrip, schedule: day ? { ...createEmptySchedule(), date: day } : null, tag };
  }

  // Without a named day it begins with its next turn. The other rhythms know their days without one.
  const needsDay = time !== null || weeklyDays || repeat === 'weekly' || repeat === 'yearly';
  const next = day ?? toIsoDate(addDays(refDate, isOver(time, refDate) ? 1 : 0));
  const schedule = date || !(needsDay || day) ? when : onItsFirstDay({ ...when, date: next });
  return { title, rawTitle, didStrip, schedule, tag };
}
