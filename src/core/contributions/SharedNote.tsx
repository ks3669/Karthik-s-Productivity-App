import { useAuth } from '../auth/AuthContext';
import { AccountAvatar, Avatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { PageHeader } from '../ui/PageHeader';
import { ScrollPlace } from '../ui/ScrollPlace';
import { roleLabel, type Share, type Snapshot } from './api';
import { BothVersions } from './BothVersions';
import { documentText, planDocument } from './document';
import { DocumentEditor } from './DocumentEditor';
import { EarlierCopies } from './EarlierCopies';
import { Trouble } from './parts';
import { useSharedDraft } from './useSharedDraft';

interface Props {
  uid: string;
  share: Share;
  back?: () => void;
  /** The sharer's own note behind this copy. Used only when they own the share. */
  original?: { deleted: boolean; open: () => void };
  /** Everyone else's account is gone, so this is a normal note again. */
  onEnded?: () => void;
}

type Draft = ReturnType<typeof useSharedDraft>;

function NoteHeader({ back, draft, hasError }: { back: Props['back']; draft: Draft; hasError: boolean }) {
  const { edit, dirty, busy, canEdit, connection, toggleEditing, session: { conflict } } = draft;
  return (
    <PageHeader back={back && { label: 'Notes', onClick: back }}>
      <div className="paper-tools">
        {edit && (
          <span className="note-saved" role="status">
            {busy ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}
          </span>
        )}
        {canEdit && (
          <button
            type="button"
            className={`btn cn-primary${edit ? ' btn-primary' : ''}`}
            disabled={busy || conflict || hasError || !!connection}
            onClick={toggleEditing}
          >
            {edit ? 'Done' : 'Edit'}
          </button>
        )}
      </div>
    </PageHeader>
  );
}

function People({ uid, share, doc, edit, canEdit }: Pick<Props, 'uid' | 'share'> & {
  doc: Snapshot; edit: boolean; canEdit: boolean;
}) {
  const { user } = useAuth();
  const { people } = doc;
  return (
    <>
      {people && (
        <ul className="paper-people" aria-label="People on this note">
          {people.map((person, index) => (
            <li key={person.key} className={!edit ? '' : person.me ? 'mine' : 'theirs hue-' + index % 4}>
              {person.me ? <AccountAvatar uid={uid} /> : (
                <Avatar
                  value={validAvatar(person.avatar) ? person.avatar : defaultAvatar(person.key)}
                  size={22}
                />
              )}
              <span>
                <bdi>{person.name ? '@' + person.name : 'Another guest'}</bdi> · {roleLabel(person.role)}
                {person.state === 'pending' && ' · Awaiting reply'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!people && (
        <div className="paper-people">
          <span className={edit ? 'mine' : ''}>
            <AccountAvatar uid={uid} />
            <span>@{user?.username} · {share.owner ? 'Owner' : canEdit ? 'Editor' : 'Viewer'}</span>
          </span>
          {doc.state === 'accepted' && (
            <span className={edit ? 'theirs' : ''}>
              <Avatar
                value={validAvatar(doc.avatar) ? doc.avatar : defaultAvatar(doc.peer)}
                size={22}
              />
              <span>
                <bdi>@{share.name}</bdi> ·{' '}
                {!share.owner ? 'Owner' : doc.access === 'write' ? 'Editor' : 'Viewer'}
              </span>
            </span>
          )}
        </div>
      )}
    </>
  );
}

function NoteBody({ state, saved, value, plan }: {
  state: Draft; saved: string; value: string; plan?: ReturnType<typeof planDocument>;
}) {
  const { edit, dirty, change, compose, chooseVersion, session: { doc, draft, conflict } } = state;
  return edit && doc ? (
    <>
      <p className="hint paper-hint fade-in" id="paper-hint">Color shows who last edited each line.</p>
      {plan?.error && <Trouble>{plan.error}</Trouble>}
      {conflict && (
        <BothVersions
          saved={saved}
          revision={doc.revision}
          isTooLong={!!plan?.error}
          takeSaved={() => chooseVersion(false)}
          keepDraft={() => chooseVersion(true)}
        />
      )}
      <DocumentEditor
        lines={doc.lines}
        people={doc.people}
        patch={plan?.patch}
        value={value}
        onCompose={compose}
        onChange={change}
      />
    </>
  ) : (
    <>
      <div className="paper-text">
        {doc?.lines.map(line => <div key={line.id} className="paper-line">{line.body || ' '}</div>)}
      </div>
      {dirty && (
        <section role="alert" className="paper-conflict">
          <strong>Your edits are unsaved. Copy your draft before leaving.</strong>
          <textarea className="field" readOnly aria-label="Unsaved draft" value={draft} />
        </section>
      )}
    </>
  );
}

export function SharedNote({ uid, share: opened, back, original, onEnded }: Props) {
  const state = useSharedDraft(uid, opened, onEnded);
  const { share, session, canEdit, edit, connection, acceptNames, retry } = state;
  const { doc, draft } = session;
  const saved = documentText(doc?.lines ?? []);
  const value = draft ?? saved;
  const plan = edit && doc ? planDocument(doc.lines, value) : undefined;

  return (
    <article className="page shared-paper" aria-label="Shared note">
      <ScrollPlace name={share.id} />
      <NoteHeader back={back} draft={state} hasError={!!plan?.error} />
      <h1 className="note-title">{share.title}</h1>
      {share.owner && (
        <aside className="paper-version" aria-label="Note version">
          <span>
            This is the shared version, not your private original.
            {original?.deleted && ' Your original is in the Recycle Bin.'}
          </span>
          {original && !original.deleted && (
            <button type="button" className="btn plain is-strong" onClick={original.open}>
              See original version
            </button>
          )}
        </aside>
      )}
      {connection && <Trouble retry={retry}>{connection}</Trouble>}
      {!doc && !connection && <p className="hint paper-opening">Opening note…</p>}
      {doc?.told === false && (
        <aside className="notice" aria-label="Who sees your name">
          <span className="notice-text">
            Several people can share this note. After you choose OK, other guests on it see your username and picture.
          </span>
          <div className="notice-actions">
            <button type="button" className="btn" onClick={acceptNames}>OK</button>
          </div>
        </aside>
      )}
      {doc && <People uid={uid} share={share} doc={doc} edit={edit} canEdit={canEdit} />}
      <NoteBody state={state} saved={saved} value={value} plan={plan} />
      {!!doc?.earlier && (
        <EarlierCopies uid={uid} share={share.id} count={doc.earlier} owner={share.owner} />
      )}
    </article>
  );
}
