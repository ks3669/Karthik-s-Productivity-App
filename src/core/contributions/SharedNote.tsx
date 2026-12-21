import { useMemo, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { AccountAvatar, Avatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { explain, mergeSnapshot, rpc, type Line, type Share, type Snapshot } from './api';

interface Props {
  uid: string;
  share: Share;
  setDirty(value: boolean): void;
}
type Draft = { original?: Line; body: string };

export function SharedNote({ uid, share, setDirty }: Props) {
  const { user } = useAuth();
  const [doc, setDoc] = useState<Snapshot>();
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [connection, warn] = useState('');
  const revision = useRef<number | undefined>(undefined);
  const sequence = useRef(0);
  const reading = useRef(false);

  async function read(force = false) {
    if (!force && (document.hidden || reading.current)) return;
    const ticket = ++sequence.current;
    reading.current = true;
    try {
      const data = await rpc<Snapshot | { unchanged: true }>(uid, 'open', {
        id: share.id,
        revision: revision.current,
      });
      if (ticket !== sequence.current) return;
      warn('');
      if ('unchanged' in data) return;
      revision.current = data.revision;
      setDoc((old) => mergeSnapshot(old, data));
    } catch (e) {
      if (ticket !== sequence.current) return;
      warn(explain(e));
      revision.current = undefined;
      setDoc(undefined);
    } finally {
      if (ticket === sequence.current) reading.current = false;
    }
  }
  useEffect(() => {
    void read();
    const timer = setInterval(() => void read(), 6000);
    const resume = () => void read();
    document.addEventListener('visibilitychange', resume);
    return () => {
      sequence.current++;
      reading.current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [uid, share.id]);

  useEffect(() => {
    if (!draft) return;
    function preventLoss(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', preventLoss);
    return () => window.removeEventListener('beforeunload', preventLoss);
  }, [!!draft]);

  function change(next?: Draft) {
    setDraft(next);
    setDirty(!!next && next.body !== (next.original?.body ?? ''));
    fail('');
  }
  async function write(action: 'edit' | 'append' | 'remove', line?: Line) {
    if (busy) return;
    setBusy(true);
    fail('');
    try {
      await rpc(uid, action, {
        id: share.id,
        line: line?.id,
        version: line?.version,
        body: draft?.body,
      });
      change();
    } catch (e) {
      fail(explain(e));
    } finally {
      await read(true);
      setBusy(false);
    }
  }

  const canEdit = !!doc && (share.owner || doc.access === 'write');
  const latest = draft?.original && doc?.lines.find((line) => line.id === draft.original?.id);
  const conflict = !!doc && !!draft?.original && draft.original.version !== latest?.version;
  const peer = <bdi>@{share.name}</bdi>;
  // A keystroke in the draft must not reconstruct hundreds of saved rows.
  const rows = useMemo(
    () =>
      doc?.lines.map((line, index) => (
        <div key={line.id} className={line.mine ? 'cn-own' : 'cn-peer'}>
          <div>
            <small>{line.mine ? 'You' : peer}</small>
            <div>{line.body || ' '}</div>
          </div>
          {canEdit && !draft && (
            <>
              <button
                aria-label={'Edit line ' + (index + 1)}
                disabled={busy}
                onClick={() => change({ original: line, body: line.body })}
              >
                <Pencil size={14} />
              </button>
              <button
                aria-label={'Delete line ' + (index + 1)}
                disabled={busy}
                onClick={() => confirm('Delete this shared line?') && void write('remove', line)}
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
      )),
    [doc, busy, canEdit, !!draft, share.name],
  );
  return (
    <section>
      <h3>{share.title}</h3>
      {connection && (
        <p role="alert">
          {connection} <button onClick={() => void read(true)}>Retry</button>
        </p>
      )}
      {!doc && !connection && <p>Opening note…</p>}
      {doc && (
        <>
          <div className="cn-row cn-people">
            <span>
              <AccountAvatar uid={uid} /> @{user?.username} ·{' '}
              {share.owner ? 'Owner' : canEdit ? 'Editor' : 'Viewer'}
            </span>
            {doc.state === 'accepted' && (
              <span>
                <Avatar
                  value={validAvatar(doc.avatar) ? doc.avatar : defaultAvatar(doc.peer)}
                  size={22}
                />
                {peer} · {!share.owner ? 'Owner' : doc.access === 'write' ? 'Editor' : 'Viewer'}
              </span>
            )}
          </div>
          <p>
            {doc.state === 'accepted' ? 'Two people · ' : 'Only you have access · '}
            {canEdit ? 'Save each line to share changes.' : 'View only.'} Updates every 6 seconds
            while visible.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {draft && (
        <div className="cn-card cn-draft">
          <label>
            {draft.original ? 'Edit line' : 'New line'}
            <textarea
              autoFocus
              rows={3}
              value={draft.body}
              disabled={busy}
              onChange={(e) => change({ ...draft, body: e.target.value.replace(/[\r\n]+/g, ' ') })}
            />
          </label>
          {conflict && (
            <p role="alert">
              {latest
                ? 'Changed by another session. Latest text: ' + latest.body
                : 'This line was deleted.'}{' '}
              Your draft is still here.
            </p>
          )}
          <div className="cn-row">
            {canEdit && (
              <button
                className="cn-primary"
                disabled={busy || !draft.body.trim()}
                onClick={() =>
                  void write(
                    draft.original && !conflict ? 'edit' : 'append',
                    conflict ? undefined : draft.original,
                  )
                }
              >
                {conflict ? 'Add as separate line' : 'Save line'}
              </button>
            )}
            <button disabled={busy} onClick={() => change()}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {doc && (
        <div className="cn-lines">
          {rows}
          {canEdit && !draft && (
            <button disabled={busy} onClick={() => change({ body: '' })}>
              <Plus size={16} /> Add line
            </button>
          )}
        </div>
      )}
    </section>
  );
}
