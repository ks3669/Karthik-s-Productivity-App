import { useRef, useState } from 'react';
import { Notice } from '../../core/ui/Notice';
import { ignoreSecond } from '../../core/ui/pressed';
import { useSay } from '../../core/ui/useSay';
import { deleteFinance } from './store';
import { useGoesOn } from './useGoesOn';

/**
 * Something is saved here, but it cannot be read: a newer version of the app saved it, or it is damaged. Nothing is saved
 * over it, so the page offers no import. Without a way to delete it, Finance could never be used on this device again.
 */
export function Unreadable({ onDeleted }: { onDeleted: () => void }) {
  const say = useSay();
  const [isAsking, setIsAsking] = useState(false);
  const isDeleting = useRef(false);
  const place = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();
  const ask = (isOpen: boolean) => {
    ignoreSecond();
    setIsAsking(isOpen);
    goesOn(() => place.current?.querySelector<HTMLElement>('[data-first]'));
  };
  const remove = async () => {
    if (isDeleting.current) return;
    isDeleting.current = true;
    const isGone = await deleteFinance();
    isDeleting.current = false;
    say(isGone ? 'All finance data is deleted' : 'That did not work. Nothing was deleted');
    if (isGone) onDeleted();
  };

  return (
    <div ref={place}>
      <Notice
        error
        role="alert"
        actions={isAsking ? (
          <>
            <button type="button" className="btn btn-danger" onClick={() => void remove()}>Delete everything</button>
            <button type="button" className="btn btn-ghost" data-first onClick={() => ask(false)}>Keep it</button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost" data-first onClick={() => ask(true)}>Delete them</button>
        )}
      >
        {isAsking
          ? 'Every statement, category and account in Finance is deleted from this device. This cannot be undone.'
          : 'Your saved statements cannot be read right now. Nothing was deleted. Load this page again. If that does not help, delete them and import your files again.'}
      </Notice>
    </div>
  );
}
