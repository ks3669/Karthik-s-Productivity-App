import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Sparkles, X } from 'lucide-react';
import { useOptionalAuth } from '../../../core/auth/AuthContext';
import { getValidSupabaseAccessToken } from '../../../core/auth/supabaseAuthAdapter';
import {
  buildDrawIoMermaidUrl,
  buildLocalMermaidFromNote,
  buildMermaidLiveUrl,
  extractNotePlainText,
  isDiagramUrlSafeLength,
  sanitizeMermaidCode
} from '../utils/noteDiagram';
import './diagramDialog.css';

interface DiagramDialogProps {
  title: string;
  html: string;
  onClose: () => void;
}

interface AiDiagramState {
  mermaid: string;
  kind: string;
  summary?: string;
  cached: boolean;
}

export function DiagramDialog({ title, html, onClose }: DiagramDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const auth = useOptionalAuth();
  const isAuthenticated = auth?.status === 'authenticated';

  const localDiagram = useMemo(
    () => buildLocalMermaidFromNote(title, html),
    [title, html]
  );

  const [aiDiagram, setAiDiagram] = useState<AiDiagramState | null>(null);
  const [viewMode, setViewMode] = useState<'local' | 'ai'>('local');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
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

  const activeMermaid =
    viewMode === 'ai' && aiDiagram ? aiDiagram.mermaid : localDiagram?.mermaid ?? '';

  const drawIoUrl = useMemo(
    () => (activeMermaid ? buildDrawIoMermaidUrl(activeMermaid) : ''),
    [activeMermaid]
  );
  const mermaidLiveUrl = useMemo(
    () => (activeMermaid ? buildMermaidLiveUrl(activeMermaid) : ''),
    [activeMermaid]
  );
  const urlIsLong = Boolean(drawIoUrl && !isDiagramUrlSafeLength(drawIoUrl));

  const handleCopy = async () => {
    if (!activeMermaid) return;
    try {
      await navigator.clipboard.writeText(activeMermaid);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setAiError('Could not copy automatically — select the text above to copy.');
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

  const handleGenerateAi = async () => {
    if (!isAuthenticated || aiLoading) return;
    const plain = extractNotePlainText(html);
    if (!plain && !title.trim()) {
      setAiError('Add some note text before generating an AI diagram.');
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const token = await getValidSupabaseAccessToken();
      if (!token) {
        setAiError('Please sign in again to use Smart Diagram (AI).');
        return;
      }
      const res = await fetch('/api/diagram', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          title: title.trim().slice(0, 200),
          text: plain || title.trim()
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        available?: boolean;
        cached?: boolean;
        error?: string;
        result?: { mermaid?: string; kind?: string; summary?: string };
      };
      if (!res.ok) {
        setAiError(data.error || 'Could not generate AI diagram right now.');
        return;
      }
      const safe = data.available && data.result?.mermaid
        ? sanitizeMermaidCode(data.result.mermaid)
        : null;
      if (!safe) {
        setAiError('AI diagram is unavailable right now. You can still open the local diagram above.');
        return;
      }
      setAiDiagram({
        mermaid: safe,
        kind: data.result?.kind || 'flowchart',
        summary: data.result?.summary,
        cached: Boolean(data.cached)
      });
      setViewMode('ai');
    } catch {
      setAiError('Network error while generating AI diagram. Please try again.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleOpenSignUp = () => {
    onClose();
    auth?.openAuthModal('signup');
  };

  const sourceLabel =
    viewMode === 'ai' && aiDiagram
      ? aiDiagram.cached
        ? 'Cached AI'
        : `AI · ${aiDiagram.kind}`
      : 'Local · $0';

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
            {activeMermaid && <span className="diagram-source-badge">{sourceLabel}</span>}
          </h2>
          <p className="diagram-dialog-sub">
            {viewMode === 'ai' && aiDiagram?.summary
              ? aiDiagram.summary
              : 'Built instantly from your note outline. Open it in draw.io or Mermaid Live to drag, restyle, and export.'}
          </p>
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
          <pre className="diagram-code-box" aria-label="Generated Mermaid diagram code">
            <code>{activeMermaid}</code>
          </pre>

          <div className="diagram-actions">
            <a
              href={drawIoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="diagram-action-link is-primary"
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Open in draw.io</span>
            </a>
            <a
              href={mermaidLiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="diagram-action-link"
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Open in Mermaid Live</span>
            </a>
            <button type="button" className="diagram-action-link" onClick={() => void handleCopy()}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy Mermaid'}</span>
            </button>
            <button type="button" className="diagram-action-link" onClick={handleDownload}>
              <Download size={14} aria-hidden="true" />
              <span>.mmd</span>
            </button>
          </div>

          {(localDiagram?.truncated || urlIsLong) && (
            <p className="diagram-dialog-sub">
              {localDiagram?.truncated
                ? 'Showing the first 30 outline items so the diagram stays readable.'
                : 'This diagram link is long — if your browser trims it, use Download .mmd and import it in draw.io.'}
            </p>
          )}
        </>
      ) : (
        <p className="diagram-dialog-sub">
          Add headings, bullets, checklists, or numbered steps to generate a free local diagram.
        </p>
      )}

      {aiError && (
        <div className="diagram-error" role="alert">
          {aiError}
        </div>
      )}

      <div className="diagram-ai-row">
        {isAuthenticated ? (
          <>
            <span>
              {aiDiagram
                ? viewMode === 'ai'
                  ? 'Showing AI-generated diagram.'
                  : 'Compare with your AI-generated diagram.'
                : 'Need a smarter mindmap or flowchart from free-form text?'}
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {aiDiagram && localDiagram && (
                <button
                  type="button"
                  className="diagram-inline-link"
                  onClick={() => setViewMode((m) => (m === 'ai' ? 'local' : 'ai'))}
                >
                  {viewMode === 'ai' ? 'Use Local' : 'Show AI'}
                </button>
              )}
              <button
                type="button"
                disabled={aiLoading}
                className="diagram-action-link"
                onClick={() => void handleGenerateAi()}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>{aiLoading ? 'Generating...' : aiDiagram ? 'Regenerate (AI)' : 'Smart Diagram (AI)'}</span>
              </button>
            </div>
          </>
        ) : (
          <span>
            Want smarter AI diagrams from messy, unstructured notes?{' '}
            <button type="button" className="diagram-inline-link" onClick={handleOpenSignUp}>
              Sign up free
            </button>
          </span>
        )}
      </div>

      <div className="diagram-privacy-foot">
        <span>
          Local mode stays on your device. Smart Diagram sends this note to AI only when clicked.
        </span>
        <a href="/privacy" target="_blank" rel="noopener noreferrer">
          Privacy Policy
        </a>
      </div>
    </dialog>
  );
}
