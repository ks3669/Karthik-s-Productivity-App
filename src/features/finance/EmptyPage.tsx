import { useEffect, useRef, useState } from 'react';
import { Notice } from '../../core/ui/Notice';
import { useSay } from '../../core/ui/useSay';
import type { FinanceData } from '../../domain/finance/types';
import { COULD_NOT_SAVE } from './change';
import { guestCopyWaits, moveGuestCopy } from './store';

interface EmptyPageProps {
  data: FinanceData;
  isBusy: boolean;
  onChoose: () => void;
  /** The statements of a guest are here now, and the button that brought them is gone. */
  onMoved: () => void;
}

/** Before the first file: what this is, the way to begin, and what happens to a statement. */
export function EmptyPage({ data, isBusy, onChoose, onMoved }: EmptyPageProps) {
  return (
    <div className="finance-empty">
      <p>See where your money goes. Download a statement from the website of your bank (CSV, QFX, OFX or PDF) and import it here.</p>
      {/* Not `disabled`: that takes the keyboard away, and after the window it would be nowhere. */}
      <button type="button" className="btn btn-lg btn-primary" aria-disabled={isBusy} onClick={isBusy ? undefined : onChoose}>
        {isBusy ? 'Reading the file…' : 'Import statement'}
      </button>
      <p className="finance-quiet">Your statements stay on this device. They are never uploaded.</p>
      <GuestOffer data={data} onMoved={onMoved} />
    </div>
  );
}

/**
 * For somebody who has signed in: what was imported in this browser without an account. It can be somebody else's, so the
 * words do not say whose it is or what is in it, and nothing moves before a press.
 */
function GuestOffer({ data, onMoved }: Pick<EmptyPageProps, 'data' | 'onMoved'>) {
  const say = useSay();
  const [waits, setWaits] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const isMoving = useRef(false);
  useEffect(() => {
    let isHere = true;
    void guestCopyWaits().then((answer) => {
      if (isHere) setWaits(answer);
    });
    return () => { isHere = false; };
  }, [data]);

  const move = async () => {
    if (isMoving.current) return;
    isMoving.current = true;
    setHasFailed(false);
    const isMoved = await moveGuestCopy();
    isMoving.current = false;
    if (!isMoved) return setHasFailed(true);
    say('Statements moved');
    onMoved();
  };

  if (!waits) return null;
  return (
    <>
      <Notice role="note" actions={<button type="button" className="btn" onClick={() => void move()}>Move them</button>}>
        Statements that were imported here without an account are still in this browser. Move them into your account? They stay on this device.
      </Notice>
      {hasFailed && <Notice error role="alert">{COULD_NOT_SAVE}</Notice>}
    </>
  );
}
