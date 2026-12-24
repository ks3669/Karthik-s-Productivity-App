import { useEffect, useRef, useState } from 'react';
import { formatShortDate } from '../../domain/reminders/schedule';
import { explain, rpc } from './api';
import { Ask, More, Trouble, type Question } from './parts';

interface Copy {
  id: string;
  changed: string;
  names: string[];
}

function EarlierCopy({ uid, share, copy, owner, removed }: {
  uid: string; share: string; copy: Copy; owner: boolean; removed: () => void;
}) {
  const [lines, setLines] = useState<string[]>();
  const [error, fail] = useState('');
  const [asked, ask] = useState<Question>();
  const run = (work: Promise<void>) => void work.then(() => fail(''), (e) => fail(explain(e)));
  const load = () => run(rpc<string[]>(uid, 'previous', { id: share, copy: copy.id }).then(setLines));
  const words = copy.names.length ? 'Shared with ' + copy.names.map((name) => '@' + name).join(', ') : 'Earlier copy';
  return (
    <More
      words={`${words} · ${formatShortDate(new Date(copy.changed), new Date().getFullYear())}`}
      onToggle={(isOpen) => isOpen && !lines && load()}
    >
      {error ? <Trouble retry={load}>{error}</Trouble>
        : lines ? <div className="cn-text">{lines.join('\n') || 'Empty note'}</div> : <p>Opening…</p>}
      {owner && (
        <>
          <button
            type="button"
            className="btn btn-ghost"
            aria-expanded={!!asked}
            onClick={() => ask(asked ? undefined : {
              at: copy.id,
              words: 'Permanently delete this earlier copy? This cannot be undone.',
              yes: 'Delete for good',
              no: 'Keep it',
              danger: true,
              run: () => run(rpc(uid, 'delete_previous', { id: share, copy: copy.id }).then(removed))
            })}
          >
            Delete earlier copy
          </button>
          <Ask asked={asked} at={copy.id} close={() => ask(undefined)} />
        </>
      )}
    </More>
  );
}

/** Read-only texts kept from before separate copies of this note were combined. */
export function EarlierCopies({ uid, share, count, owner }: {
  uid: string; share: string; count: number; owner: boolean;
}) {
  const [copies, setCopies] = useState<Copy[]>();
  const [error, fail] = useState('');
  const [open, setOpen] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    rpc<Copy[]>(uid, 'previous', { id: share }).then(
      (result) => { if (active) { setCopies(result); fail(''); } },
      (e) => { if (active) fail(explain(e)); });
    return () => { active = false; };
  }, [uid, share, count, open]);
  return (
    <div className="paper-earlier" ref={place}>
      <More words={<>Earlier copies <span className="count">{count}</span></>} onToggle={setOpen}>
        <p>Kept from before the copies were combined. They can be read and copied, not changed.</p>
        {error && <Trouble>{error}</Trouble>}
        {copies?.map((copy) => (
          <EarlierCopy key={copy.id} uid={uid} share={share} copy={copy} owner={owner}
            removed={() => {
              setCopies((now) => now?.filter(({ id }) => id !== copy.id));
              // The keyboard was on the copy that is gone.
              place.current?.querySelector('summary')?.focus({ preventScroll: true });
            }} />
        ))}
      </More>
    </div>
  );
}
