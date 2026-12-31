import { beginningOf, noteTitleFrom } from '../../domain/notes/title';
import { isSeveral } from '../../domain/reminders/pasted';
import { readReminder, type ReadReminder } from '../../domain/reminders/readReminder';
import { fitTitle } from '../../domain/reminders/title';
import type { ReminderItem, RepeatFrequency } from '../../domain/reminders/types';
import { escapeHtml } from '../security/sanitizeHtml';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { onAccountLeft } from '../storage/scope';
import { uid } from '../utils/uid';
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

let askedDay: { day: string; at: number } | null = null;

/** The calendar opens at this day (YYYY-MM-DD), ready to add something for it. */
export function askForDay(day: string): void {
  askedDay = { day, at: Date.now() };
}

export function consumeAskedDay(): string | null {
  const asked = askedDay;
  askedDay = null;
  return asked && Date.now() - asked.at < PENDING_MS ? asked.day : null;
}

let askedPlace: { id: string; day: string; at: number } | null = null;
const placeListeners = new Set<() => void>();

/** The calendar turns to this reminder on its day (YYYY-MM-DD) and lights it, also when it is open already. */
export function askForPlace(id: string, day: string): void {
  askedPlace = { id, day, at: Date.now() };
  placeListeners.forEach((tell) => tell());
}

/** Tells a calendar that is there already. Returns how to stop. */
export function onAskedPlace(listener: () => void): () => void {
  placeListeners.add(listener);
  return () => placeListeners.delete(listener);
}

export function consumeAskedPlace(): { id: string; day: string } | null {
  const asked = askedPlace;
  askedPlace = null;
  return asked && Date.now() - asked.at < PENDING_MS ? { id: asked.id, day: asked.day } : null;
}

/**
 * How long something that one page asked for waits for the other page to open. That happens right
 * after the press. A request older than this was never picked up (the page failed to load, say), and
 * must not open a note out of nowhere when that page is opened much later.
 */
const PENDING_MS = 15_000;

/**
 * Saves new reminders. Gives back the ones that are in the list now. While the vault of an account is
 * locked, for example, the storage keeps nothing and does not complain.
 */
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
): Promise<ReminderItem[]> {
  const valid = items
    .map((item) => ({
      ...item,
      cleanTitle: fitTitle(item.title.replace(/\s+/g, ' ').trim())
    }))
    .filter((item) => Boolean(item.cleanTitle));
  if (valid.length === 0) return [];

  const readList = async () => {
    const saved = await localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
    return Array.isArray(saved) ? saved : [];
  };
  const existing = await readList();
  const now = Date.now();
  const created: ReminderItem[] = valid.map((item, idx) => ({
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
          sourceNoteTitle: beginningOf((item.sourceNoteTitle || 'Untitled Note').trim(), 120)
        }
      : {})
  }));

  const next = [...created, ...existing];
  await localStore.change(STORAGE_KEYS.REMINDERS, { items: existing }, { items: next });
  window.dispatchEvent(
    new CustomEvent('playground:reminders-updated', { detail: { external: true } })
  );
  void localBridgeFetch('/api/reminders', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminders: next })
  });
  const saved = new Set((await readList()).map((reminder) => reminder?.id));
  return created.filter(({ id }) => saved.has(id));
}

/**
 * Makes a reminder of typed words, with the day and the time in them. Gives back the reminder it made,
 * or nothing when there were no words or it was not saved.
 */
export async function createReminderFromText(
  rawText: string,
  sourceNote?: { noteId: string; noteTitle?: string }
): Promise<ReminderItem | undefined> {
  const cleanedRaw = rawText.replace(/\s+/g, ' ').trim();
  if (!cleanedRaw) return undefined;
  const [made] = await createReminders([readReminder(cleanedRaw)], sourceNote);
  return made;
}

/**
 * Saves reminders whose words were read already, for example after somebody pressed another day for them. Gives back
 * the ones that are in the list now. One without a mark is for today, as everything that is written on Home.
 */
export const createReminders = (all: readonly ReadReminder[], sourceNote?: { noteId: string; noteTitle?: string }): Promise<ReminderItem[]> =>
  createScheduledRemindersBatch(all.map((read) => ({
    ...read,
    tag: read.tag === 'General' ? ('Today' as const) : read.tag,
    ...(sourceNote && { sourceNoteId: sourceNote.noteId, sourceNoteTitle: sourceNote.noteTitle })
  })));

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
          tasks.push(text);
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
    const text = (match[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text && !seen.has(text.toLowerCase())) {
      seen.add(text.toLowerCase());
      tasks.push(text);
    }
  }
  return tasks;
}

/** A line of a checklist as a reminder: its title is what the line says without the day and the time in it. */
function taskOf(line: string) {
  const { title, tag, ...when } = readReminder(line);
  return {
    title: fitTitle(title),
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

  const existing = await localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
  const missing = checklistWithoutReminders(noteId, noteHtml, Array.isArray(existing) ? existing : []);
  if (missing.length === 0) return { added: 0, total };

  const added = await createScheduledRemindersBatch(
    missing.map((item) => ({ ...item, sourceNoteId: noteId, sourceNoteTitle: noteTitle || 'Untitled Note' }))
  );
  return { added: added.length, total };
}

export async function toggleLinkedReminderById(reminderId: string): Promise<void> {
  const current = await localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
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

// What one person asked another page for is nothing for the next one.
onAccountLeft(() => {
  pendingFocusTask = null;
  pendingHighlightTarget = null;
  noteToOpen = null;
});

const NOTE_ASKED = 'playground:note-asked';

/** Asks for a note to open, to read or to write in. Go to Notes after that. */
export function askToOpenNote(id: string, isWriting = false): void {
  noteToOpen = { id, isWriting, askedAt: Date.now() };
  window.dispatchEvent(new Event(NOTE_ASKED));
}

/** For Notes itself: somebody may ask while it is there already. */
export function onNoteAsked(run: () => void): () => void {
  window.addEventListener(NOTE_ASKED, run);
  return () => window.removeEventListener(NOTE_ASKED, run);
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

/** Pasted lines stay lines. The first one is the title, and is only in the note as well when it is too long for one. */
function asNote(words: string): { title: string; html: string } {
  const lines = isSeveral(words) ? words.trim().split(/\r\n?|\n/) : [words.trim()];
  const { title, isLonger } = noteTitleFrom(lines[0] ?? '');
  const below = isLonger ? lines : lines.slice(1);
  // An empty line between the title and the rest is there already.
  while (!isLonger && below[0]?.trim() === '') below.shift();
  return { title, html: below.map((line) => `<p>${escapeHtml(line.trimEnd())}</p>`).join('') };
}

/**
 * Saves a new note with these words as its title, or in the note itself when there are many. Go to
 * Notes after that: it opens there, ready to write in. Gives back the id of the note, or null when
 * there were no words or it was not saved.
 */
export async function startNote(words: string): Promise<string | null> {
  const { title, html } = asNote(words);
  if (!title) return null;
  const readNotes = async () => {
    const saved = await localStore.get<MinimalNote[]>(NOTES_STORAGE_KEY, []);
    return Array.isArray(saved) ? saved : [];
  };
  const now = Date.now();
  const note: MinimalNote = { id: uid(), title, html, createdAt: now, updatedAt: now };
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
  const note = list[existingIdx];
  if (note) {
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
