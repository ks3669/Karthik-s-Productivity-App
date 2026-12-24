import { Check, Eye, LogOut, Pencil, Trash2, UserMinus, X } from 'lucide-react';
import { RowActions, type RowAction } from '../ui/RowActions';
import { groupCopies, isActive, roleLabel, type Share } from './api';
import { Ask, type Question } from './parts';

const labels = {
  pending: 'Awaiting reply',
  accepted: 'Accepted',
  revoked: 'Access removed',
  declined: 'Declined',
  left: 'Left the note'
};

export interface RowTools {
  /** The one question that is open, wherever it stands. */
  asked?: Question;
  ask: (question?: Question) => void;
  /** Asks the server for one change, and then for the list as it is now. */
  run: (action: string, args: object) => void;
  open: (item: Share, group: Share[]) => void;
}

interface SharedRowsProps extends RowTools {
  items: Share[];
  /** An invitation is being answered, and that can still be taken back. */
  isWaiting: boolean;
}

/** One row for each shared note, with a line for each person on it. */
export function SharedRows({ items, isWaiting, ...tools }: SharedRowsProps) {
  // Older servers have one copy for each person, and a guest has one place on a note.
  const rows = groupCopies(items).flatMap((group) => (group[0].owner && group[0].doc ? [group] : group.map((item) => [item])));
  return (
    <div className="rows" role="list" aria-label="Shared notes &amp; replies">
      {rows.map((group) => (
        <SharedNoteRow key={group[0].doc ?? group[0].id} group={group} isWaiting={isWaiting} {...tools} />
      ))}
    </div>
  );
}

function SharedNoteRow({ group, isWaiting, ...tools }: RowTools & { group: Share[]; isWaiting: boolean }) {
  const first = group.find((item) => item.state === 'accepted') ?? group[0];
  const { title, owner, doc } = first;
  const { asked, ask, run, open } = tools;
  const at = `note:${first.id}`;
  // Without a shared text for everybody, only what nobody uses any more can go.
  const canDelete = owner && (doc || !isActive(first));
  const words = doc ? 'Delete shared copy' : 'Delete shared version';
  const question: Question = {
    at,
    words: doc
      ? 'Permanently delete the shared copy and its earlier copies for everyone? Your original stays private.'
      : 'Permanently delete the shared version? Your original stays private.',
    yes: doc ? 'Delete for everyone' : 'Delete for good',
    no: 'Keep it',
    danger: true,
    run: () => run(doc ? 'delete_all' : 'delete', { id: first.id })
  };
  return (
    <div className="row cn-card" role="listitem" tabIndex={-1} data-row={doc ?? first.id}>
      <fieldset disabled={isWaiting}>
        <div className="row-line hover-row">
          <div className="row-words">
            <h4 className="row-title">{title}</h4>
            <span className="row-info">
              {(owner || first.state === 'accepted') && (
                <button
                  type="button"
                  className="btn plain is-strong"
                  aria-label={`Open note: ${title}`}
                  onClick={() => open(first, group)}
                >
                  Open note
                </button>
              )}
              {canDelete && (
                <RowActions
                  label={`More for: ${title}`}
                  actions={[
                    {
                      icon: Trash2,
                      label: words,
                      name: `${words}: ${title}`,
                      expanded: asked?.at === at,
                      danger: true,
                      run: () => ask(asked?.at === at ? undefined : question)
                    }
                  ]}
                />
              )}
            </span>
          </div>
        </div>
        <Ask asked={asked} at={at} close={() => ask()} />
        <ul className="cn-people">
          {group.map((item) => (
            <PersonLine key={item.id} item={item} isAlone={group.length === 1} {...tools} />
          ))}
        </ul>
      </fieldset>
    </div>
  );
}

/** One person on a shared note: how it stands with them, and what can be done about it. */
function PersonLine({ item, isAlone, asked, ask, run }: Omit<RowTools, 'open'> & { item: Share; isAlone: boolean }) {
  const { id, name, title, owner, access, state, doc, unread } = item;
  const isOn = state === 'accepted';
  const act = (action: string, extra = {}) => run(action, { id, ...extra });
  const asks = (question: Omit<Question, 'at'>) => {
    const isOpen = asked?.at === id && asked.by === question.by;
    return { expanded: isOpen, run: () => ask(isOpen ? undefined : { at: id, ...question }) };
  };

  const actions: RowAction[] = [];
  if (unread) {
    actions.push({
      icon: Check,
      label: 'Mark read',
      name: owner ? `Mark reply from @${name} as read` : `Mark read: ${title}`,
      run: () => act('seen')
    });
  }
  if (owner && isOn) {
    const canEdit = access === 'write';
    actions.push({
      id: 'access',
      icon: canEdit ? Eye : Pencil,
      label: canEdit ? 'Make view only' : 'Allow editing',
      name: canEdit ? `Make @${name} a viewer` : `Allow @${name} to edit`,
      // Taking a right back needs no question. Giving one does.
      ...(canEdit
        ? { run: () => act('permission', { access: 'read' }) }
        : asks({
            by: 'access',
            words: `Allow ${doc ? '@' + name : 'this person'} to edit and delete shared lines?`,
            yes: 'Allow editing',
            no: 'Keep view only',
            run: () => act('permission', { access: 'write' })
          }))
    });
  }
  if (owner && isActive(item)) {
    actions.push({
      icon: UserMinus,
      label: isOn ? 'Stop sharing' : 'Cancel invite',
      name: isOn ? `Stop sharing with @${name}` : `Cancel invite to @${name}`,
      ...asks({
        by: 'end',
        words: doc ? `End access for @${name}? Other people keep theirs.` : 'End access to this shared version?',
        yes: isOn ? 'Stop sharing' : 'Cancel invite',
        no: isOn ? 'Keep sharing' : 'Keep it',
        run: () => act('revoke')
      })
    });
  } else if (owner && doc && !isAlone) {
    actions.push({ icon: X, label: 'Remove from list', name: `Remove @${name} from this list`, run: () => act('delete') });
  }
  if (!owner && isOn) {
    actions.push({
      icon: LogOut,
      label: 'Leave',
      name: `Leave note: ${title}`,
      ...asks({
        by: 'leave',
        words: 'Leave this note and lose access?',
        yes: 'Leave',
        no: 'Stay',
        run: () => act('leave')
      })
    });
  }

  return (
    <li>
      <div className="row-line hover-row">
        <div className="row-words">
          <span className="cn-who">
            <bdi>@{name}</bdi> · {labels[state]}
            {isActive(item) && ' · ' + roleLabel(access)}
          </span>
          <span className="row-info">
            {unread && <strong className="cn-new">New</strong>}
            {actions.length > 0 && <RowActions label={`More for @${name}: ${title}`} actions={actions} />}
          </span>
        </div>
      </div>
      <Ask asked={asked} at={id} close={() => ask()} />
    </li>
  );
}
