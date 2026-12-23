import { useState } from 'react';
import { runExport } from './runExport';
import type { ExportFormat, ExportScope } from './types';

export const EXPORT_FORMATS: Array<{ id: ExportFormat; label: string }> = [
  { id: 'pdf', label: 'PDF' },
  { id: 'docx', label: 'Word' },
  { id: 'csv', label: 'CSV' },
  { id: 'md', label: 'Markdown' }
];

interface ExportChoicesProps {
  /** What is downloaded, for example "Download all reminders". */
  label: string;
  scope: ExportScope;
  note?: { id: string; title: string };
  onDone?: () => void;
}

/** One line of file types. A press downloads the file at once. */
export function ExportChoices({ label, scope, note, onDone }: ExportChoicesProps) {
  const [busy, setBusy] = useState(false);

  const save = async (format: ExportFormat) => {
    setBusy(true);
    try {
      await runExport(scope, format, { singleNoteId: note?.id, singleNoteTitle: note?.title });
      onDone?.();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="group" aria-label={label}>
      <div className="menu-label">{label}</div>
      <div className="flex flex-wrap gap-1 px-1.5 pb-1.5">
        {EXPORT_FORMATS.map(({ id, label: name }) => (
          <button key={id} type="button" className="chip chip-fill" disabled={busy} onClick={() => void save(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
