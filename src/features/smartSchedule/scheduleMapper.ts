import { detectDateAndTag } from '../../domain/reminders/parseReminder';
import {
  formatTime12h,
  parseIsoDate,
  SHORT_MONTH_NAMES,
  SHORT_WEEKDAYS,
  toIsoDate
} from '../../domain/reminders/schedule';
import type { ReminderSchedule } from '../../domain/reminders/types';
import type { DayTypeSlot, ExplicitScheduleMatch, TimeOfDaySlot } from './types';

export const SLOT_TO_TIME_24: Record<TimeOfDaySlot, string> = {
  morning: '09:00',
  afternoon: '13:00',
  evening: '18:00'
};

export const SLOT_TIME_LABEL: Record<TimeOfDaySlot, string> = {
  morning: '9:00 AM',
  afternoon: '1:00 PM',
  evening: '6:00 PM'
};

/**
 * Canonical deterministic date/time detection reusing `src/domain/reminders/parseReminder.ts`.
 * Returns null if the user did NOT write an explicit date or time phrase.
 */
export function extractExplicitSchedule(
  title: string,
  now: Date = new Date()
): ExplicitScheduleMatch | null {
  const parsed = detectDateAndTag(title, now);
  if (!parsed.date && !parsed.time) return null;

  let resolvedDate = parsed.date;
  if (!resolvedDate && parsed.time) {
    const [hStr, mStr] = parsed.time.split(':');
    const slotMinutes = (parseInt(hStr, 10) || 0) * 60 + (parseInt(mStr, 10) || 0);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (slotMinutes <= nowMinutes) {
      target.setDate(target.getDate() + 1);
    }
    resolvedDate = toIsoDate(target);
  }

  const schedule: ReminderSchedule = {
    date: resolvedDate,
    time: parsed.time,
    repeat: 'none'
  };

  let displayLabel = '';
  if (resolvedDate) {
    const todayIso = toIsoDate(now);
    const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowIso = toIsoDate(tmr);
    if (resolvedDate === todayIso) {
      displayLabel = 'Today';
    } else if (resolvedDate === tomorrowIso) {
      displayLabel = 'Tomorrow';
    } else {
      const dt = parseIsoDate(resolvedDate);
      const base = `${SHORT_MONTH_NAMES[dt.getMonth()]} ${dt.getDate()}`;
      displayLabel = dt.getFullYear() !== now.getFullYear() ? `${base}, ${dt.getFullYear()}` : base;
    }
  }
  if (parsed.time) {
    const timeLabel = formatTime12h(parsed.time);
    displayLabel = displayLabel ? `${displayLabel} · ${timeLabel}` : timeLabel;
  }

  return {
    date: resolvedDate,
    time: parsed.time,
    tag: parsed.tag,
    schedule,
    displayLabel
  };
}

/** Picks the next calendar date matching weekday/weekend preference. */
export function resolveSuggestedDate(
  dayType: DayTypeSlot,
  timeOfDay: TimeOfDaySlot | null = null,
  now: Date = new Date()
): { date: Date; iso: string; label: string } {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const matchesDayType = (d: Date) => {
    const dow = d.getDay();
    const isWeekend = dow === 0 || dow === 6;
    return dayType === 'weekend' ? isWeekend : !isWeekend;
  };

  const slotHour = timeOfDay ? parseInt(SLOT_TO_TIME_24[timeOfDay].split(':')[0], 10) : 23;
  const stillAheadToday = now.getHours() < slotHour;
  if (!matchesDayType(target) || !stillAheadToday) {
    target.setDate(target.getDate() + 1);
  }
  while (!matchesDayType(target)) {
    target.setDate(target.getDate() + 1);
  }

  const todayIso = toIsoDate(now);
  const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowIso = toIsoDate(tmr);
  const iso = toIsoDate(target);

  let label = SHORT_WEEKDAYS[target.getDay()];
  if (iso === todayIso) label = 'Today';
  else if (iso === tomorrowIso) label = 'Tomorrow';

  return { date: target, iso, label };
}

export function buildSuggestedSchedule(
  dayType: DayTypeSlot,
  timeOfDay: TimeOfDaySlot,
  now: Date = new Date()
): { schedule: ReminderSchedule; displayLabel: string } {
  const resolved = resolveSuggestedDate(dayType, timeOfDay, now);
  return {
    schedule: {
      date: resolved.iso,
      time: SLOT_TO_TIME_24[timeOfDay],
      repeat: 'none'
    },
    displayLabel: `${resolved.label} · ${SLOT_TIME_LABEL[timeOfDay]}`
  };
}
