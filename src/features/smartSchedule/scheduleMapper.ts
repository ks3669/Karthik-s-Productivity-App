import { parseReminderDraft } from '../../domain/reminders/parseReminder';
import {
  formatRepeatLabel,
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
 * Canonical deterministic date/time/repeat detection reusing `parseReminderDraft`.
 * Returns null if the user did NOT write an explicit date, time, or repeat phrase.
 */
export function extractExplicitSchedule(
  title: string,
  now: Date = new Date()
): ExplicitScheduleMatch | null {
  const parsed = parseReminderDraft(title, now);
  if (!parsed.schedule) return null;

  const { schedule } = parsed;
  let displayLabel = '';
  if (schedule.date) {
    const todayIso = toIsoDate(now);
    const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowIso = toIsoDate(tmr);
    if (schedule.date === todayIso) {
      displayLabel = 'Today';
    } else if (schedule.date === tomorrowIso) {
      displayLabel = 'Tomorrow';
    } else {
      const dt = parseIsoDate(schedule.date);
      const base = `${SHORT_MONTH_NAMES[dt.getMonth()]} ${dt.getDate()}`;
      displayLabel = dt.getFullYear() !== now.getFullYear() ? `${base}, ${dt.getFullYear()}` : base;
    }
  }
  if (schedule.time) {
    const timeLabel = formatTime12h(schedule.time);
    displayLabel = displayLabel ? `${displayLabel} · ${timeLabel}` : timeLabel;
  }
  if (schedule.repeat !== 'none') {
    const repeatLabel = formatRepeatLabel(schedule);
    displayLabel = displayLabel ? `${displayLabel} · ${repeatLabel}` : repeatLabel;
  }

  return {
    date: schedule.date,
    time: schedule.time,
    tag: parsed.tag,
    schedule,
    displayLabel,
    cleanedTitle: parsed.didStrip ? parsed.title : null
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

  const slotHour = timeOfDay ? parseInt(SLOT_TO_TIME_24[timeOfDay].slice(0, 2), 10) : 23;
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

  let label = SHORT_WEEKDAYS[target.getDay()] ?? iso;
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
