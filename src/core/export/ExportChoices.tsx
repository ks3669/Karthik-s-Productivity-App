import { useState } from 'react';
import { notInPdf } from './pdfLetters';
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
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const [missing, setMissing] = useState<string[]>([]);

  const save = async (format: ExportFormat) => {
    setState('busy');
    setMissing([]);
    try {
      const file = await runExport(scope, format, { singleNoteId: note?.id, singleNoteTitle: note?.title });
      setState('ready');
      setMissing(file.missing);
      // With something missing the menu stays: it says so, and the other kinds are right there.
      if (!file.missing.length) onDone?.();
    } catch {
      setState('failed');
    }
  };

  return (
    <div role="group" aria-label={label}>
      {/* Says how it goes in the place of the name, so nothing in the menu moves. */}
      <div role="status" className={`menu-label${state === 'failed' ? ' text-danger' : ''}`}>
        {state === 'busy'
          ? 'Making the file…'
          : state === 'failed'
            ? 'That did not work. Try again.'
            : missing.length
              ? notInPdf(missing)
              : label}
      </div>
      <div className="flex flex-wrap gap-1 px-1.5 pb-1.5">
        {EXPORT_FORMATS.map(({ id, label: name }) => (
          <button key={id} type="button" className="chip chip-fill" disabled={state === 'busy'} onClick={() => void save(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
