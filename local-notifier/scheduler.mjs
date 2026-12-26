import { execFile } from 'node:child_process';

const DEFAULT_TIMELESS_HOUR = 9;
const DEFAULT_TIMELESS_MINUTE = 0;

function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDate(iso) {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1);
}

function diffDays(a, b) {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / (24 * 60 * 60 * 1000));
}

function formatTime12h(time24) {
  const [hStr, mStr] = time24.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time24;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatScheduleSummary(schedule) {
  if (!schedule) return '';
  const parts = [];
  if (schedule.date) {
    const todayIso = toIsoDate(new Date());
    const tmr = new Date();
    tmr.setDate(tmr.getDate() + 1);
    if (schedule.date === todayIso) {
      parts.push('Today');
    } else if (schedule.date === toIsoDate(tmr)) {
      parts.push('Tomorrow');
    } else {
      const dt = parseIsoDate(schedule.date);
      const base = `${SHORT_MONTH_NAMES[dt.getMonth()]} ${dt.getDate()}`;
      parts.push(dt.getFullYear() !== new Date().getFullYear() ? `${base}, ${dt.getFullYear()}` : base);
    }
  }
  if (schedule.time) {
    parts.push(formatTime12h(schedule.time));
  }
  if (schedule.repeat && schedule.repeat !== 'none') {
    if (schedule.repeat === 'weekly' && Array.isArray(schedule.weeklyDays) && schedule.weeklyDays.length > 0) {
      const names = [...schedule.weeklyDays].sort((a, b) => a - b).map((i) => SHORT_WEEKDAYS[i]).join(', ');
      parts.push(`Weekly (${names})`);
    } else if (schedule.repeat === 'custom') {
      parts.push(`Every ${schedule.customEvery || 2} ${schedule.customUnit || 'days'}`);
    } else {
      parts.push(schedule.repeat.charAt(0).toUpperCase() + schedule.repeat.slice(1));
    }
  }
  return parts.join(' · ');
}

// The three helpers below are a copy of the ones in src/domain/reminders/occurrence.ts.
// tests/schedulerParity.test.mjs fails if the two ever disagree.

function daysInMonthOf(day) {
  return new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
}

// A month too short to have the wanted day (no 31st in April) uses its last day instead.
function isDayOfMonth(day, wanted) {
  return day.getDate() === Math.min(wanted, daysInMonthOf(day));
}

// The day of the month a schedule is meant for: the day of its start date, unless the app's
// "Next" button kept the real day in `monthDay` when it had to save a shorter month's last day.
function wantedDayOfMonth(schedule, start) {
  const startDay = start.getDate();
  const kept = schedule.monthDay;
  if (typeof kept !== 'object' || kept === null) return startDay;

  const { day, date } = kept;
  if (typeof day !== 'number' || !Number.isInteger(day) || day <= startDay || day > 31) return startDay;
  if (date !== schedule.date || startDay !== daysInMonthOf(start)) return startDay;
  return day;
}

export function doesScheduleOccurOnDate(schedule, targetDate) {
  const targetIso = toIsoDate(targetDate);
  const anchorDate = schedule.date ? parseIsoDate(schedule.date) : null;

  if (anchorDate && diffDays(targetDate, anchorDate) < 0) {
    return false;
  }

  if (schedule.repeat === 'none') {
    return schedule.date ? schedule.date === targetIso : false;
  }
  if (schedule.repeat === 'daily') return true;
  if (schedule.repeat === 'weekdays') {
    const day = targetDate.getDay();
    return day >= 1 && day <= 5;
  }
  if (schedule.repeat === 'weekly') {
    const days = schedule.weeklyDays ?? [];
    if (days.length > 0) return days.includes(targetDate.getDay());
    return anchorDate ? targetDate.getDay() === anchorDate.getDay() : false;
  }
  if (schedule.repeat === 'monthly') {
    return anchorDate
      ? isDayOfMonth(targetDate, wantedDayOfMonth(schedule, anchorDate))
      : targetDate.getDate() === 1;
  }
  if (schedule.repeat === 'yearly') {
    if (!anchorDate) return false;
    return (
      targetDate.getMonth() === anchorDate.getMonth() &&
      targetDate.getDate() === anchorDate.getDate()
    );
  }
  if (schedule.repeat === 'custom') return occursAtInterval(schedule, targetDate, anchorDate);
  return false;
}

function occursAtInterval(schedule, targetDate, anchorDate) {
  if (!anchorDate) return false;
  const every = Math.max(1, schedule.customEvery || 1);
  const unit = schedule.customUnit || 'days';
  if (unit === 'days') return diffDays(targetDate, anchorDate) % every === 0;
  if (unit === 'weeks') return diffDays(targetDate, anchorDate) % (every * 7) === 0;
  if (unit === 'months') {
    if (!isDayOfMonth(targetDate, wantedDayOfMonth(schedule, anchorDate))) return false;
    const monthDiff =
      (targetDate.getFullYear() - anchorDate.getFullYear()) * 12 +
      (targetDate.getMonth() - anchorDate.getMonth());
    return monthDiff >= 0 && monthDiff % every === 0;
  }
  if (unit === 'years') {
    if (
      targetDate.getMonth() !== anchorDate.getMonth() ||
      targetDate.getDate() !== anchorDate.getDate()
    ) {
      return false;
    }
    const yearDiff = targetDate.getFullYear() - anchorDate.getFullYear();
    return yearDiff >= 0 && yearDiff % every === 0;
  }
  return false;
}

export function getDueOccurrence(reminder, now) {
  if (!reminder || reminder.completed || !reminder.schedule) return null;
  const sched = reminder.schedule;
  if (!sched.date && sched.repeat === 'none') return null;
  if (!doesScheduleOccurOnDate(sched, now)) return null;

  let targetHour = DEFAULT_TIMELESS_HOUR;
  let targetMin = DEFAULT_TIMELESS_MINUTE;
  if (sched.time) {
    const [hStr, mStr] = sched.time.split(':');
    const h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    if (Number.isFinite(h) && Number.isFinite(m)) {
      targetHour = h;
      targetMin = m;
    }
  }

  const dueAt = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    targetHour,
    targetMin,
    0,
    0
  );

  if (now.getTime() < dueAt.getTime()) return null;
  if (reminder.createdAt && reminder.createdAt > dueAt.getTime() + 60_000) {
    return null;
  }

  const timeTag =
    sched.time ?? `${String(targetHour).padStart(2, '0')}:${String(targetMin).padStart(2, '0')}`;
  return {
    occurrenceKey: `${reminder.id}:${toIsoDate(now)}:${timeTag}`,
    reminder
  };
}

export function buildNotificationContent(reminder) {
  const prefix = reminder.tag === 'Urgent' ? '🚨' : '🔔';
  const title = `${prefix} ${reminder.title}`;
  const subtitle = formatScheduleSummary(reminder.schedule) || 'Productivity Hub';

  const pendingSubs = Array.isArray(reminder.subReminders)
    ? reminder.subReminders.filter((s) => !s.completed)
    : [];

  let body = '';
  if (pendingSubs.length > 0) {
    const shown = pendingSubs.slice(0, 3).map((s) => `• ${s.title}`);
    if (pendingSubs.length > 3) {
      shown.push(`+${pendingSubs.length - 3} more`);
    }
    body = shown.join('  |  ');
  } else if (Array.isArray(reminder.subReminders) && reminder.subReminders.length > 0) {
    body = `All ${reminder.subReminders.length} sub-reminders done`;
  } else {
    body = 'Reminder is due now';
  }

  return { title, subtitle, body };
}

function escapeAppleScript(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ');
}

export function sendMacNotification({ title, subtitle, body }) {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin') {
      resolve({ delivered: false, reason: 'not-darwin' });
      return;
    }

    const script = `display notification "${escapeAppleScript(body)}" with title "${escapeAppleScript(title)}" subtitle "${escapeAppleScript(subtitle)}" sound name "Glass"`;
    execFile('osascript', ['-e', script], (err) => {
      if (err) {
        resolve({ delivered: false, reason: err.message });
      } else {
        resolve({ delivered: true });
      }
    });
  });
}
