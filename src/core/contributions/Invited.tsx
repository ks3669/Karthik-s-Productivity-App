import { roleLabel, type Share } from './api';

export type Decision = 'accept' | 'decline';

interface InvitedProps {
  item: Share;
  /** The answer this one got. It is sent when the seconds are over, and until then it can be taken back. */
  answer?: { action: Decision; seconds: number; isSent: boolean };
  /** Another invitation is being answered. */
  isWaiting: boolean;
  decide: (action?: Decision) => void;
}

/** Somebody invites this account to a note. */
export function Invited({ item, answer, isWaiting, decide }: InvitedProps) {
  const isAccepting = answer?.action === 'accept';
  return (
    <div className="row cn-card" role="listitem" tabIndex={-1} data-row={item.doc ?? item.id}>
      <fieldset disabled={isWaiting} className="row-line hover-row">
        <div className="row-words">
          <h4 className="row-title">{item.title}</h4>
          {item.unread && <strong className="cn-new">New</strong>}
          <p>
            <bdi>@{item.name}</bdi> · Invited you · {roleLabel(item.access)}
          </p>
          {item.people !== undefined && (
            <p>
              {item.people >= 2 && `${item.people} people are on this note. `}
              Everyone on this note can see your username and picture if you accept.
            </p>
          )}
          {/* Both lines are equally high, so nothing moves when one takes the place of the other. */}
          <div className="cn-answers">
            {answer ? (
              <>
                <span role="status">
                  {isAccepting ? 'Accepting' : 'Declining'}
                  {answer.isSent ? '…' : ` in ${answer.seconds}s`}
                </span>
                {!answer.isSent && (
                  <button
                    // Not the button of an answer with other words: it is a new one, and the keyboard goes to it.
                    key="undo"
                    type="button"
                    className="btn plain is-strong"
                    autoFocus
                    // The second half of a double click is not a wish to take it back.
                    onClick={(event) => event.detail < 2 && decide()}
                  >
                    Undo
                  </button>
                )}
              </>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => decide('accept')}>
                  Accept
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => decide('decline')}>
                  Decline
                </button>
              </>
            )}
          </div>
        </div>
      </fieldset>
    </div>
  );
}
