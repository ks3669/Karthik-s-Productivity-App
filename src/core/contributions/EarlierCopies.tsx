import { useEffect, useState } from 'react';
import { explain, rpc } from './api';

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
  const run = (work: Promise<void>) => void work.then(() => fail(''), (e) => fail(explain(e)));
  const load = () => run(rpc<string[]>(uid, 'previous', { id: share, copy: copy.id }).then(setLines));
  return (
    <details onToggle={(event) => { if (event.currentTarget.open && !lines) load(); }}>
      <summary>
        {copy.names.length ? 'Shared with ' + copy.names.map((name) => '@' + name).join(', ') : 'Earlier copy'}
        {' · '}{new Date(copy.changed).toLocaleDateString()}
      </summary>
      {error ? (
        <div className="notice is-error" role="alert">
          <span className="notice-text">{error}</span>
          <div className="notice-actions">
            <button className="btn" onClick={load}>Retry</button>
          </div>
        </div>
      )
        : lines ? <div className="paper-line">{lines.join('\n') || 'Empty note'}</div> : <p>Opening…</p>}
      {owner && (
        <button className="btn btn-ghost" onClick={() => {
          if (confirm('Permanently delete this earlier copy? This cannot be undone.'))
            run(rpc(uid, 'delete_previous', { id: share, copy: copy.id }).then(removed));
        }}>Delete earlier copy</button>
      )}
    </details>
  );
}

/** Read-only texts kept from before separate copies of this note were combined. */
export function EarlierCopies({ uid, share, count, owner }: {
  uid: string; share: string; count: number; owner: boolean;
}) {
  const [copies, setCopies] = useState<Copy[]>();
  const [error, fail] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    rpc<Copy[]>(uid, 'previous', { id: share }).then(
      (result) => { if (active) { setCopies(result); fail(''); } },
      (e) => { if (active) fail(explain(e)); });
    return () => { active = false; };
  }, [uid, share, count, open]);
  return (
    <details className="paper-earlier" onToggle={(event) => {
      if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
    }}>
      <summary>Earlier copies ({count})</summary>
      <p>Kept from before the copies were combined. They can be read and copied, not changed.</p>
      {error && <p className="notice is-error" role="alert">{error}</p>}
      {copies?.map((copy) => (
        <EarlierCopy key={copy.id} uid={uid} share={share} copy={copy} owner={owner}
          removed={() => setCopies((now) => now?.filter(({ id }) => id !== copy.id))} />
      ))}
    </details>
  );
}
