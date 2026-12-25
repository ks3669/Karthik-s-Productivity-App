import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import { recordExport } from '../../../core/diary/presses';
import { buildLocalMermaidFromNote, type DiagramNode } from '../utils/noteDiagram';

interface DiagramDialogProps {
  title: string;
  html: string;
  onClose: () => void;
}

function Branch({ node }: { node: DiagramNode }) {
  return (
    <li>
      <span>{node.label}</span>
      {node.children.length > 0 && (
        <ul>
          {node.children.map((child) => (
            <Branch key={child.id} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function DiagramDialog({ title, html, onClose }: DiagramDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const diagram = useMemo(() => buildLocalMermaidFromNote(title, html), [title, html]);
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    if (copied !== 'yes') return;
    const timer = window.setTimeout(() => setCopied(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const download = (code: string) => {
    recordExport('note-single', 'mmd');
    const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'note-diagram';
    const url = URL.createObjectURL(new Blob([`${code}\n`], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}.mmd`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <dialog
      ref={dialogRef}
      className="dialog diagram-dialog"
      aria-labelledby="diagramDialogTitle"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="diagramDialogTitle" className="dialog-title">
        Diagram
      </h2>
      {diagram ? (
        <>
          <p className="dialog-text">
            Drawn on this device from the outline of this note.
            {diagram.truncated && ' It shows the first 30 parts.'}
          </p>
          <ul className="diagram-tree" aria-label="Note outline">
            <Branch node={diagram.root} />
          </ul>
          <details>
            <summary className="hint">Mermaid code, for other diagram apps</summary>
            <pre className="diagram-code">
              <code>{diagram.mermaid}</code>
            </pre>
          </details>
          {copied === 'failed' && (
            <p className="notice is-error" role="alert">
              Could not copy. Open the Mermaid code, then select and copy it.
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                recordExport('note-single', 'mmd');
                void navigator.clipboard.writeText(diagram.mermaid).then(
                  () => setCopied('yes'),
                  () => setCopied('failed')
                );
              }}
            >
              {copied === 'yes' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copied === 'yes' ? 'Copied' : 'Copy Mermaid'}
            </button>
            <button type="button" className="btn" onClick={() => download(diagram.mermaid)}>
              <Download size={15} aria-hidden="true" />
              Download .mmd
            </button>
          </div>
        </>
      ) : (
        <p className="dialog-text">Add headings, lists or numbered steps to the note first. They become the diagram.</p>
      )}
      <button
        type="button"
        className="icon-btn dialog-close"
        aria-label="Close diagram dialog"
        title="Close"
        onClick={onClose}
      >
        <X size={17} aria-hidden="true" />
      </button>
    </dialog>
  );
}
