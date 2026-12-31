import { useEffect, useState } from 'react';
import { Avatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { FindSign } from '../ui/FindSign';
import { explain, isActive, names, rpc, type Access, type CopyGroup, type Invitation, type Snapshot } from './api';
import { More, Trouble } from './parts';

type Person = { id: string; name: string; email: string | null; avatar: unknown };
function Profile({ person }: { person: Person }) {
  return (
    <>
      <Avatar
        size={36}
        value={validAvatar(person.avatar) ? person.avatar : defaultAvatar(person.id)}
      />
      <span>
        <strong>
          <bdi>@{person.name}</bdi>
        </strong>
        <small>{person.email || 'Email hidden · username match'}</small>
      </span>
    </>
  );
}

interface Props {
  uid: string;
  note: Invitation;
  /** People already on this note's shared copy. A new person joins it. */
  joined?: CopyGroup;
  busy: boolean;
  send(args: object): void;
  cancel(): void;
}
export function Invite({ uid, note, joined, busy, send, cancel }: Props) {
  const [text, setText] = useState('');
  const [person, select] = useState<Person>();
  const [people, results] = useState<Person[]>([]);
  const [status, report] = useState('');
  const [access, choose] = useState<Access>('read');
  const [current, setCurrent] = useState<{ lines?: string[]; error?: string }>({});
  const [attempt, retry] = useState(0);
  const joinId = joined?.[0].id;
  // Show the text this person will really get, not the private original.
  useEffect(() => {
    if (!joined || !joinId) return;
    let active = true;
    setCurrent({});
    rpc<Snapshot>(uid, 'open', { id: joinId, known: joined.map(({ id }) => id) }).then(
      (doc) => { if (active) setCurrent({ lines: doc.lines.map((line) => line.body) }); },
      (error) => { if (active) setCurrent({ error: explain(error) }); });
    return () => { active = false; };
  }, [uid, joined, joinId, attempt]);
  const lines = joined ? current.lines : note.lines;
  const normalize = (value: string) => value.trim().replace(/^@/, '').toLowerCase();
  const query = normalize(text);
  useEffect(() => {
    if (person || query.length < 3 || (query.includes('@') && !/^.+@.+\..+$/.test(query))) return;
    let active = true;
    const timer = setTimeout(async () => {
      report('Looking for a match…');
      try {
        const found = await rpc<Person[]>(uid, 'search', { query });
        if (!active) return;
        results(found);
        report(found.length ? '' : 'No match yet. Try another spelling or the full email.');
      } catch (error) {
        if (active) report(explain(error));
      }
    }, 280);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, person, uid]);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (person && !busy && lines)
          send({
            ...(joined ? { document: joined[0].doc } : { title: note.title, lines }),
            source: note.source,
            recipient: person.id,
            ...(person.email ? { email: person.email } : { handle: person.name }),
            access,
          });
      }}
    >
      {!person ? (
        <>
          <label className="field-label" htmlFor="cn-recipient">Who would you like to invite?</label>
          <div className="field-box">
            <FindSign size={17} aria-hidden="true" />
            <input
              id="cn-recipient"
              autoFocus
              type="search"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              placeholder="Username or full email"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (normalize(e.target.value) !== query) {
                  results([]);
                  report('');
                }
              }}
            />
          </div>
          <p className="hint" role="status">
            {status ||
              (people.length
                ? 'Select a person to continue.'
                : 'Only registered users with a verified email can be invited.')}
          </p>
          {people.map((match) => (
            <button
              key={match.id}
              type="button"
              className="cn-person hover-row"
              onClick={() => {
                select(match);
                choose('read');
              }}
            >
              <Profile person={match} />
            </button>
          ))}
        </>
      ) : (
        <div className="cn-person">
          <Profile person={person} />
          <button
            type="button"
            className="btn plain"
            disabled={busy}
            onClick={() => {
              select(undefined);
              setText('');
              results([]);
              report('');
            }}
          >
            Change
          </button>
        </div>
      )}
      <div className="cn-what">
        <h3 className="row-title">{joined ? joined[0].title : note.title}</h3>
        <p>{joined ? (joined.some(isActive)
          ? 'Joins the shared copy with ' + names(joined.filter(isActive)) + '.'
          : 'Uses the old shared copy. Nobody else is on it.') : note.summary}</p>
        <More words="Preview shared text">
          {current.error ? <Trouble retry={() => retry((n) => n + 1)}>{current.error}</Trouble>
            : <pre className="cn-text">{lines?.join('\n') ?? 'Opening…'}</pre>}
        </More>
      </div>
      {person && (
        <fieldset disabled={busy}>
          <legend className="section-label">Access</legend>
          {(['read', 'write'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className="cn-choice hover-row"
              aria-pressed={access === mode}
              // The match that was pressed is gone. The keyboard goes on here, where Enter gives nothing away.
              autoFocus={access === mode}
              onClick={() => choose(mode)}
            >
              <span className="cn-dot" />
              <span>{mode === 'read' ? 'Viewer' : 'Editor'}</span>
              <small>{mode === 'read' ? 'Read only' : 'Add, change and delete lines'}</small>
            </button>
          ))}
          <p className="hint">
            {joined
              ? 'Everyone on the shared copy reads and edits the same text. Later changes to your private original are not included.'
              : 'Only this text copy is shared. Your original stays private.'}{' '}
            The recipient sees the title before accepting.
          </p>
        </fieldset>
      )}
      <footer className="dialog-actions">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        {person && (
          // Not switched off while it works: the keyboard would lose its place. A second press does nothing.
          <button type="submit" className="btn btn-primary" disabled={!lines}>
            {busy ? 'Sending…' : 'Confirm invite'}
          </button>
        )}
      </footer>
    </form>
  );
}
