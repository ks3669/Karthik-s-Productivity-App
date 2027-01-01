import { useEffect, useId, useRef, useState } from 'react';
import { Notice } from '../../core/ui/Notice';
import { span } from '../../domain/finance/read';
import type { FinanceData } from '../../domain/finance/types';
import { COULD_NOT_SAVE, type Save } from './change';
import { count, spanWords } from './words';

interface RestoreQuestionProps {
  backup: FinanceData;
  data: FinanceData;
  save: Save;
  onClose: () => void;
}

/** A backup takes the place of everything in Finance, so it is asked first, with both numbers. */
export function RestoreQuestion({ backup, data, save, onClose }: RestoreQuestionProps) {
  const { from, to } = span(backup.rows);
  const has = `This backup has ${count(backup.rows.length, 'line')}${from && ` ${spanWords(from, to)}`}.`;
  const id = useId();
  const [hasFailed, setHasFailed] = useState(false);
  const restore = async () => {
    setHasFailed(false);
    if (await save(() => backup, 'Backup restored', true)) onClose();
    else setHasFailed(true);
  };
  // It comes up at the top while the keyboard is somewhere else, so the keyboard goes there and it is read out.
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => place.current?.focus(), []);
  return (
    <div ref={place} role="group" aria-label="Restore a backup" aria-describedby={id} tabIndex={-1} className="finance-restore">
      <Notice
        role="note"
        className="finance-problem"
        actions={
          <>
            <button type="button" className={`btn ${data.rows.length ? 'btn-danger' : 'btn-primary'}`} onClick={() => void restore()}>
              {data.rows.length ? 'Replace' : 'Restore'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          </>
        }
      >
        <span id={id}>
          {has} {data.rows.length > 0 && `It replaces the ${count(data.rows.length, 'line')} that are here now, and what you wrote about them.`}
        </span>
      </Notice>
      {hasFailed && <Notice error role="alert" className="finance-problem">{COULD_NOT_SAVE}</Notice>}
    </div>
  );
}
