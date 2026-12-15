import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';

const REMINDER_STORAGE_KEY = STORAGE_KEYS.REMINDERS;
const NOTES_STORAGE_KEY = STORAGE_KEYS.NOTES;
const POMODORO_STORAGE_KEY = STORAGE_KEYS.POMODORO_STATE;

interface RawSubReminder {
  id: string;
  title: string;
  completed: boolean;
}

interface RawSchedule {
  date: string | null;
  time: string | null;
  repeat: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom';
  weeklyDays?: number[];
  customEvery?: number;
  customUnit?: 'days' | 'weeks' | 'months' | 'years';
}

interface RawReminder {
  id: string;
  title: string;
  tag: 'General' | 'Today' | 'Urgent';
  completed: boolean;
  schedule?: RawSchedule | null;
  subReminders?: RawSubReminder[];
}

interface RawNote {
  id: string;
  title: string;
  html: string;
  updatedAt: number;
}

interface RawPomodoro {
  durations?: { focus?: number };
  completedFocusSessions?: number;
  taskLabel?: string;
}

export interface CompactDueReminder {
  id: string;
  title: string;
  time: string | null;
  tag: string;
  subs: string[];
}

export interface CompactNoteHighlight {
  id: string;
  title: string;
  openChecks: string[];
  snippet: string;
}

export interface BriefingPoint {
  id: string;
  label: string;
  meta?: string;
  targetView: 'pomodoro' | 'reminder' | 'notes';
  targetId?: string;
}

export interface BriefingContextPayload {
  today: string;
  tomorrow: string;
  pomodoro: {
    sessionsDone: number;
    minutesFocused: number;
    activeTask: string | null;
  };
  dueToday: CompactDueReminder[];
  dueTomorrow: CompactDueReminder[];
  unscheduledActiveCount: number;
  notes: CompactNoteHighlight[];
}

export interface DailyBriefing {
  dateKey: string;
  todayPoints: BriefingPoint[];
  tomorrowPoints: BriefingPoint[];
  nudge: string;
  source: 'local' | 'ollama' | 'gemini' | 'openai';
  fingerprint: string;
  generatedAt: number;
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1);
}

function diffDays(a: Date, b: Date): number {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / (24 * 60 * 60 * 1000));
}

function formatTime12h(time24: string): string {
  const [hStr, mStr] = time24.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time24;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function occursOnDate(schedule: RawSchedule, targetDate: Date): boolean {
  const targetIso = toIsoDate(targetDate);
  const anchor = schedule.date ? parseIsoDate(schedule.date) : null;
  if (anchor && diffDays(targetDate, anchor) < 0) return false;

  if (schedule.repeat === 'none') return schedule.date === targetIso;
  if (schedule.repeat === 'daily') return true;
  if (schedule.repeat === 'weekdays') {
    const d = targetDate.getDay();
    return d >= 1 && d <= 5;
  }
  if (schedule.repeat === 'weekly') {
    const days = schedule.weeklyDays ?? [];
    if (days.length > 0) return days.includes(targetDate.getDay());
    return anchor ? targetDate.getDay() === anchor.getDay() : false;
  }
  if (schedule.repeat === 'monthly') {
    return anchor ? targetDate.getDate() === anchor.getDate() : targetDate.getDate() === 1;
  }
  if (schedule.repeat === 'yearly') {
    return anchor
      ? targetDate.getMonth() === anchor.getMonth() && targetDate.getDate() === anchor.getDate()
      : false;
  }
  if (schedule.repeat === 'custom') {
    if (!anchor) return false;
    const every = Math.max(1, schedule.customEvery || 1);
    const unit = schedule.customUnit || 'days';
    if (unit === 'days') return diffDays(targetDate, anchor) % every === 0;
    if (unit === 'weeks') return diffDays(targetDate, anchor) % (every * 7) === 0;
    if (unit === 'months') {
      if (targetDate.getDate() !== anchor.getDate()) return false;
      const md =
        (targetDate.getFullYear() - anchor.getFullYear()) * 12 +
        (targetDate.getMonth() - anchor.getMonth());
      return md >= 0 && md % every === 0;
    }
    if (unit === 'years') {
      if (targetDate.getMonth() !== anchor.getMonth() || targetDate.getDate() !== anchor.getDate()) {
        return false;
      }
      const yd = targetDate.getFullYear() - anchor.getFullYear();
      return yd >= 0 && yd % every === 0;
    }
  }
  return false;
}

function extractNoteHighlight(note: RawNote): CompactNoteHighlight | null {
  const title = (note.title || '').trim() || 'Untitled Note';
  if (!note.html && !note.title.trim()) return null;

  const parser = new DOMParser();
  const doc = parser.parseFromString(note.html || '', 'text/html');

  const openChecks: string[] = [];
  doc.body.querySelectorAll('.note-check-row').forEach((row) => {
    const cb = row.querySelector('input[type="checkbox"]');
    const isChecked = cb?.hasAttribute('checked');
    const txt = (row.querySelector('.note-check-text')?.textContent || '').replace(/\s+/g, ' ').trim();
    if (!isChecked && txt) {
      openChecks.push(txt.slice(0, 80));
    }
  });
  doc.body.querySelectorAll('li[data-type="taskItem"]').forEach((item) => {
    const isChecked = item.getAttribute('data-checked') === 'true';
    const clone = item.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('ol, ul').forEach((childList) => childList.remove());
    const txt = (clone.textContent || '').replace(/\s+/g, ' ').trim();
    if (!isChecked && txt) {
      openChecks.push(txt.slice(0, 80));
    }
  });

  doc.body.querySelectorAll('p, div, li, ol, ul, h1, h2, h3, br').forEach((el) => {
    el.before(' ');
    el.after(' ');
  });
  const plain = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  const snippet = plain.slice(0, 180);

  if (!snippet && openChecks.length === 0 && title === 'Untitled Note') {
    return null;
  }

  return {
    id: note.id,
    title,
    openChecks: openChecks.slice(0, 4),
    snippet
  };
}

function formatDayLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export async function buildBriefingInput(): Promise<{
  payload: BriefingContextPayload;
  dateKey: string;
  fingerprint: string;
  localFallback: DailyBriefing;
}> {
  const [reminders, notes, pomo] = await Promise.all([
    localStore.get<RawReminder[]>(REMINDER_STORAGE_KEY, []),
    localStore.get<RawNote[]>(NOTES_STORAGE_KEY, []),
    localStore.get<RawPomodoro>(POMODORO_STORAGE_KEY, {})
  ]);

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

  const activeReminders = Array.isArray(reminders) ? reminders.filter((r) => !r.completed) : [];
  const dueToday: CompactDueReminder[] = [];
  const dueTomorrow: CompactDueReminder[] = [];
  let unscheduledActiveCount = 0;

  for (const rem of activeReminders) {
    const pendingSubs = Array.isArray(rem.subReminders)
      ? rem.subReminders.filter((s) => !s.completed).map((s) => s.title).slice(0, 3)
      : [];

    const hasSchedule = Boolean(rem.schedule && (rem.schedule.date || rem.schedule.repeat !== 'none'));
    const isToday =
      (rem.schedule && occursOnDate(rem.schedule, today)) ||
      (!hasSchedule && (rem.tag === 'Today' || rem.tag === 'Urgent'));
    const isTomorrow = Boolean(rem.schedule && occursOnDate(rem.schedule, tomorrow));

    if (isToday) {
      dueToday.push({
        id: rem.id,
        title: rem.title,
        time: rem.schedule?.time ? formatTime12h(rem.schedule.time) : null,
        tag: rem.tag,
        subs: pendingSubs
      });
    }
    if (isTomorrow) {
      dueTomorrow.push({
        id: rem.id,
        title: rem.title,
        time: rem.schedule?.time ? formatTime12h(rem.schedule.time) : null,
        tag: rem.tag,
        subs: pendingSubs
      });
    }
    if (!hasSchedule && rem.tag === 'General') {
      unscheduledActiveCount += 1;
    }
  }

  const sortedNotes = Array.isArray(notes)
    ? [...notes].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    : [];
  const noteHighlights: CompactNoteHighlight[] = [];
  for (const n of sortedNotes) {
    if (noteHighlights.length >= 3) break;
    const h = extractNoteHighlight(n);
    if (h) noteHighlights.push(h);
  }

  const sessionsDone = Number(pomo?.completedFocusSessions) || 0;
  const focusMin = Number(pomo?.durations?.focus) || 25;
  const activeTask =
    typeof pomo?.taskLabel === 'string' && pomo.taskLabel.trim()
      ? pomo.taskLabel.trim()
      : null;

  const payload: BriefingContextPayload = {
    today: formatDayLabel(today),
    tomorrow: formatDayLabel(tomorrow),
    pomodoro: {
      sessionsDone,
      minutesFocused: sessionsDone * focusMin,
      activeTask
    },
    dueToday: dueToday.slice(0, 5),
    dueTomorrow: dueTomorrow.slice(0, 5),
    unscheduledActiveCount,
    notes: noteHighlights
  };

  const dateKey = toIsoDate(today);
  // Fingerprint ignores prose edits and Pomodoro sprint count ticks so completing a
  // sprint updates local focus stats immediately without re-calling Gemini.
  const fingerprint = JSON.stringify({
    dateKey,
    activeFocusTask: payload.pomodoro.activeTask,
    dueToday: payload.dueToday,
    dueTomorrow: payload.dueTomorrow,
    unscheduledActiveCount: payload.unscheduledActiveCount,
    notesMeta: payload.notes.map((n) => ({
      id: n.id,
      title: n.title,
      openChecks: n.openChecks
    }))
  });
  const localFallback = buildDeterministicBriefing(payload, fingerprint, dateKey);

  return { payload, dateKey, fingerprint, localFallback };
}

function buildReminderPoint(r: CompactDueReminder, prefix: string): BriefingPoint {
  const parts: string[] = [];
  if (r.time) parts.push(r.time);
  if (r.subs.length > 0) parts.push(`+${r.subs.length} sub`);
  return {
    id: `${prefix}_${r.id}`,
    label: r.title,
    meta: parts.length > 0 ? parts.join(' · ') : undefined,
    targetView: 'reminder',
    targetId: r.id
  };
}

export function buildDeterministicBriefing(
  payload: BriefingContextPayload,
  fingerprint: string,
  dateKey = toIsoDate(new Date())
): DailyBriefing {
  const todayPoints: BriefingPoint[] = [];

  payload.dueToday.forEach((r) => {
    todayPoints.push(buildReminderPoint(r, 'today'));
  });

  if (todayPoints.length === 0 && payload.unscheduledActiveCount > 0) {
    todayPoints.push({
      id: 'today_queued',
      label: `${payload.unscheduledActiveCount} queued reminder${payload.unscheduledActiveCount === 1 ? '' : 's'}`,
      targetView: 'reminder'
    });
  }

  if (payload.pomodoro.sessionsDone > 0) {
    todayPoints.push({
      id: 'today_pomo_done',
      label: `${payload.pomodoro.minutesFocused}m focused in Pomodoro`,
      meta: `${payload.pomodoro.sessionsDone} ${payload.pomodoro.sessionsDone === 1 ? 'sprint' : 'sprints'}`,
      targetView: 'pomodoro'
    });
  } else if (payload.pomodoro.activeTask) {
    todayPoints.push({
      id: 'today_pomo_task',
      label: `Focus: ${payload.pomodoro.activeTask}`,
      targetView: 'pomodoro'
    });
  }

  const firstNoteCheck = payload.notes.find((n) => n.openChecks.length > 0);
  if (firstNoteCheck) {
    todayPoints.push({
      id: `today_note_${firstNoteCheck.id}`,
      label: firstNoteCheck.title,
      meta: firstNoteCheck.openChecks[0],
      targetView: 'notes',
      targetId: firstNoteCheck.id
    });
  } else if (payload.notes[0]) {
    todayPoints.push({
      id: `today_note_${payload.notes[0].id}`,
      label: payload.notes[0].title,
      targetView: 'notes',
      targetId: payload.notes[0].id
    });
  }

  if (todayPoints.length === 0) {
    todayPoints.push({
      id: 'today_clear',
      label: 'Clear slate — add a quick task or start a sprint',
      targetView: 'reminder'
    });
  }

  const tomorrowPoints: BriefingPoint[] = payload.dueTomorrow.map((r) =>
    buildReminderPoint(r, 'tmr')
  );

  if (tomorrowPoints.length === 0) {
    tomorrowPoints.push({
      id: 'tmr_clear',
      label: 'Nothing scheduled yet — click to plan tomorrow',
      targetView: 'reminder'
    });
  }

  let nudge = 'Click any point above to jump right in.';
  const urgentToday = payload.dueToday.find((r) => r.tag === 'Urgent');
  if (urgentToday) {
    nudge = `Priority first: "${urgentToday.title}"`;
  } else if (payload.dueToday[0]) {
    nudge = `Next up: "${payload.dueToday[0].title}"${payload.dueToday[0].time ? ` (${payload.dueToday[0].time})` : ''}`;
  }

  return {
    dateKey,
    todayPoints,
    tomorrowPoints,
    nudge,
    source: 'local',
    fingerprint,
    generatedAt: Date.now()
  };
}
