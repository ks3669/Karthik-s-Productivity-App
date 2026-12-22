import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import { buildLocalMermaidFromNote, type DiagramNode } from '../utils/noteDiagram';
import './diagramDialog.css';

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
        <ul>{node.children.map(child => <Branch key={child.id} node={child} />)}</ul>
      )}
    </li>
  );
}

export function DiagramDialog({ title, html, onClose }: DiagramDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const localDiagram = useMemo(
    () => buildLocalMermaidFromNote(title, html),
    [title, html]
  );

  const [copyError, setCopyError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return;
    if (typeof node.showModal === 'function') {
      node.showModal();
    }
    return () => {
      if (typeof node.close === 'function' && node.open) {
        node.close();
      }
    };
  }, []);

  const activeMermaid = localDiagram?.mermaid;
  const handleCopy = async () => {
    if (!activeMermaid) return;
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(activeMermaid);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyError('Could not copy automatically — select the text above to copy.');
    }
  };

  const handleDownload = () => {
    if (!activeMermaid) return;
    const slug = (title || 'note-diagram')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'note-diagram';
    const blob = new Blob([`${activeMermaid}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.mmd`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <dialog
      ref={dialogRef}
      className="diagram-dialog"
      aria-labelledby="diagramDialogTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="diagram-dialog-head">
        <div>
          <h2 id="diagramDialogTitle">
            <span>Note Diagram</span>
            {activeMermaid && <span className="diagram-source-badge">On device</span>}
          </h2>
          <p className="diagram-dialog-sub">Built from the outline of this note.</p>
        </div>
        <button
          type="button"
          className="auth-close-btn"
          aria-label="Close diagram dialog"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {activeMermaid ? (
        <>
          <div className="diagram-preview">
            <ul className="diagram-tree" aria-label="Note outline">
              <Branch node={localDiagram.root} />
            </ul>
            <details>
              <summary>Mermaid code</summary>
              <pre className="diagram-code-box"><code>{activeMermaid}</code></pre>
            </details>
          </div>

          <div className="diagram-actions">
            <button type="button" className="diagram-action-link" onClick={() => void handleCopy()}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy Mermaid'}</span>
            </button>
            <button type="button" className="diagram-action-link" onClick={handleDownload}>
              <Download size={14} aria-hidden="true" />
              <span>Download .mmd</span>
            </button>
          </div>
          {localDiagram.truncated && <p className="diagram-dialog-sub">Showing the first 30 nodes.</p>}
        </>
      ) : (
        <p className="diagram-dialog-sub">
          Add headings, bullets, checklists, or numbered steps to generate a local diagram.
        </p>
      )}

      {copyError && (
        <div className="diagram-error" role="alert">
          {copyError}
        </div>
      )}

      <div className="diagram-privacy-foot">
        <span>
          Generated here. Only share exported files with people you trust.
        </span>
        <a href="/privacy" target="_blank" rel="noopener noreferrer">
          Privacy Policy
        </a>
      </div>
    </dialog>
  );
}
