import { useEffect, useState } from 'react';
import { Check, Eye, Pencil, Search } from 'lucide-react';
import { Avatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { explain, rpc, type Access, type Invitation } from './api';

type Person = { id: string; name: string; email: string | null; avatar: unknown };
function Profile({ person }: { person: Person }) {
  return (
    <>
      <Avatar
        size={42}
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
  busy: boolean;
  send(args: object): void;
  cancel(): void;
}
export function Invite({ uid, note, busy, send, cancel }: Props) {
  const [text, setText] = useState('');
  const [person, select] = useState<Person>();
  const [people, results] = useState<Person[]>([]);
  const [status, report] = useState('');
  const [access, choose] = useState<Access>('read');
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
        if (person && !busy)
          send({
            title: note.title,
            lines: note.lines,
            recipient: person.id,
            ...(person.email ? { email: person.email } : { handle: person.name }),
            access,
          });
      }}
    >
      {!person ? (
        <>
          <label htmlFor="cn-recipient">Who would you like to invite?</label>
          <div className="cn-search">
            <Search size={17} />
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
          <p role="status">
            {status ||
              (people.length
                ? 'Select a person to continue.'
                : 'Only registered users with a verified email can be invited.')}
          </p>
          {people.map((match) => (
            <button
              key={match.id}
              type="button"
              className="cn-person"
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
            disabled={busy}
            type="button"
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
      <div className="cn-card">
        <h3>{note.title}</h3>
        <p>{note.summary}</p>
        <details>
          <summary>Preview shared text</summary>
          <pre>{note.lines.join('\n')}</pre>
        </details>
      </div>
      {person && (
        <fieldset disabled={busy}>
          <legend>Access</legend>
          <div className="cn-access">
            {(['read', 'write'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={access === mode}
                onClick={() => choose(mode)}
              >
                {mode === 'read' ? <Eye size={17} /> : <Pencil size={16} />}
                <span>{mode === 'read' ? 'Viewer' : 'Editor'}</span>
                {access === mode && <Check size={16} />}
                <small>{mode === 'read' ? 'Read only' : 'Add, change and delete lines'}</small>
              </button>
            ))}
          </div>
          <p>
            Only this text copy is shared. Your original stays private. The recipient sees the title
            before accepting.
          </p>
        </fieldset>
      )}
      <footer className="cn-row">
        <button type="button" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        {person && (
          <button type="submit" className="cn-primary" disabled={busy}>
            {busy ? 'Sending…' : 'Confirm invite'}
          </button>
        )}
      </footer>
    </form>
  );
}
