import type { RepeatFrequency } from '../../domain/reminders/types';
import { escapeHtml } from '../security/sanitizeHtml';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { uid } from '../utils/uid';
import { parseSpokenReminder } from '../voice/voiceCleaner';
import { localBridgeFetch } from './localBridge';

const NOTES_STORAGE_KEY = STORAGE_KEYS.NOTES;

let pendingFocusTask: string | null = null;
let pendingHighlightTarget: { view: 'pomodoro' | 'reminder' | 'notes'; id?: string } | null = null;

export function setPendingFocusTask(task: string): void {
  pendingFocusTask = task.trim();
}

export function consumePendingFocusTask(): string | null {
  const task = pendingFocusTask;
  pendingFocusTask = null;
  return task;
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

/**
 * How long a sprint that was asked for waits for the Reminders page to open. The page opens
 * right after the press. A request older than this was never picked up (the page failed to
 * load, say), and must not start a sprint out of nowhere when Reminders is opened much later.
 */
const PENDING_SPRINT_MS = 15_000;
let pendingSprint: { ids: string[]; askedAt: number } | null = null;

/**
 * Asks the Reminders page to start a quick sprint through these tasks as soon as it opens.
 * Kept in memory only: nothing is saved and nothing is sent.
 */
export function setPendingSprint(ids: readonly string[]): void {
  pendingSprint = ids.length > 0 ? { ids: [...ids], askedAt: Date.now() } : null;
}

/** Hands over the sprint that was asked for, once. Null when none was, or when it is too old. */
export function consumePendingSprint(): string[] | null {
  const pending = pendingSprint;
  pendingSprint = null;
  if (!pending) return null;
  // A device clock that was set back must not throw a fresh request away.
  return Date.now() - pending.askedAt <= PENDING_SPRINT_MS ? pending.ids : null;
}

interface MinimalReminder {
  id: string;
  title: string;
  tag: 'General' | 'Today' | 'Urgent';
  completed: boolean;
  completedAt?: number | null;
  createdAt?: number;
  updatedAt?: number;
  schedule?: {
    date: string | null;
    time: string | null;
    repeat: RepeatFrequency;
    weeklyDays?: number[];
    customEvery?: number;
    customUnit?: 'days';
  } | null;
  subReminders: never[];
  sourceNoteId?: string;
  sourceNoteTitle?: string;
}

export async function createScheduledRemindersBatch(
  items: Array<{
    title: string;
    date: string | null;
    time: string | null;
    tag: 'General' | 'Today' | 'Urgent';
    /** Only there when it comes again. */
    repeat?: Exclude<RepeatFrequency, 'none'>;
    weeklyDays?: number[];
    sourceNoteId?: string;
    sourceNoteTitle?: string;
  }>
): Promise<number> {
  const valid = items
    .map((item) => ({
      ...item,
      cleanTitle: item.title.replace(/\s+/g, ' ').trim().slice(0, 140)
    }))
    .filter((item) => Boolean(item.cleanTitle));
  if (valid.length === 0) return 0;

  const current = await localStore.get<MinimalReminder[]>(STORAGE_KEYS.REMINDERS, []);
  const now = Date.now();
  const created: MinimalReminder[] = valid.map((item, idx) => ({
    id: uid(),
    title: item.cleanTitle,
    tag: item.tag,
    completed: false,
    createdAt: now + idx,
    updatedAt: now + idx,
    schedule:
      item.date || item.time || item.repeat
        ? {
            date: item.date,
            time: item.time,
            repeat: item.repeat ?? 'none',
            weeklyDays: item.weeklyDays ?? [],
            customEvery: 2,
            customUnit: 'days'
          }
        : null,
    subReminders: [],
    ...(item.sourceNoteId
      ? {
          sourceNoteId: item.sourceNoteId,
          sourceNoteTitle: (item.sourceNoteTitle || 'Untitled Note').trim().slice(0, 120)
        }
      : {})
  }));

  const existing = Array.isArray(current) ? current : [];
  const next: MinimalReminder[] = [...created, ...existing];
  await localStore.change(STORAGE_KEYS.REMINDERS, { items: existing }, { items: next });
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

export async function createReminderFromText(
  rawText: string,
  sourceNote?: { noteId: string; noteTitle?: string }
): Promise<boolean> {
  const cleanedRaw = rawText.replace(/\s+/g, ' ').trim();
  if (!cleanedRaw) return false;
  const { title, tag, ...when } = parseSpokenReminder(cleanedRaw);
  const added = await createScheduledRemindersBatch([
    {
      title: title || cleanedRaw.slice(0, 140),
      ...when,
      tag: tag === 'General' ? 'Today' : tag,
      ...(sourceNote
        ? { sourceNoteId: sourceNote.noteId, sourceNoteTitle: sourceNote.noteTitle }
        : {})
    }
  ]);
  return added > 0;
}

/**
 * Extracts unchecked TipTap checklist items (`data-type="taskItem"`) from note HTML.
 */
export function extractUncheckedChecklistTasks(noteHtml: string): string[] {
  if (!noteHtml || !noteHtml.includes('taskItem')) return [];
  const tasks: string[] = [];
  const seen = new Set<string>();

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(noteHtml, 'text/html');
      const nodes = doc.querySelectorAll('li[data-type="taskItem"]');
      nodes.forEach((node) => {
        if (node.getAttribute('data-checked') === 'true') return;
        const clone = node.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('ul, ol').forEach((sub) => sub.remove());
        const text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        if (text && !seen.has(text.toLowerCase())) {
          seen.add(text.toLowerCase());
          tasks.push(text.slice(0, 140));
        }
      });
      return tasks;
    } catch {
      // Fallback below.
    }
  }

  const re = /<li[^>]*data-type="taskItem"[^>]*data-checked="false"[^>]*>([\s\S]*?)<\/li>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(noteHtml)) !== null) {
    const text = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text && !seen.has(text.toLowerCase())) {
      seen.add(text.toLowerCase());
      tasks.push(text.slice(0, 140));
    }
  }
  return tasks;
}

/**
 * Turns unchecked checklist items inside a Note into scheduled Reminders linked back
 * to that note, skipping items whose titles already exist in the account.
 */
export async function syncNoteChecklistToReminders(
  noteId: string,
  noteTitle: string,
  noteHtml: string
): Promise<{ added: number; total: number }> {
  const unchecked = extractUncheckedChecklistTasks(noteHtml);
  if (unchecked.length === 0) return { added: 0, total: 0 };

  const existing = await localStore.get<MinimalReminder[]>(STORAGE_KEYS.REMINDERS, []);
  const existingTitles = new Set(
    (Array.isArray(existing) ? existing : [])
      .filter((r) => !r.completed)
      .map((r) => r.title.trim().toLowerCase())
  );

  const toCreate = unchecked
    .map((raw) => {
      const { title, tag, ...when } = parseSpokenReminder(raw);
      return {
        title: (title || raw).slice(0, 140),
        ...when,
        tag: (tag === 'General' ? 'Today' : tag) as 'General' | 'Today' | 'Urgent',
        sourceNoteId: noteId,
        sourceNoteTitle: noteTitle || 'Untitled Note'
      };
    })
    .filter((item) => item.title && !existingTitles.has(item.title.toLowerCase()));

  if (toCreate.length === 0) {
    return { added: 0, total: unchecked.length };
  }

  const added = await createScheduledRemindersBatch(toCreate);
  return { added, total: unchecked.length };
}

export async function toggleLinkedReminderById(reminderId: string): Promise<void> {
  const current = await localStore.get<MinimalReminder[]>(STORAGE_KEYS.REMINDERS, []);
  if (!Array.isArray(current)) return;
  const now = Date.now();
  const next = current.map((rem) => {
    if (rem.id !== reminderId) return rem;
    const nextCompleted = !rem.completed;
    return {
      ...rem,
      completed: nextCompleted,
      completedAt: nextCompleted ? now : null,
      updatedAt: now
    };
  });
  await localStore.change(STORAGE_KEYS.REMINDERS, { items: current }, { items: next });
  window.dispatchEvent(
    new CustomEvent('playground:reminders-updated', { detail: { external: true } })
  );
  void localBridgeFetch('/api/reminders', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminders: next })
  });
}

interface MinimalNote {
  id: string;
  title: string;
  html: string;
  updatedAt: number;
}

export async function appendFocusLogToNotes(taskLabel: string, minutes: number): Promise<string> {
  const current = await localStore.get<MinimalNote[]>(NOTES_STORAGE_KEY, []);
  const items = Array.isArray(current) ? current : [];
  const list = [...items];

  const now = new Date();
  const timeStr = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const dateStr = now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const label = taskLabel.trim() || 'Focus sprint';
  const entryHtml = `<li><strong>${minutes}m Focus</strong>: ${escapeHtml(label)} <em>(${dateStr}, ${timeStr})</em></li>`;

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

  await localStore.change(NOTES_STORAGE_KEY, { items }, { items: list });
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
