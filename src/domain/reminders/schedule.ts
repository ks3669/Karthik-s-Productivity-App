import type { ReminderSchedule, RepeatFrequency } from './types';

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

/** A short day like "Dec 19". The year is added when it is not `thisYear`: "Dec 19, 2025". */
export function formatShortDate(date: Date, thisYear: number): string {
  const base = `${SHORT_MONTH_NAMES[date.getMonth()]} ${date.getDate()}`;
  return date.getFullYear() !== thisYear ? `${base}, ${date.getFullYear()}` : base;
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
      parts.push(formatShortDate(parseIsoDate(schedule.date), new Date().getFullYear()));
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
