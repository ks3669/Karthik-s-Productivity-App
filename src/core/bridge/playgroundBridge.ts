import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { uid } from '../utils/uid';
import { localBridgeFetch } from './localBridge';

const REMINDER_STORAGE_KEY = STORAGE_KEYS.REMINDERS;
const NOTES_STORAGE_KEY = STORAGE_KEYS.NOTES;

let pendingFocusTask: string | null = null;
let pendingNoteId: string | null = null;
let pendingHighlightTarget: { view: 'pomodoro' | 'reminder' | 'notes'; id?: string } | null = null;

export function setPendingFocusTask(task: string): void {
  pendingFocusTask = task.trim();
}

export function consumePendingFocusTask(): string | null {
  const task = pendingFocusTask;
  pendingFocusTask = null;
  return task;
}

export function setPendingNoteId(noteId: string): void {
  pendingNoteId = noteId;
}

export function consumePendingNoteId(): string | null {
  const id = pendingNoteId;
  pendingNoteId = null;
  return id;
}

export function setPendingHighlightTarget(
  view: 'pomodoro' | 'reminder' | 'notes',
  id?: string
): void {
  pendingHighlightTarget = { view, id };
}

export function consumePendingHighlightTarget(
  view: 'pomodoro' | 'reminder' | 'notes'
): { id?: string } | null {
  if (!pendingHighlightTarget || pendingHighlightTarget.view !== view) return null;
  const hit = { id: pendingHighlightTarget.id };
  pendingHighlightTarget = null;
  return hit;
}

interface MinimalReminder {
  id: string;
  title: string;
  tag: 'General' | 'Today' | 'Urgent';
  completed: boolean;
  createdAt?: number;
  schedule?: {
    date: string | null;
    time: string | null;
    repeat: 'none';
    weeklyDays?: number[];
    customEvery?: number;
    customUnit?: 'days';
  } | null;
  subReminders: never[];
}

export async function createScheduledRemindersBatch(
  items: Array<{
    title: string;
    date: string | null;
    time: string | null;
    tag: 'General' | 'Today' | 'Urgent';
  }>
): Promise<number> {
  const valid = items
    .map((item) => ({
      ...item,
      cleanTitle: item.title.replace(/\s+/g, ' ').trim().slice(0, 140)
    }))
    .filter((item) => Boolean(item.cleanTitle));
  if (valid.length === 0) return 0;

  const current = await localStore.get<MinimalReminder[]>(REMINDER_STORAGE_KEY, []);
  const now = Date.now();
  const created: MinimalReminder[] = valid.map((item, idx) => ({
    id: uid(),
    title: item.cleanTitle,
    tag: item.tag,
    completed: false,
    createdAt: now + idx,
    schedule:
      item.date || item.time
        ? {
            date: item.date,
            time: item.time,
            repeat: 'none',
            weeklyDays: [],
            customEvery: 2,
            customUnit: 'days'
          }
        : null,
    subReminders: []
  }));

  const next: MinimalReminder[] = [...created, ...(Array.isArray(current) ? current : [])];
  await localStore.set(REMINDER_STORAGE_KEY, next);
  window.dispatchEvent(
    new CustomEvent('playground:reminders-updated', { detail: { external: true } })
  );
  void localBridgeFetch('/api/reminders', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminders: next })
  });
  return created.length;
}

export async function createReminderFromText(rawText: string): Promise<boolean> {
  const clean = rawText.replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!clean) return false;

  const current = await localStore.get<MinimalReminder[]>(REMINDER_STORAGE_KEY, []);
  const next: MinimalReminder[] = [
    {
      id: uid(),
      title: clean,
      tag: 'Today',
      completed: false,
      createdAt: Date.now(),
      schedule: null,
      subReminders: []
    },
    ...(Array.isArray(current) ? current : [])
  ];

  await localStore.set(REMINDER_STORAGE_KEY, next);
  window.dispatchEvent(
    new CustomEvent('playground:reminders-updated', { detail: { external: true } })
  );

  void localBridgeFetch('/api/reminders', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminders: next })
  });

  return true;
}

interface MinimalNote {
  id: string;
  title: string;
  html: string;
  updatedAt: number;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function appendFocusLogToNotes(taskLabel: string, minutes: number): Promise<string> {
  const current = await localStore.get<MinimalNote[]>(NOTES_STORAGE_KEY, []);
  const list = Array.isArray(current) ? [...current] : [];

  const now = new Date();
  const timeStr = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const dateStr = now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const label = taskLabel.trim() || 'Focus sprint';
  const entryHtml = `<li><strong>${minutes}m Focus</strong> — ${escapeHtml(label)} <em>(${dateStr}, ${timeStr})</em></li>`;

  const existingIdx = list.findIndex(
    (n) => n.title.trim().toLowerCase() === 'daily focus log'
  );

  let targetId: string;
  if (existingIdx >= 0) {
    const note = list[existingIdx];
    targetId = note.id;
    const hasUl = note.html.includes('</ul>');
    const nextHtml = hasUl
      ? note.html.replace('</ul>', `${entryHtml}</ul>`)
      : `${note.html}<ul>${entryHtml}</ul>`;
    list[existingIdx] = { ...note, html: nextHtml, updatedAt: Date.now() };
  } else {
    targetId = uid();
    list.unshift({
      id: targetId,
      title: 'Daily Focus Log',
      html: `<ul>${entryHtml}</ul>`,
      updatedAt: Date.now()
    });
  }

  await localStore.set(NOTES_STORAGE_KEY, list);
  void localBridgeFetch('/api/notes', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes: list })
  });
  window.dispatchEvent(
    new CustomEvent('playground:notes-updated', { detail: { external: true, activeId: targetId } })
  );
  return targetId;
}
