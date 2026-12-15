export type ExportFormat = 'pdf' | 'docx' | 'csv' | 'md' | 'json';
export type ExportScope = 'all' | 'reminders' | 'notes-all' | 'note-single';

export interface ExportSubReminder {
  title: string;
  completed: boolean;
}

export interface ExportReminderEntry {
  title: string;
  tag: string;
  completed: boolean;
  scheduleSummary: string;
  subReminders: ExportSubReminder[];
}

export type NoteLineKind = 'h1' | 'h2' | 'ol' | 'ul' | 'check' | 'p';

export interface ExportNoteLine {
  kind: NoteLineKind;
  indent: number;
  prefix: string;
  text: string;
  checked?: boolean;
}

export interface ExportNoteEntry {
  id: string;
  title: string;
  updatedAt: number;
  lines: ExportNoteLine[];
}

export interface ExportBundle {
  documentTitle: string;
  exportedAtIso: string;
  exportedAtLabel: string;
  scope: ExportScope;
  reminders?: ExportReminderEntry[];
  notes?: ExportNoteEntry[];
}
