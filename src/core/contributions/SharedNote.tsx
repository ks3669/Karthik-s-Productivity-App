import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { AccountAvatar, Avatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { explain, mergeSnapshot, rpc, type Line, type Share, type Snapshot } from './api';

interface Props {
  uid: string;
  share: Share;
  back?: () => void;
}
type Draft = { original?: Line; body: string };

export function SharedNote({ uid, share, back }: Props) {
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const lastChange = useRef(Date.now());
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
      lastChange.current = Date.now();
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
    let lastPoll = Date.now();
    let timer: ReturnType<typeof setInterval> | undefined;
    let windowFocused =
      typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const isPaused = () => document.hidden || !windowFocused;

    const startPolling = () => {
      if (timer || isPaused()) return;
      timer = setInterval(() => {
        const now = Date.now();
        if (isPaused() || (now - lastChange.current > 60000 && now - lastPoll < 30000)) return;
        lastPoll = now;
        void read();
      }, 6000);
    };
    const stopPolling = () => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    const resume = () => {
      if (isPaused()) {
        stopPolling();
        return;
      }
      lastPoll = Date.now();
      void read();
      startPolling();
    };
    const onBlur = () => {
      windowFocused = false;
      stopPolling();
    };
    const onFocus = () => {
      windowFocused = true;
      resume();
    };
    startPolling();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      sequence.current++;
      reading.current = false;
      stopPolling();
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [uid, share.id]);

  useEffect(() => {
    if (!draft && !busy) return;
    function guard(event: Event) {
      if (busy || !window.confirm('Discard your unsaved line?')) event.preventDefault();
    }
    window.addEventListener('playground:leave-shared-note', guard);
    function preventLoss(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', preventLoss);
    return () => {
      window.removeEventListener('playground:leave-shared-note', guard);
      window.removeEventListener('beforeunload', preventLoss);
    };
  }, [!!draft, busy]);

  const change = useCallback((next?: Draft) => {
    setDraft(next);
    lastChange.current = Date.now();
    fail('');
  }, []);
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

  const remove = useCallback((line: Line) => write('remove', line), [busy, uid, share.id]);
  const edit = canEdit && editing;
  const editor = draft && (
    <div className="paper-draft">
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
          {latest ? 'Latest text: ' + latest.body : 'This line was deleted.'} Your draft is still
          here.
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
  );

  return (
    <article className="shared-paper cn-panel settings-card" aria-label="Shared note">
      <div className="paper-tools cn-row">
        {back && (
          <button onClick={back}>
            <ArrowLeft size={16} /> All notes
          </button>
        )}
        {canEdit && (
          <button
            className="cn-primary"
            disabled={!!draft || busy}
            onClick={() => {
              lastChange.current = Date.now();
              setEditing(!editing);
            }}
          >
            <Pencil size={15} /> {edit ? 'Done' : 'Edit'}
          </button>
        )}
      </div>
      <div className="paper-column">
        <h1>{share.title}</h1>
        {connection && (
          <p role="alert">
            {connection} <button onClick={() => void read(true)}>Retry</button>
          </p>
        )}
        {!doc && !connection && <p>Opening note…</p>}
        {doc && (
          <header className="cn-row paper-people">
            <span className={edit ? 'mine' : ''}>
              <AccountAvatar uid={uid} /> @{user?.username} ·{' '}
              {share.owner ? 'Owner' : canEdit ? 'Editor' : 'Viewer'}
            </span>
            {doc.state === 'accepted' && (
              <span className={edit ? 'theirs' : ''}>
                <Avatar
                  value={validAvatar(doc.avatar) ? doc.avatar : defaultAvatar(doc.peer)}
                  size={22}
                />
                <bdi>@{share.name}</bdi> ·{' '}
                {!share.owner ? 'Owner' : doc.access === 'write' ? 'Editor' : 'Viewer'}
              </span>
            )}
          </header>
        )}
        {edit && (
          <p className="paper-hint">Select a line to edit. Color shows who last saved it.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {doc?.lines.map((line, index) =>
          draft?.original?.id === line.id ? (
            <div key={line.id}>{editor}</div>
          ) : (
            <SavedLine
              key={line.id}
              line={line}
              number={index + 1}
              edit={edit}
              author={line.mine ? 'You' : '@' + share.name}
              disabled={busy || !!draft}
              change={change}
              remove={remove}
            />
          ),
        )}
        {draft && !latest && editor}
        {edit && !draft && (
          <button className="paper-add" disabled={busy} onClick={() => change({ body: '' })}>
            <Plus size={16} /> Add line
          </button>
        )}
      </div>
    </article>
  );
}

interface LineProps {
  line: Line;
  number: number;
  author: string;
  edit: boolean;
  disabled: boolean;
  change: (next: Draft) => void;
  remove: (line: Line) => Promise<void>;
}
// Keep saved text stable as the active draft changes.
const SavedLine = memo(function SavedLine({
  line,
  number,
  author,
  edit,
  disabled,
  change,
  remove,
}: LineProps) {
  if (!edit) return <div className="paper-line">{line.body || ' '}</div>;
  return (
    <div className="paper-line editable">
      <button
        aria-label={'Edit line ' + number}
        title={'Last edited by ' + author}
        disabled={disabled}
        onClick={() => change({ original: line, body: line.body })}
      >
        <span className={line.mine ? 'mine' : 'theirs'}>{line.body || ' '}</span>
      </button>
      <button
        aria-label={'Delete line ' + number}
        disabled={disabled}
        onClick={() => confirm('Delete this shared line?') && void remove(line)}
      >
        <Trash2 size={15} />
      </button>
    </div>
  );
});
