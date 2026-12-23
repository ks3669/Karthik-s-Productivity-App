import { planDay, type PlannedTask } from '../../domain/reminders/dayPlan';
import { suggestDoNow, type DoNowSuggestion } from '../../domain/reminders/doNow';
import { addDays, startOfDay } from '../../domain/reminders/occurrence';
import { formatShortDate, formatTime12h, parseIsoDate, toIsoDate } from '../../domain/reminders/schedule';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';

const REMINDER_STORAGE_KEY = STORAGE_KEYS.REMINDERS;
const NOTES_STORAGE_KEY = STORAGE_KEYS.NOTES;
const POMODORO_STORAGE_KEY = STORAGE_KEYS.POMODORO_STATE;

/** The card names this many of the newest reminders left over from earlier days and counts the rest. */
const MAX_OVERDUE_ROWS = 3;
/** The card names this many reminders for one day and counts the rest. */
const MAX_DAY_ROWS = 8;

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
  /** The time it is due, like "3:00 PM", or null when it has no time. */
  time: string | null;
  tag: string;
  /** True once its time has passed. Always true for one left over from an earlier day. */
  late: boolean;
  /** For a reminder left over from an earlier day: that day, like "Dec 19". */
  lateSince: string | null;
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
  /** Drawn beside a reminder: its time ("3:00 PM"), or "Overdue" with the time or day it was due. */
  due?: string;
  /** True for a reminder whose time has passed, so the card can mark it. */
  late?: boolean;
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
  /** Not done and due on an earlier day, oldest first. */
  overdue: CompactDueReminder[];
  /** Due today: reminders with a time in time order, then the ones without a time. */
  dueToday: CompactDueReminder[];
  /** Due tomorrow, in the same order. */
  dueTomorrow: CompactDueReminder[];
  /** Open reminders that no day is set for. */
  unscheduledActiveCount: number;
  /**
   * Where in `dueToday` the next reminder whose time has not passed sits, or null when nothing
   * is ahead. It is a place in the list and not an id, because damaged data can repeat an id.
   */
  nextUpIndex: number | null;
  notes: CompactNoteHighlight[];
}

export interface DailyBriefing {
  dateKey: string;
  todayPoints: BriefingPoint[];
  tomorrowPoints: BriefingPoint[];
  nudge: string;
  source: 'local';
  generatedAt: number;
}

/** How much there is, for the three ways in at the bottom of Home. */
export interface WorkspaceTotals {
  openReminders: number;
  notes: number;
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

function toDueReminder(task: PlannedTask, today: Date): CompactDueReminder {
  const { reminder } = task;
  const fromEarlierDay = task.late && task.day < toIsoDate(today);
  return {
    id: reminder.id,
    title: reminder.title,
    time: task.minutes === null ? null : formatTime12h(reminder.schedule?.time ?? ''),
    tag: reminder.tag,
    late: task.late,
    lateSince: fromEarlierDay ? formatShortDate(parseIsoDate(task.day), today.getFullYear()) : null
  };
}

/**
 * Reads this device's reminders, notes and focus timer and turns them into the Home summary,
 * as it stands at the moment `now`. Nothing is sent anywhere.
 */
export async function buildBriefingInput(now: Date = new Date()): Promise<{
  payload: BriefingContextPayload;
  dateKey: string;
  localFallback: DailyBriefing;
  /** When the summary stops being true: the next reminder's time passing, or midnight. */
  goodUntil: Date;
  /** What the "Do this now" card offers, the most pressing first. True for as long as the summary is. */
  doNow: DoNowSuggestion[];
  totals: WorkspaceTotals;
}> {
  const [reminders, notes, pomo] = await Promise.all([
    localStore.get<unknown>(REMINDER_STORAGE_KEY, []),
    localStore.get<RawNote[]>(NOTES_STORAGE_KEY, []),
    localStore.get<RawPomodoro>(POMODORO_STORAGE_KEY, {})
  ]);

  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const plan = planDay(reminders, now);
  const nextUpAt = plan.nextUp ? plan.today.indexOf(plan.nextUp) : -1;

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
    overdue: plan.earlier.map((task) => toDueReminder(task, today)),
    dueToday: plan.today.map((task) => toDueReminder(task, today)),
    dueTomorrow: plan.tomorrow.map((task) => toDueReminder(task, today)),
    unscheduledActiveCount: plan.undatedCount,
    nextUpIndex: nextUpAt >= 0 ? nextUpAt : null,
    notes: noteHighlights
  };

  const dateKey = toIsoDate(today);
  const localFallback = buildDeterministicBriefing(payload, dateKey);

  return {
    payload,
    dateKey,
    localFallback,
    goodUntil: plan.goodUntil,
    doNow: suggestDoNow(reminders, now, plan),
    totals: { openReminders: countOpen(reminders), notes: sortedNotes.length }
  };
}

/** Saved data can be damaged, so only what is really an unfinished reminder counts. */
function countOpen(reminders: unknown): number {
  if (!Array.isArray(reminders)) return 0;
  return reminders.filter(
    (r) => r && typeof r === 'object' && typeof r.title === 'string' && !r.completed
  ).length;
}

function countOf(count: number, thing: string): string {
  return `${count} ${thing}${count === 1 ? '' : 's'}`;
}

function buildReminderPoint(r: CompactDueReminder, prefix: string): BriefingPoint {
  const lateSince = r.lateSince ?? r.time;
  const due = r.late ? (lateSince ? `Overdue · ${lateSince}` : 'Overdue') : r.time;
  return {
    id: `${prefix}_${r.id}`,
    label: r.title,
    due: due ?? undefined,
    late: r.late,
    targetView: 'reminder',
    targetId: r.id
  };
}

/** The one reminder the line under the card names, and why it names it. */
interface NamedReminder {
  why: 'priority' | 'next' | 'anyTime';
  reminder: CompactDueReminder;
}

/**
 * Picks the reminder the line under the card names, if it names one. "Next up" is only ever a
 * reminder whose time is still ahead. The reminder handed back is the very one in the payload's
 * lists, so the rows can find it again without going by its id.
 */
function pickNamedReminder(payload: BriefingContextPayload): NamedReminder | null {
  const urgent = [...payload.overdue, ...payload.dueToday].find((r) => r.tag === 'Urgent');
  if (urgent) return { why: 'priority', reminder: urgent };

  const nextUp = payload.nextUpIndex === null ? undefined : payload.dueToday[payload.nextUpIndex];
  if (nextUp) return { why: 'next', reminder: nextUp };

  // Nothing with a time is ahead. A reminder without a time can still be done today.
  const anyTime = payload.dueToday.find((r) => !r.late);
  if (anyTime) return { why: 'anyTime', reminder: anyTime };

  return null;
}

/** The line under the card. */
function buildNudge(payload: BriefingContextPayload, named: NamedReminder | null): string {
  if (named?.why === 'priority') return `Priority first: "${named.reminder.title}"`;
  if (named?.why === 'next') {
    const { title, time } = named.reminder;
    return `Next up: "${title}"${time ? ` (${time})` : ''}`;
  }
  if (named?.why === 'anyTime') return `Any time today: "${named.reminder.title}"`;

  const lateCount = payload.overdue.length + payload.dueToday.length;
  if (lateCount > 0) {
    return `Nothing else is due today. ${countOf(lateCount, 'overdue reminder')} to catch up on.`;
  }

  return 'Click any point above to jump right in.';
}

/**
 * Cuts a list of reminders down to `max` rows, taken from its start or from its end. The
 * reminder the line under the card names is never cut: it takes the place of the kept row
 * nearest the cut, which also leaves the rows in their order.
 */
function keepRows(
  rows: CompactDueReminder[],
  max: number,
  from: 'start' | 'end',
  mustShow: CompactDueReminder | undefined
): CompactDueReminder[] {
  if (rows.length <= max) return rows;
  const kept = from === 'start' ? rows.slice(0, max) : rows.slice(-max);
  if (!mustShow || !rows.includes(mustShow) || kept.includes(mustShow)) return kept;
  return from === 'start' ? [...kept.slice(0, -1), mustShow] : [mustShow, ...kept.slice(1)];
}

/**
 * The card draws its rows by their ids, so no two rows of a column may share one. Saved
 * reminders can repeat an id when data is damaged, and a saved id could also look like one of
 * the card's own rows. A second row with the same id gets a number added to it.
 */
function withUniqueIds(points: BriefingPoint[]): BriefingPoint[] {
  const used = new Set<string>();
  return points.map((point) => {
    let id = point.id;
    for (let copy = 2; used.has(id); copy += 1) id = `${point.id}_${copy}`;
    used.add(id);
    return id === point.id ? point : { ...point, id };
  });
}

export function buildDeterministicBriefing(
  payload: BriefingContextPayload,
  dateKey = toIsoDate(new Date())
): DailyBriefing {
  const todayPoints: BriefingPoint[] = [];
  const named = pickNamedReminder(payload);

  // Late reminders come first, oldest first. Only the newest few are named.
  const overdueRows = keepRows(payload.overdue, MAX_OVERDUE_ROWS, 'end', named?.reminder);
  const hiddenOverdue = payload.overdue.length - overdueRows.length;
  if (hiddenOverdue > 0) {
    // The hidden ones are the oldest, unless the named reminder was kept in from among them.
    const hiddenAreOldest = overdueRows[0] === payload.overdue[hiddenOverdue];
    todayPoints.push({
      id: 'today_overdue_older',
      label: countOf(hiddenOverdue, hiddenAreOldest ? 'older overdue reminder' : 'more overdue reminder'),
      targetView: 'reminder'
    });
  }
  overdueRows.forEach((r) => {
    todayPoints.push(buildReminderPoint(r, 'late'));
  });

  keepRows(payload.dueToday, MAX_DAY_ROWS, 'start', named?.reminder).forEach((r) => {
    todayPoints.push(buildReminderPoint(r, 'today'));
  });
  if (payload.dueToday.length > MAX_DAY_ROWS) {
    todayPoints.push({
      id: 'today_more',
      label: `+${payload.dueToday.length - MAX_DAY_ROWS} more today`,
      targetView: 'reminder'
    });
  }

  if (payload.unscheduledActiveCount > 0) {
    todayPoints.push({
      id: 'today_undated',
      label: `${countOf(payload.unscheduledActiveCount, 'reminder')} with no date`,
      targetView: 'reminder'
    });
  }

  if (payload.pomodoro.sessionsDone > 0) {
    todayPoints.push({
      id: 'today_pomo_done',
      label: `${payload.pomodoro.minutesFocused}m focused in Focus Timer`,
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
      label: 'Clear slate. Add a quick task or start a sprint',
      targetView: 'reminder'
    });
  }

  const tomorrowPoints: BriefingPoint[] = payload.dueTomorrow
    .slice(0, MAX_DAY_ROWS)
    .map((r) => buildReminderPoint(r, 'tmr'));
  if (payload.dueTomorrow.length > MAX_DAY_ROWS) {
    tomorrowPoints.push({
      id: 'tmr_more',
      label: `+${payload.dueTomorrow.length - MAX_DAY_ROWS} more tomorrow`,
      targetView: 'reminder'
    });
  }

  if (tomorrowPoints.length === 0) {
    tomorrowPoints.push({
      id: 'tmr_clear',
      label: 'Nothing scheduled yet. Click to plan tomorrow',
      targetView: 'reminder'
    });
  }

  return {
    dateKey,
    todayPoints: withUniqueIds(todayPoints),
    tomorrowPoints: withUniqueIds(tomorrowPoints),
    nudge: buildNudge(payload, named),
    source: 'local',
    generatedAt: Date.now()
  };
}
