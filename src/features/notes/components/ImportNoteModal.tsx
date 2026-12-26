import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { Dialog } from '../../../core/ui/Dialog';
import { extractTextFromImportedFile, inferTitleFromContent, markdownToTipTapHtml } from '../utils/noteImporter';

interface ImportNoteModalProps {
  onClose: () => void;
  onImported: (note: { title: string; html: string }) => void;
}

export function ImportNoteModal({ onClose, onImported }: ImportNoteModalProps) {
  const reading = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [fileLabel, setFileLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => reading.current?.abort(), []);

  // Someone else signed in: this text must not end up in their notes. The same event also says that
  // another device saved something, and then the text stays.
  const [owner] = useState(getActiveUserScopeId);
  useEffect(() => {
    const onChanged = () => {
      if (getActiveUserScopeId() !== owner) onClose();
    };
    window.addEventListener('playground:storage-scope-changed', onChanged);
    return () => window.removeEventListener('playground:storage-scope-changed', onChanged);
  }, [onClose, owner]);

  const read = async (file: File | undefined) => {
    if (!file || busy) return;
    setError('');
    setBusy(true);
    const controller = new AbortController();
    reading.current = controller;
    try {
      const parsed = await extractTextFromImportedFile(file, controller.signal);
      if (controller.signal.aborted) return;
      setTitle((typed) => typed.trim() || parsed.title);
      setText(parsed.text);
      setFileLabel(file.name);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Unable to read that file.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Import a note" onClose={onClose} closeLabel="Close import dialog" className="note-import-dialog">
      <p className="dialog-text">Choose a document or paste text. You can change it before it is saved.</p>
      <form
        className="note-import"
        onSubmit={(event) => {
          event.preventDefault();
          const clean = text.trim();
          if (!clean || busy) return;
          onImported({ title: title.trim() || inferTitleFromContent(clean), html: markdownToTipTapHtml(clean) });
          onClose();
        }}
      >
        <input
          ref={fileInput}
          type="file"
          accept=".pdf,.docx,.md,.markdown,.txt,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="hidden"
          onChange={(event) => {
            void read(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          className="note-import-drop"
          onClick={() => fileInput.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void read(event.dataTransfer.files?.[0]);
          }}
        >
          <Upload size={18} aria-hidden="true" />
          <span>{busy ? 'Reading the document…' : fileLabel || 'Choose a PDF, Word, Markdown or text file'}</span>
          <span className="hint">It is read on this device.</span>
        </button>
        <input
          type="text"
          className="field"
          disabled={busy}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Title (optional)"
          aria-label="Note title"
        />
        <textarea
          className="field"
          disabled={busy}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Or paste text here"
          rows={6}
          aria-label="Raw note text"
        />
        {error && (
          <p className="notice is-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="submit" className="btn btn-lg btn-primary" disabled={busy || !text.trim()}>
            Import note
          </button>
        </div>
      </form>
    </Dialog>
  );
}
