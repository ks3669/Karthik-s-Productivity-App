import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import type {
  ExportBundle,
  ExportNoteEntry,
  ExportNoteLine,
  ExportReminderEntry,
  ExportScope
} from './types';

const REMINDER_STORAGE_KEY = STORAGE_KEYS.REMINDERS;
const NOTES_STORAGE_KEY = STORAGE_KEYS.NOTES;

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
  tag: string;
  completed: boolean;
  schedule?: RawSchedule | null;
  subReminders?: Array<{ id: string; title: string; completed: boolean }>;
}

interface RawNote {
  id: string;
  title: string;
  html: string;
  updatedAt: number;
}

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatClock(value: string): string {
  const [hours = '', minutes = ''] = value.split(':');
  const h = parseInt(hours, 10);
  const m = parseInt(minutes, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

function formatScheduleText(schedule?: RawSchedule | null): string {
  if (!schedule) return '';
  if (!schedule.date && !schedule.time && schedule.repeat === 'none') return '';
  const parts: string[] = [];
  if (schedule.date) {
    const [y = NaN, m, d] = schedule.date.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(y, (m || 1) - 1, d || 1);
    const base = `${SHORT_MONTH_NAMES[dt.getMonth()]} ${dt.getDate()}`;
    parts.push(dt.getFullYear() !== new Date().getFullYear() ? `${base}, ${dt.getFullYear()}` : base);
  }
  if (schedule.time) {
    const time = formatClock(schedule.time);
    if (time) parts.push(time);
  }
  if (schedule.repeat && schedule.repeat !== 'none') {
    if (schedule.repeat === 'weekly' && schedule.weeklyDays && schedule.weeklyDays.length > 0) {
      const names = [...schedule.weeklyDays]
        .sort((a, b) => a - b)
        .map((i) => SHORT_WEEKDAYS[i])
        .join(', ');
      parts.push(`Weekly (${names})`);
    } else if (schedule.repeat === 'custom') {
      parts.push(`Every ${schedule.customEvery || 2} ${schedule.customUnit || 'days'}`);
    } else {
      parts.push(schedule.repeat.charAt(0).toUpperCase() + schedule.repeat.slice(1));
    }
  }
  return parts.join(' · ');
}

function getDirectLiText(li: HTMLElement): string {
  const clone = li.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('ol, ul').forEach((childList) => childList.remove());
  return (clone.textContent || '').replace(/\s+/g, ' ').trim();
}

export function parseNoteHtmlToLines(html: string): ExportNoteLine[] {
  if (!html || !html.trim()) return [];
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const lines: ExportNoteLine[] = [];

  function walkList(listEl: HTMLElement, indent: number, numberPrefix: number[]) {
    const isTaskList = listEl.tagName === 'UL' && listEl.getAttribute('data-type') === 'taskList';
    const isOrdered = listEl.tagName === 'OL';
    let counter = 0;

    Array.from(listEl.children).forEach((child) => {
      if (child.tagName === 'LI') {
        const isTaskItem = isTaskList || child.getAttribute('data-type') === 'taskItem';
        if (isTaskItem) {
          const checked = child.getAttribute('data-checked') === 'true';
          const text = getDirectLiText(child as HTMLElement);
          if (text) {
            lines.push({
              kind: 'check',
              indent,
              prefix: checked ? '[x]' : '[ ]',
              text,
              checked
            });
          }
          child.querySelectorAll(':scope > ol, :scope > ul, :scope > div > ol, :scope > div > ul').forEach((nested) => {
            walkList(nested as HTMLElement, indent + 1, numberPrefix);
          });
          return;
        }

        counter += 1;
        const nextNumPath = isOrdered ? [...numberPrefix, counter] : numberPrefix;
        const text = getDirectLiText(child as HTMLElement);
        if (text) {
          lines.push({
            kind: isOrdered ? 'ol' : 'ul',
            indent,
            prefix: isOrdered ? `${nextNumPath.join('.')}.` : '•',
            text
          });
        }
        Array.from(child.children).forEach((nested) => {
          if (nested.tagName === 'OL' || nested.tagName === 'UL') {
            walkList(nested as HTMLElement, indent + 1, nextNumPath);
          }
        });
      } else if (child.tagName === 'OL' || child.tagName === 'UL') {
        walkList(child as HTMLElement, indent + 1, numberPrefix);
      }
    });
  }

  function walkCheck(el: HTMLElement) {
    const cb = el.querySelector('input[type="checkbox"]');
    const checked = Boolean(cb?.hasAttribute('checked'));
    const txt = (el.querySelector('.note-check-text')?.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (txt) {
      lines.push({
        kind: 'check',
        indent: 0,
        prefix: checked ? '[x]' : '[ ]',
        text: txt,
        checked
      });
    }
  }

  function walkBlock(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt) {
        lines.push({ kind: 'p', indent: 0, prefix: '', text: txt });
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;

    if (el.classList.contains('note-check-row')) {
      walkCheck(el);
      return;
    }

    if (tag === 'OL' || tag === 'UL') {
      walkList(el, 0, []);
      return;
    }

    if (tag === 'H1' || tag === 'H2') {
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt) {
        lines.push({ kind: tag.toLowerCase() as 'h1' | 'h2', indent: 0, prefix: '', text: txt });
      }
      return;
    }

    if (tag === 'P' || tag === 'DIV') {
      const hasNestedLists = Boolean(el.querySelector('ol, ul, .note-check-row, h1, h2'));
      if (hasNestedLists) {
        Array.from(el.childNodes).forEach(walkBlock);
      } else {
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) {
          lines.push({ kind: 'p', indent: 0, prefix: '', text: txt });
        }
      }
      return;
    }

    Array.from(el.childNodes).forEach(walkBlock);
  }

  Array.from(doc.body.childNodes).forEach(walkBlock);
  return lines;
}

export async function collectExportBundle(
  scope: ExportScope,
  singleNoteId?: string
): Promise<ExportBundle> {
  const now = new Date();
  const exportedAtLabel = now.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });

  const bundle: ExportBundle = {
    documentTitle:
      scope === 'all'
        ? 'Productivity Hub: Complete Export'
        : scope === 'reminders'
          ? 'Reminders | Productivity Hub'
          : scope === 'note-single'
            ? 'Note Export | Productivity Hub'
            : 'All Notes | Productivity Hub',
    exportedAtIso: now.toISOString(),
    exportedAtLabel,
    scope
  };

  if (scope === 'all' || scope === 'reminders') {
    const rawReminders = await localStore.get<RawReminder[]>(REMINDER_STORAGE_KEY, []);
    const list = Array.isArray(rawReminders) ? rawReminders : [];
    bundle.reminders = list.map((r): ExportReminderEntry => ({
      title: r.title,
      tag: r.tag || 'General',
      completed: Boolean(r.completed),
      scheduleSummary: formatScheduleText(r.schedule),
      subReminders: Array.isArray(r.subReminders)
        ? r.subReminders.map((s) => ({ title: s.title, completed: Boolean(s.completed) }))
        : []
    }));
  }

  if (scope === 'all' || scope === 'notes-all' || scope === 'note-single') {
    const rawNotes = await localStore.get<RawNote[]>(NOTES_STORAGE_KEY, []);
    const allNotes = Array.isArray(rawNotes) ? rawNotes : [];
    // Whoever asks for one note never gets all of them, also when it is not known which one.
    const targetNotes = scope === 'note-single' ? allNotes.filter((n) => n.id === singleNoteId) : allNotes;

    bundle.notes = targetNotes.map((n): ExportNoteEntry => ({
      id: n.id,
      title: (n.title || '').trim() || 'Untitled Note',
      updatedAt: n.updatedAt || Date.now(),
      lines: parseNoteHtmlToLines(n.html || '')
    }));

    if (scope === 'note-single' && bundle.notes[0]) {
      bundle.documentTitle = `${bundle.notes[0].title} | Notes`;
    }
  }

  return bundle;
}
