import { titleFrom } from '../../domain/notes/title';
import type { ReminderItem, RepeatFrequency } from '../../domain/reminders/types';
import { escapeHtml } from '../security/sanitizeHtml';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { uid } from '../utils/uid';
import { parseSpokenReminder } from '../voice/voiceCleaner';
import { localBridgeFetch } from './localBridge';

const NOTES_STORAGE_KEY = STORAGE_KEYS.NOTES;

let pendingFocusTask: string | null = null;
let pendingHighlightTarget: { view: 'pomodoro' | 'reminder' | 'notes'; id?: string } | null = null;
const highlightListeners = new Set<() => void>();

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
  highlightListeners.forEach((tell) => tell());
}

/** Tells a page that is already open when something is asked for. Returns how to stop. */
export function onPendingHighlightTarget(listener: () => void): () => void {
  highlightListeners.add(listener);
  return () => highlightListeners.delete(listener);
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
 * How long something that one page asked for waits for the other page to open. That happens right
 * after the press. A request older than this was never picked up (the page failed to load, say), and
 * must not start a sprint or open a note out of nowhere when that page is opened much later.
 */
const PENDING_MS = 15_000;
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
  return Date.now() - pending.askedAt <= PENDING_MS ? pending.ids : null;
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

/** A line of a checklist as a reminder: its title is what the line says without the day and the time in it. */
function taskOf(line: string) {
  const { title, tag, ...when } = parseSpokenReminder(line);
  return {
    title: (title || line).slice(0, 140).trim(),
    ...when,
    tag: (tag === 'General' ? 'Today' : tag) as 'General' | 'Today' | 'Urgent'
  };
}

/**
 * Finds the open reminder that a line of this note has already. One with the same name counts, wherever
 * it came from, but the one that was made from this note comes first.
 */
export function openReminders(noteId: string, reminders: readonly ReminderItem[]) {
  const byTitle = new Map<string, ReminderItem>();
  for (const reminder of reminders) {
    if (reminder.completed) continue;
    const title = reminder.title.trim().toLowerCase();
    const known = byTitle.get(title);
    if (!known || (reminder.sourceNoteId === noteId && known.sourceNoteId !== noteId)) byTitle.set(title, reminder);
  }
  return (line: string) => byTitle.get(taskOf(line).title.toLowerCase());
}

/** The unticked checklist items of a note that have no reminder yet. */
export function checklistWithoutReminders(
  noteId: string,
  noteHtml: string,
  reminders: ReadonlyArray<{ title: string; completed: boolean; sourceNoteId?: string | null }>
) {
  // An open reminder with the same name counts, wherever it came from. A finished one counts
  // when it came from this note, or a task that is done would be offered again.
  const known = new Set(
    reminders
      .filter((reminder) => !reminder.completed || reminder.sourceNoteId === noteId)
      .map((reminder) => reminder.title.trim().toLowerCase())
  );
  return extractUncheckedChecklistTasks(noteHtml)
    .map(taskOf)
    .filter((item) => item.title && !known.has(item.title.toLowerCase()));
}

/** Turns those items into scheduled reminders that lead back to the note. */
export async function syncNoteChecklistToReminders(
  noteId: string,
  noteTitle: string,
  noteHtml: string
): Promise<{ added: number; total: number }> {
  const total = extractUncheckedChecklistTasks(noteHtml).length;
  if (total === 0) return { added: 0, total };

  const existing = await localStore.get<MinimalReminder[]>(STORAGE_KEYS.REMINDERS, []);
  const missing = checklistWithoutReminders(noteId, noteHtml, Array.isArray(existing) ? existing : []);
  if (missing.length === 0) return { added: 0, total };

  const added = await createScheduledRemindersBatch(
    missing.map((item) => ({ ...item, sourceNoteId: noteId, sourceNoteTitle: noteTitle || 'Untitled Note' }))
  );
  return { added, total };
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
  createdAt?: number;
  updatedAt: number;
}

let noteToOpen: { id: string; isWriting: boolean; askedAt: number } | null = null;

/** Asks for a note to open, to read or to write in. Go to Notes after that. */
export function askToOpenNote(id: string, isWriting = false): void {
  noteToOpen = { id, isWriting, askedAt: Date.now() };
}

/**
 * The note that another page asked for, once, as soon as `isThere` says that it is in the list. One
 * that was deleted meanwhile, or that belongs to somebody else, never is, and is soon forgotten.
 */
export function consumeNoteToOpen(isThere: (id: string) => boolean): { id: string; isWriting: boolean } | null {
  const asked = noteToOpen;
  if (!asked) return null;
  const isOld = Date.now() - asked.askedAt > PENDING_MS;
  if (!isOld && !isThere(asked.id)) return null;
  noteToOpen = null;
  return isOld ? null : { id: asked.id, isWriting: asked.isWriting };
}

/**
 * Saves a new note with these words as its title. Go to Notes after that: it opens there, ready to
 * write in. Gives back the id of the note, or null when there were no words or it was not saved.
 */
export async function startNote(words: string): Promise<string | null> {
  const title = titleFrom(words);
  if (!title) return null;
  const readNotes = async () => {
    const saved = await localStore.get<MinimalNote[]>(NOTES_STORAGE_KEY, []);
    return Array.isArray(saved) ? saved : [];
  };
  const now = Date.now();
  const note: MinimalNote = { id: uid(), title, html: '', createdAt: now, updatedAt: now };
  const items = await readNotes();
  const list = [note, ...items];
  await localStore.change(NOTES_STORAGE_KEY, { items }, { items: list });
  if (!(await readNotes()).some(({ id }) => id === note.id)) return null;
  askToOpenNote(note.id, true);
  void localBridgeFetch('/api/notes', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes: list })
  });
  window.dispatchEvent(
    new CustomEvent('playground:notes-updated', { detail: { external: true } })
  );
  return note.id;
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
    new CustomEvent('playground:notes-updated', { detail: { external: true } })
  );
  return targetId;
}
