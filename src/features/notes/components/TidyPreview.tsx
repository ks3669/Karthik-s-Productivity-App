import { useEffect, useRef } from 'react';
import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';
import type { TidyDraft } from '../utils/tidyDraft';
import './tidyPreview.css';

export function TidyPreview({ draft, apply, discard }: {
  draft: TidyDraft;
  apply: () => void;
  discard: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const { original, selected, result } = draft;
  const source = result.source === 'local' ? 'Local' : result.cached ? 'Cached AI' : 'AI';
  return (
    <dialog ref={dialog} className="tidy-review" aria-labelledby="tidy-heading" onCancel={discard}>
      <header>
        <h2 id="tidy-heading">Review {selected ? 'selected text' : 'note formatting'}</h2>
        <p>Check for missing details before applying. Your note is unchanged.</p>
      </header>
      <div className="tidy-compare">
        <section>
          <h3>Original text</h3>
          <div className="whitespace-pre-wrap">{original}</div>
        </section>
        <section>
          <h3>{source} suggestion</h3>
          <div className="note-reader-content"
            dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(result.html) }} />
        </section>
      </div>
      <footer>
        <button type="button" className="note-focus-back-btn" onClick={discard}>Discard</button>
        <button type="button" className="note-focus-primary-btn" onClick={apply}>
          {selected ? 'Apply to selection' : 'Apply formatting'}
        </button>
      </footer>
    </dialog>
  );
}
