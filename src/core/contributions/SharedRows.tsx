import { Check, Eye, LogOut, Pencil, Trash2, UserMinus, X } from 'lucide-react';
import { RowActions, type RowAction } from '../ui/RowActions';
import { groupCopies, isActive, roleLabel, type CopyGroup, type Share } from './api';
import { Ask, Standing, type Question } from './parts';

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
  /** Asks the server for one change to this row. `name` says which one it was if that does not work. */
  run: (at: string, name: string, action: string, args: object) => void;
  /** Something for this row is not through yet, and the list does not show it. */
  isOnItsWay: (at: string) => boolean;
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
  const rows = groupCopies(items).flatMap((group) =>
    group[0].owner && group[0].doc ? [group] : group.map((item): CopyGroup => [item]));
  return (
    <div className="rows" role="list" aria-label="Shared notes &amp; replies">
      {rows.map((group) => (
        <SharedNoteRow key={group[0].doc ?? group[0].id} group={group} isWaiting={isWaiting} {...tools} />
      ))}
    </div>
  );
}

function SharedNoteRow({ group, isWaiting, ...tools }: RowTools & { group: CopyGroup; isWaiting: boolean }) {
  const first = group.find((item) => item.state === 'accepted') ?? group[0];
  const { title, owner, doc } = first;
  const { asked, ask, run, isOnItsWay, open } = tools;
  // Who stands first may change while a question about the note is open.
  const at = `note:${doc ?? first.id}`;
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
    run: () => run(at, `${words}: ${title}`, doc ? 'delete_all' : 'delete', { id: first.id })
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
            <PersonLine key={item.id} item={item} isAlone={group.length === 1} isEnding={isOnItsWay(at)} {...tools} />
          ))}
        </ul>
      </fieldset>
    </div>
  );
}

interface PersonLineProps extends Omit<RowTools, 'open'> {
  item: Share;
  isAlone: boolean;
  /** The whole note is about to go. */
  isEnding: boolean;
}

function endAccess({ state, doc, name }: Share) {
  const accepted = state === 'accepted';
  return {
    by: 'end',
    words: doc ? `End access for @${name}? Other people keep theirs.` : 'End access to this shared version?',
    yes: accepted ? 'Stop sharing' : 'Cancel invite',
    no: accepted ? 'Keep sharing' : 'Keep it'
  };
}

function personActions({ item, isAlone, asked, ask, run }: PersonLineProps) {
  const { id, name, title, owner, access, state, doc, unread } = item;
  const isOn = state === 'accepted';
  /** Named like its button, for a screen reader and for the case that it does not work. */
  const does = (words: string, action: string, extra = {}) => ({
    name: words,
    run: () => run(id, words, action, { id, ...extra })
  });
  const asks = (yes: ReturnType<typeof does>, question: Omit<Question, 'at' | 'run'>) => {
    const isOpen = asked?.at === id && asked.by === question.by;
    return { ...yes, expanded: isOpen, run: () => ask(isOpen ? undefined : { at: id, ...question, run: yes.run }) };
  };

  const actions: RowAction[] = [];
  if (unread) {
    actions.push({
      icon: Check,
      label: 'Mark read',
      ...does(owner ? `Mark reply from @${name} as read` : `Mark read: ${title}`, 'seen')
    });
  }
  if (owner && isOn) {
    const canEdit = access === 'write';
    actions.push({
      id: 'access',
      icon: canEdit ? Eye : Pencil,
      label: canEdit ? 'Make view only' : 'Allow editing',
      // Taking a right back needs no question. Giving one does.
      ...(canEdit
        ? does(`Make @${name} a viewer`, 'permission', { access: 'read' })
        : asks(does(`Allow @${name} to edit`, 'permission', { access: 'write' }), {
            by: 'access',
            words: `Allow ${doc ? '@' + name : 'this person'} to edit and delete shared lines?`,
            yes: 'Allow editing',
            no: 'Keep view only'
          }))
    });
  }
  if (owner && isActive(item)) {
    actions.push({
      icon: UserMinus,
      label: isOn ? 'Stop sharing' : 'Cancel invite',
      ...asks(does(isOn ? `Stop sharing with @${name}` : `Cancel invite to @${name}`, 'revoke'), endAccess(item))
    });
  } else if (owner && doc && !isAlone) {
    actions.push({ icon: X, label: 'Remove from list', ...does(`Remove @${name} from this list`, 'delete') });
  }
  if (!owner && isOn) {
    actions.push({
      icon: LogOut,
      label: 'Leave',
      ...asks(does(`Leave note: ${title}`, 'leave'), {
        by: 'leave',
        words: 'Leave this note and lose access?',
        yes: 'Leave',
        no: 'Stay'
      })
    });
  }

  return actions;
}

/** One person on a shared note: how it stands with them, and what can be done about it. */
function PersonLine(props: PersonLineProps) {
  const { item, isEnding, asked, ask, isOnItsWay } = props;
  const { id, name, title, access, state, unread } = item;
  const actions = personActions(props);
  return (
    <li>
      <div className="row-line hover-row">
        <div className="row-words">
          <span className="cn-who">
            <bdi>@{name}</bdi> ·{' '}
            <Standing isOnItsWay={isEnding || isOnItsWay(id)}>
              {labels[state]}
              {isActive(item) && ' · ' + roleLabel(access)}
            </Standing>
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
