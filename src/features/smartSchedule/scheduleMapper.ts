import { SHORT_WEEKDAYS, toIsoDate } from '../../domain/reminders/schedule';
import type { ReminderSchedule } from '../../domain/reminders/types';
import type { DayTypeSlot, LocationSlot, TimeOfDaySlot } from './types';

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

export const LOCATION_LABEL: Record<LocationSlot, string> = {
  home: 'Home',
  work: 'Work',
  public: 'Errand'
};

/**
 * Picks the next realistic calendar date matching weekday/weekend preference.
 * If the suggested time slot has already passed today, advances to the next matching day.
 */
export function resolveSuggestedDate(
  dayType: DayTypeSlot,
  timeOfDay: TimeOfDaySlot,
  now: Date = new Date()
): { date: Date; iso: string; label: string } {
  const [slotHour] = SLOT_TO_TIME_24[timeOfDay].split(':').map((n) => parseInt(n, 10));
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const matchesDayType = (d: Date) => {
    const dow = d.getDay();
    const isWeekend = dow === 0 || dow === 6;
    return dayType === 'weekend' ? isWeekend : !isWeekend;
  };

  const slotStillAheadToday = now.getHours() < slotHour;
  if (!matchesDayType(target) || !slotStillAheadToday) {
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
