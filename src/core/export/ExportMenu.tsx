import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { runExport } from './runExport';
import type { ExportFormat, ExportScope } from './types';

interface ExportMenuProps {
  mode: 'all' | 'reminders' | 'notes';
  activeNoteId?: string;
  activeNoteTitle?: string;
  themeScope?: 'home' | 'reminder' | 'notes';
  className?: string;
}

const FORMATS: Array<{ id: ExportFormat; label: string }> = [
  { id: 'pdf', label: 'PDF (.pdf)' },
  { id: 'docx', label: 'Word (.docx)' },
  { id: 'csv', label: 'CSV (.csv)' },
  { id: 'md', label: 'Markdown (.md)' }
];

export function ExportMenu({
  mode,
  activeNoteId,
  activeNoteTitle,
  themeScope = 'home',
  className = ''
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleExport = async (scope: ExportScope, format: ExportFormat) => {
    setBusy(true);
    try {
      await runExport(scope, format, {
        singleNoteId: activeNoteId,
        singleNoteTitle: activeNoteTitle
      });
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={wrapRef} className={`export-menu-wrap ${className}`} data-export-theme={themeScope}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        title="Export options"
        className="export-trigger-btn"
      >
        <Download size={13} aria-hidden="true" />
        <span>{busy ? 'Exporting...' : 'Export'}</span>
        <ChevronDown
          size={12}
          className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="export-dropdown" role="menu" aria-label="Export format options">
          {mode === 'notes' ? (
            <>
              <div className="export-group-label">This Note</div>
              {FORMATS.map((fmt) => (
                <button
                  key={`single_${fmt.id}`}
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => void handleExport('note-single', fmt.id)}
                  className="export-option-btn"
                >
                  {fmt.id === 'csv' ? (
                    <FileSpreadsheet size={13} aria-hidden="true" />
                  ) : (
                    <FileText size={13} aria-hidden="true" />
                  )}
                  <span>{fmt.label}</span>
                </button>
              ))}

              <div className="export-divider" />
              <div className="export-group-label">All Notes</div>
              {FORMATS.map((fmt) => (
                <button
                  key={`all_notes_${fmt.id}`}
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => void handleExport('notes-all', fmt.id)}
                  className="export-option-btn"
                >
                  {fmt.id === 'csv' ? (
                    <FileSpreadsheet size={13} aria-hidden="true" />
                  ) : (
                    <FileText size={13} aria-hidden="true" />
                  )}
                  <span>{fmt.label}</span>
                </button>
              ))}
            </>
          ) : (
            <>
              <div className="export-group-label">
                {mode === 'all' ? 'All Reminders & Notes' : 'All Reminders'}
              </div>
              {FORMATS.map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => void handleExport(mode === 'all' ? 'all' : 'reminders', fmt.id)}
                  className="export-option-btn"
                >
                  {fmt.id === 'csv' ? (
                    <FileSpreadsheet size={13} aria-hidden="true" />
                  ) : (
                    <FileText size={13} aria-hidden="true" />
                  )}
                  <span>{fmt.label}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
