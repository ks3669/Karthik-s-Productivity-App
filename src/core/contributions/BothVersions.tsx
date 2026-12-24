import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Ask, More, type Question } from './parts';

interface Props {
  /** The text that is saved now, and which one it is. */
  saved: string;
  revision?: number;
  /** The draft cannot be saved like this. */
  isTooLong: boolean;
  takeSaved: () => void;
  keepDraft: () => void;
}

/** Two people changed the same words. Both texts stay until the writer has chosen one. */
export function BothVersions({ saved, revision, isTooLong, takeSaved, keepDraft }: Props) {
  const place = useRef<HTMLElement>(null);
  const [asked, ask] = useState<Question>();
  // The others can go on writing meanwhile. An answer counts only for the text it was asked about.
  useEffect(() => ask(undefined), [revision, isTooLong]);
  // After the choice this is gone and writing goes on. So does the keyboard, if it was used here.
  useLayoutEffect(() => {
    const here = place.current!;
    return () => {
      if (here.querySelector(':focus-visible')) here.parentElement?.querySelector('textarea')?.focus();
    };
  }, []);
  return (
    <section className="paper-conflict" ref={place}>
      {/* Only this is read out at once. The whole text would come again with every question. */}
      <div role="alert">
        <strong>Review both versions before saving.</strong>
        <p>Your draft is below. Copy any changes you want from the saved version.</p>
      </div>
      <More words="Saved version" open>
        <div className="cn-text">{saved || 'Empty note'}</div>
      </More>
      <div className="cn-answers">
        <button type="button" className="btn" onClick={takeSaved}>
          Use saved version
        </button>
        <button
          type="button"
          className="btn"
          disabled={isTooLong}
          aria-expanded={!!asked}
          onClick={() => ask(asked ? undefined : {
            at: 'draft',
            words: 'Replace the saved version with the draft below?',
            yes: 'Replace it',
            no: 'Not yet',
            run: keepDraft
          })}
        >
          Save my draft
        </button>
      </div>
      <Ask asked={asked} at="draft" close={() => ask(undefined)} />
    </section>
  );
}
