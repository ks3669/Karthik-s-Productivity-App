import type { ReminderSchedule, RepeatFrequency } from '../types';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

export const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
];

export const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MINI_WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1);
}

export function createEmptySchedule(): ReminderSchedule {
  return {
    date: null,
    time: null,
    repeat: 'none',
    weeklyDays: [],
    customEvery: 2,
    customUnit: 'days'
  };
}

export function hasActiveSchedule(schedule?: ReminderSchedule | null): boolean {
  if (!schedule) return false;
  return Boolean(schedule.date || schedule.time || schedule.repeat !== 'none');
}

export function formatTime12h(time24: string): string {
  const [hStr, mStr] = time24.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time24;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatRepeatLabel(schedule: ReminderSchedule): string {
  const map: Record<RepeatFrequency, string> = {
    none: '',
    daily: 'Daily',
    weekdays: 'Weekdays',
    weekly: 'Weekly',
    monthly: 'Monthly',
    yearly: 'Yearly',
    custom: `Every ${schedule.customEvery || 2} ${schedule.customUnit || 'days'}`
  };
  if (schedule.repeat === 'weekly' && schedule.weeklyDays && schedule.weeklyDays.length > 0) {
    const names = [...schedule.weeklyDays]
      .sort((a, b) => a - b)
      .map((idx) => SHORT_WEEKDAYS[idx])
      .join(', ');
    return `Weekly (${names})`;
  }
  return map[schedule.repeat];
}

export function formatScheduleSummary(schedule?: ReminderSchedule | null): string {
  if (!schedule || !hasActiveSchedule(schedule)) return '';
  const parts: string[] = [];

  if (schedule.date) {
    const todayIso = toIsoDate(new Date());
    const tmr = new Date();
    tmr.setDate(tmr.getDate() + 1);
    const tomorrowIso = toIsoDate(tmr);

    if (schedule.date === todayIso) {
      parts.push('Today');
    } else if (schedule.date === tomorrowIso) {
      parts.push('Tomorrow');
    } else {
      const dt = parseIsoDate(schedule.date);
      const nowYear = new Date().getFullYear();
      const base = `${SHORT_MONTH_NAMES[dt.getMonth()]} ${dt.getDate()}`;
      parts.push(dt.getFullYear() !== nowYear ? `${base}, ${dt.getFullYear()}` : base);
    }
  }

  if (schedule.time) {
    parts.push(formatTime12h(schedule.time));
  }

  const repeatLabel = formatRepeatLabel(schedule);
  if (repeatLabel) {
    parts.push(repeatLabel);
  }

  return parts.join(' · ');
}

export function buildCalendarDays(year: number, monthIndex: number): Array<Date | null> {
  const firstDay = new Date(year, monthIndex, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const cells: Array<Date | null> = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(new Date(year, monthIndex, day));
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export function computeNextOccurrence(schedule: ReminderSchedule): ReminderSchedule {
  const base = schedule.date ? parseIsoDate(schedule.date) : new Date();
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());

  if (schedule.repeat === 'daily') {
    next.setDate(next.getDate() + 1);
  } else if (schedule.repeat === 'weekdays') {
    do {
      next.setDate(next.getDate() + 1);
    } while (next.getDay() === 0 || next.getDay() === 6);
  } else if (schedule.repeat === 'weekly') {
    if (schedule.weeklyDays && schedule.weeklyDays.length > 0) {
      for (let i = 1; i <= 7; i++) {
        const cand = new Date(next);
        cand.setDate(next.getDate() + i);
        if (schedule.weeklyDays.includes(cand.getDay())) {
          return { ...schedule, date: toIsoDate(cand) };
        }
      }
    }
    next.setDate(next.getDate() + 7);
  } else if (schedule.repeat === 'monthly') {
    next.setMonth(next.getMonth() + 1);
  } else if (schedule.repeat === 'yearly') {
    next.setFullYear(next.getFullYear() + 1);
  } else if (schedule.repeat === 'custom') {
    const every = Math.max(1, schedule.customEvery || 1);
    const unit = schedule.customUnit || 'days';
    if (unit === 'days') next.setDate(next.getDate() + every);
    if (unit === 'weeks') next.setDate(next.getDate() + every * 7);
    if (unit === 'months') next.setMonth(next.getMonth() + every);
    if (unit === 'years') next.setFullYear(next.getFullYear() + every);
  }

  return {
    ...schedule,
    date: toIsoDate(next)
  };
}
