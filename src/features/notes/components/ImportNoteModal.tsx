import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileUp, Upload, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useFocusTrap } from '../../../core/ui/useFocusTrap';
import {
  extractTextFromImportedFile,
  inferTitleFromContent,
  markdownToTipTapHtml,
} from '../utils/noteImporter';

interface ImportNoteModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (result: { noteTitle: string; noteHtml: string; remindersAdded: number }) => void;
}

export function ImportNoteModal({ open, onClose, onImported }: ImportNoteModalProps) {
  const reading = useRef<AbortController | null>(null);
  useEffect(() => () => reading.current?.abort(), []);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backdropPressedRef = useRef(false);
  useFocusTrap(cardRef, open);

  const [titleInput, setTitleInput] = useState('');
  const [rawText, setRawText] = useState('');
  const [fileLabel, setFileLabel] = useState<string | null>(null);
  const [busyMode, setBusyMode] = useState<'file' | 'saving' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('playground:storage-scope-changed', onClose);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('playground:storage-scope-changed', onClose);
    };
  }, [open, onClose]);

  const resetAll = () => {
    setTitleInput('');
    setRawText('');
    setFileLabel(null);
    setBusyMode(null);
    setErrorMsg(null);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file || busyMode) return;
    setErrorMsg(null);
    setBusyMode('file');
    try {
      const controller = new AbortController();
      reading.current = controller;
      const parsed = await extractTextFromImportedFile(file, controller.signal);
      if (controller.signal.aborted) return;
      setTitleInput((prev) => prev.trim() || parsed.title);
      setRawText(parsed.text);
      setFileLabel(`${file.name} (${parsed.format.toUpperCase()})`);
    } catch (err) {
      if (!reading.current?.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to read that file.');
      }
    } finally {
      setBusyMode(null);
    }
  };

  const handleNormalImport = async () => {
    const clean = rawText.trim();
    if (!clean) {
      setErrorMsg('Drop a file or paste some text first.');
      return;
    }
    setBusyMode('saving');
    try {
      const finalTitle = titleInput.trim() || inferTitleFromContent(clean);
      const finalHtml = markdownToTipTapHtml(clean);
      onImported({ noteTitle: finalTitle, noteHtml: finalHtml, remindersAdded: 0 });
      handleClose();
    } finally {
      setBusyMode(null);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="rem-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="importNoteHeading"
          onPointerDown={(e) => {
            backdropPressedRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            const started = backdropPressedRef.current;
            backdropPressedRef.current = false;
            if (started && e.target === e.currentTarget) handleClose();
          }}
        >
          <m.div
            ref={cardRef}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="rem-modal-card auth-modal-card max-w-[580px]"
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h2 id="importNoteHeading" className="rem-modal-title inline-flex items-center gap-2">
                  <FileUp size={18} className="text-[#0b5270]" aria-hidden="true" />
                  <span>Import note</span>
                </h2>
                <p className="text-[0.8rem] opacity-75 m-0">
                  Choose a document or paste text. Review the content before saving.
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close import dialog"
                className="sched-close-btn"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.md,.markdown,.txt,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="hidden"
                onChange={(e) => {
                  void handleFilePicked(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFilePicked(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="import-dropzone"
              >
                <Upload size={20} className="mx-auto mb-1.5 opacity-80" aria-hidden="true" />
                <p className="text-[0.86rem] font-semibold m-0">
                  {busyMode === 'file'
                    ? 'Reading document in browser...'
                    : fileLabel
                      ? `Loaded: ${fileLabel}`
                      : 'Click or drop .pdf, .docx, .md, or .txt'}
                </p>
                <p className="text-[0.74rem] opacity-70 mt-1 mb-0">
                  Files are read on this device. Saved notes sync when signed in.
                </p>
              </div>

              <input
                type="text"
                disabled={busyMode !== null}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Optional Note Title"
                aria-label="Note title"
                className="auth-input"
              />

              <textarea
                disabled={busyMode !== null}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="...or paste raw lecture notes, syllabus deadlines, or meeting bullets here"
                rows={6}
                aria-label="Raw note text"
                className="auth-input min-h-[130px] resize-y"
              />

              {errorMsg && (
                <p className="m-0 text-[0.8rem] font-semibold text-red-600">{errorMsg}</p>
              )}

              <div className="flex items-center justify-end gap-2.5 flex-wrap pt-1">
                <button
                  type="button"
                  disabled={busyMode !== null || !rawText.trim()}
                  onClick={() => void handleNormalImport()}
                  className="auth-submit-btn m-0 disabled:opacity-50"
                >
                  {busyMode === 'saving' ? 'Importing...' : 'Import note'}
                </button>
              </div>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
