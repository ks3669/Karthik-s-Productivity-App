import { toIsoDate } from './schedule';
import type { ReminderSchedule, RepeatFrequency } from './types';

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

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11
};

const WEEKDAY_INDEX: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6
};

export function detectDateAndTag(line: string, refDate: Date): {
  date: string | null;
  time: string | null;
  tag: 'General' | 'Today' | 'Urgent';
} {
  const lower = line.toLowerCase();
  const tag: 'General' | 'Today' | 'Urgent' =
    /\b(urgent|asap|exam|final|overdue|critical)\b/i.test(line)
      ? 'Urgent'
      : /\btoday\b/i.test(line)
        ? 'Today'
        : 'General';

  let time: string | null = null;
  let relativeDate: string | null = null;

  const relMatch = line.match(/\bin\s+(\d{1,3})\s*(min(?:ute)?s?|hr?s?|hours?|days?)\b/i);
  if (relMatch) {
    const amount = parseInt(relMatch[1], 10);
    const unit = relMatch[2].toLowerCase();
    if (Number.isFinite(amount) && amount > 0) {
      const target = new Date(refDate.getTime());
      if (unit.startsWith('min')) {
        target.setMinutes(target.getMinutes() + amount);
        time = `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
        relativeDate = toIsoDate(target);
      } else if (unit.startsWith('h')) {
        target.setHours(target.getHours() + amount);
        time = `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
        relativeDate = toIsoDate(target);
      } else if (unit.startsWith('d')) {
        target.setDate(target.getDate() + amount);
        relativeDate = toIsoDate(target);
      }
    }
  }

  const timeMatch = !time ? line.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) : null;
  if (timeMatch) {
    let hour = parseInt(timeMatch[1], 10);
    const min = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    const period = timeMatch[3].toLowerCase();
    if (period === 'pm' && hour < 12) hour += 12;
    if (period === 'am' && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      time = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
  } else if (!time) {
    if (/\b(?:midnight)\b/i.test(lower)) time = '00:00';
    else if (/\b(?:noon|midday)\b/i.test(lower)) time = '12:00';
    else if (/\b(?:tonight)\b/i.test(lower)) time = '19:00';
    else if (/\b(?:this|tomorrow|today)?\s*morning\b/i.test(lower)) time = '09:00';
    else if (/\b(?:this|tomorrow|today)?\s*afternoon\b/i.test(lower)) time = '13:00';
    else if (/\b(?:this|tomorrow|today)?\s*evening\b/i.test(lower)) time = '18:00';
  }

  const refStart = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate()
  ).getTime();

  const resolveFutureYear = (m: number, d: number, explicitYear?: number): Date | null => {
    let y = explicitYear ?? refDate.getFullYear();
    let dt = new Date(y, m, d);
    if (dt.getMonth() !== m || dt.getDate() !== d) return null;
    if (!explicitYear && refStart - dt.getTime() > 30 * 86_400_000) {
      y += 1;
      dt = new Date(y, m, d);
      if (dt.getMonth() !== m || dt.getDate() !== d) return null;
    }
    return dt;
  };

  // Multi-day event/trip ranges (e.g. "jan 10-14", "1/10-1/14") without an explicit deadline preposition
  // represent the trip window, not a scheduled reminder due date on day 1.
  const isTripRange =
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}\s*[-–—]\s*\d{1,2}\b/i.test(
      line
    ) || /\b\d{1,2}\/\d{1,2}\s*[-–—]\s*(?:\d{1,2}\/\d{1,2}|\d{1,2})\b/.test(line);
  const hasExplicitRangeDeadline = /\b(?:due|deadline|by)\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d)/i.test(
    line
  );

  let date: string | null = relativeDate;
  const isoMatch = line.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    date = isoMatch[1];
  } else if (/\b(?:today|tonight)\b/i.test(lower)) {
    date = toIsoDate(refDate);
  } else if (/\b(?:tomorrow|tmrw|tmw)\b/i.test(lower)) {
    const tmr = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + 1);
    date = toIsoDate(tmr);
  } else if (/\bthis\s+weekend\b/i.test(lower)) {
    const dow = refDate.getDay();
    const daysToSat = dow === 6 ? 0 : dow === 0 ? 0 : 6 - dow;
    const sat = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + daysToSat);
    date = toIsoDate(sat);
  } else if (/\bnext\s+week\b/i.test(lower)) {
    const nw = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + 7);
    date = toIsoDate(nw);
  } else if (!date && (!isTripRange || hasExplicitRangeDeadline)) {
    const slashMatch = line.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}|\d{2}))?\b/);
    if (slashMatch) {
      const m = parseInt(slashMatch[1], 10) - 1;
      const d = parseInt(slashMatch[2], 10);
      let explicitYear = slashMatch[3] ? parseInt(slashMatch[3], 10) : undefined;
      if (explicitYear !== undefined && explicitYear < 100) explicitYear += 2000;
      const dt = resolveFutureYear(m, d, explicitYear);
      if (dt) date = toIsoDate(dt);
    } else {
      const monthNameMatch = line.match(
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:,?\s*(20\d{2}))?\b/i
      );
      if (monthNameMatch) {
        const m = MONTH_INDEX[monthNameMatch[1].toLowerCase()];
        const d = parseInt(monthNameMatch[2], 10);
        const explicitYear = monthNameMatch[3] ? parseInt(monthNameMatch[3], 10) : undefined;
        const dt = resolveFutureYear(m, d, explicitYear);
        if (dt) date = toIsoDate(dt);
      } else {
        const wdMatch = line.match(
          /\b(?:(this|next|on|by)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thurs?|fri|sat|sun)\b/i
        );
        if (wdMatch) {
          const qualifier = (wdMatch[1] || '').toLowerCase();
          const targetDow = WEEKDAY_INDEX[wdMatch[2].toLowerCase()];
          if (targetDow !== undefined) {
            let diff = (targetDow - refDate.getDay() + 7) % 7;
            if (qualifier === 'next' && diff === 0) diff = 7;
            else if (qualifier === 'next' && diff > 0 && diff < 7) diff += 7;
            else if (!qualifier && diff === 0) diff = 7;
            const dt = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + diff);
            date = toIsoDate(dt);
          }
        }
      }
    }
  }

  return { date, time, tag };
}

export interface DetectedRepeat {
  repeat: RepeatFrequency;
  weeklyDays?: number[];
}

export interface ParsedReminderDraft {
  /** Cleaned reminder title with explicit date/time/repeat phrases stripped (never empty). */
  title: string;
  /** Original trimmed user input (used for 1-click "Keep original" undo). */
  rawTitle: string;
  /** True when stripping actually changed the title text. */
  didStrip: boolean;
  /** Parsed schedule (date, time, and/or repeat), or null when nothing explicit was found. */
  schedule: ReminderSchedule | null;
  tag: 'General' | 'Today' | 'Urgent';
}

export function detectRepeat(line: string): DetectedRepeat {
  const lower = line.toLowerCase();
  const everyWd = lower.match(
    /\bevery\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thurs?|fri|sat|sun)\b/i
  );
  if (everyWd) {
    const dow = WEEKDAY_INDEX[everyWd[1].toLowerCase()];
    if (dow !== undefined) {
      return { repeat: 'weekly', weeklyDays: [dow] };
    }
  }
  if (/\b(?:every\s+weekday|weekdays)\b/i.test(lower)) return { repeat: 'weekdays' };
  if (/\b(?:every\s+day|daily)\b/i.test(lower)) return { repeat: 'daily' };
  if (/\b(?:every\s+week|weekly)\b/i.test(lower)) return { repeat: 'weekly' };
  if (/\b(?:every\s+month|monthly)\b/i.test(lower)) return { repeat: 'monthly' };
  if (/\b(?:every\s+year|yearly|annually)\b/i.test(lower)) return { repeat: 'yearly' };
  return { repeat: 'none' };
}

export function cleanReminderTitle(rawLine: string): string {
  let cleaned = rawLine
    .replace(/^[-*+•#\d.)\s\[\]xX☐☑]+/, '')
    .replace(/^(?:todo|action|task|urgent)\s*:\s*/gi, '')
    .replace(
      /^(?:oh\s+yeah|btw|oops(?:\s+forgot(?:\s*#?\d+)?)?|don'?t\s+forget|remember\s+to|remind\s+me\s+to|need\s+to|make\s+sure\s+to)\s*(?:->|:|-+)?\s*/gi,
      ''
    )
    .replace(/^->\s*/, '')
    // Strip trailing rationale / panic clauses after a task & date ("or late fee kicks in", "before autopay fails again")
    .replace(
      /\s+(?:or\s+(?:else|late\s+fee|penalty|fine)\b.*|before\s+(?:autopay|it\s+expires|i\s+forget)\b.*|so\s+i\s+don'?t\s+forget\b.*|otherwise\b.*)$/i,
      ''
    )
    // Strip repeat phrases ("every Monday", "every day", "daily", "monthly", etc.)
    .replace(
      /\b(?:every\s+(?:day|weekday|week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thurs?|fri|sat|sun)|daily|weekdays|weekly|monthly|yearly|annually)\b/gi,
      ' '
    )
    // Strip relative durations ("in 20 mins", "in 2 hours", "in 3 days")
    .replace(/\bin\s+\d{1,3}\s*(?:min(?:ute)?s?|hr?s?|hours?|days?)\b/gi, ' ')
    // Strip inline calendar date expressions + optional trailing time
    .replace(
      /\b(?:due\s+by|by|due|on|before)?\s*(?:(?:today|tonight|tomorrow|tmrw|tmw|this\s+weekend|next\s+week)\b|20\d{2}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/(?:20\d{2}|\d{2}))?|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:,?\s*20\d{2})?)(?:\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm))?\b/gi,
      ' '
    )
    // Strip weekday mentions ("next Friday", "this Tuesday", "on Monday")
    .replace(
      /\b(?:(?:this|next|on|by)\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thurs?|fri|sat|sun)\b/gi,
      ' '
    )
    // Strip part-of-day words ("this morning", "tomorrow evening", "noon", "midnight")
    .replace(
      /\b(?:(?:this|tomorrow|today)\s+)?(?:morning|afternoon|evening|noon|midday|midnight)\b/gi,
      ' '
    )
    // Strip any leftover standalone time phrase (e.g. "at 4pm", "8pm")
    .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, ' ')
    // Strip remaining hype/exclamations and tidy leftover trailing prepositions
    .replace(/[!?]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[,;:\s-]+$/, '')
    .replace(/\s+\b(?:at|on|by|due|every|for)\s*$/i, '')
    .trim();

  if (cleaned) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  return cleaned.slice(0, 120);
}

/**
 * Single canonical parser for typed and spoken reminders.
 * Returns both the cleaned title and the resolved schedule (with repeat + safe
 * next-day rollover when only a past clock time is typed).
 */
export function parseReminderDraft(raw: string, refDate = new Date()): ParsedReminderDraft {
  const rawTitle = raw.replace(/\s+/g, ' ').trim();
  if (!rawTitle) {
    return { title: '', rawTitle: '', didStrip: false, schedule: null, tag: 'General' };
  }

  const parsed = detectDateAndTag(rawTitle, refDate);
  const repeatInfo = detectRepeat(rawTitle);
  const hasAnySchedule = Boolean(parsed.date || parsed.time || repeatInfo.repeat !== 'none');

  if (!hasAnySchedule) {
    return {
      title: rawTitle.slice(0, 140),
      rawTitle,
      didStrip: false,
      schedule: null,
      tag: parsed.tag
    };
  }

  let resolvedDate = parsed.date;
  if (!resolvedDate && repeatInfo.weeklyDays?.length) {
    const targetDow = repeatInfo.weeklyDays[0];
    let diff = (targetDow - refDate.getDay() + 7) % 7;
    if (diff === 0 && parsed.time) {
      const [hStr, mStr] = parsed.time.split(':');
      const slotMinutes = (parseInt(hStr, 10) || 0) * 60 + (parseInt(mStr, 10) || 0);
      const nowMinutes = refDate.getHours() * 60 + refDate.getMinutes();
      if (slotMinutes <= nowMinutes) diff = 7;
    }
    const nextDt = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + diff);
    resolvedDate = toIsoDate(nextDt);
  } else if (!resolvedDate && parsed.time) {
    const [hStr, mStr] = parsed.time.split(':');
    const slotMinutes = (parseInt(hStr, 10) || 0) * 60 + (parseInt(mStr, 10) || 0);
    const nowMinutes = refDate.getHours() * 60 + refDate.getMinutes();
    const target = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    if (slotMinutes <= nowMinutes) {
      target.setDate(target.getDate() + 1);
    }
    resolvedDate = toIsoDate(target);
  }

  const schedule: ReminderSchedule = {
    date: resolvedDate,
    time: parsed.time,
    repeat: repeatInfo.repeat,
    ...(repeatInfo.weeklyDays ? { weeklyDays: repeatInfo.weeklyDays } : {})
  };

  const cleaned = cleanReminderTitle(rawTitle);
  const title = cleaned || rawTitle.slice(0, 140);
  const didStrip = title.toLowerCase() !== rawTitle.toLowerCase();

  return {
    title,
    rawTitle,
    didStrip,
    schedule,
    tag: parsed.tag
  };
}
