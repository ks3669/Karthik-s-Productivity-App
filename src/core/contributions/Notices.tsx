import { useEffect, useState } from 'react';
import { explain, groupCopies, names, rpc, type Notice } from './api';
import { addsSomething, ownNote, saveAsNote } from './keepShared';
import { Ask, More, Standing, Trouble, type Question } from './parts';

interface Props {
  uid: string;
  notices: Notice[];
  /** The one question that is open, wherever it stands. */
  asked?: Question;
  ask: (question?: Question) => void;
  /** Sends it as soon as everything before it is through. The window says what did not work. */
  run: (at: string, name: string, send: () => Promise<unknown>, said?: string) => void;
  isOnItsWay: (at: string) => boolean;
}

type Review = { own: boolean; lines?: string[] };

const happened = (notice: Notice) => `account was ${notice.reason}`;

/** Tells an owner, once, that people on their notes no longer have an account. */
export function Notices({ uid, notices, asked, ask, run, isOnItsWay }: Props) {
  // For each shared text that ends here: what would be lost with it, if anything.
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [error, fail] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    async function review(notice: Notice): Promise<[string, Review]> {
      const own = await ownNote(notice);
      // Nobody changed it after it was shared, so the owner's note has it all.
      if (own && !notice.edited) return [notice.doc, { own: true }];
      const lines = await rpc<string[]>(uid, 'notice_text', { id: notice.id });
      return [notice.doc, { own: !!own, lines: addsSomething(lines, own) ? lines : undefined }];
    }
    fail('');
    const ending = groupCopies(notices.filter((notice) => notice.last)).map(([first]) => first);
    Promise.all(ending.map(review)).then(
      (all) => { if (active) setReviews(Object.fromEntries(all)); },
      (e) => { if (active) fail(explain(e)); });
    return () => { active = false; };
  }, [uid, notices, attempt]);

  /** Marks notices as read, which also ends a shared text nobody is on. */
  const done = (ids: string[]) => rpc(uid, 'notice_done', { ids });

  const ready = notices.filter((notice) => !notice.last || reviews[notice.doc]);
  const kept = groupCopies(ready.filter((notice) => notice.last && reviews[notice.doc]?.lines));
  const simple = ready.filter((notice) => !notice.last || !reviews[notice.doc]?.lines);

  return (
    <section aria-label="People no longer on your notes">
      {error && <Trouble retry={() => retry((n) => n + 1)}>{error}</Trouble>}
      {ready.length < notices.length && !error && <p role="status">Checking your notes…</p>}
      {simple.length > 0 && (
        <div className="cn-gone" tabIndex={-1} data-row="gone">
          <h3 className="section-label">No longer on your notes</h3>
          <ul>
            {simple.map((notice) => (
              <li key={notice.id}>
                <bdi>@{notice.name}</bdi>’s {happened(notice)}. <strong>{notice.title}</strong>{' '}
                {notice.others ? 'is still shared with the other people on it.' : 'is a normal note again.'}
              </li>
            ))}
          </ul>
          <div className="cn-answers">
            <button
              type="button"
              className="btn"
              onClick={() => run('gone', 'OK', () => done(simple.map(({ id }) => id)))}
            >
              OK
            </button>
            {isOnItsWay('gone') && <span className="cn-soon">Updating…</span>}
          </div>
        </div>
      )}
      {kept.map((group) => {
        const [{ doc, title, earlier }] = group;
        const review = reviews[doc];
        if (!review?.lines) return null;
        const { own, lines } = review;
        const ids = group.map(({ id }) => id);
        const saved = own ? `${title.slice(0, 140)} (shared version)` : title;
        const at = `gone:${doc}`;
        return (
          <div key={doc} className="cn-gone" tabIndex={-1} data-row={at}>
            <h3 className="row-title">{title}</h3>
            <p>
              {group.map((notice) => (
                <span key={notice.id}>
                  <bdi>{names([notice])}</bdi>’s {happened(notice)}.{' '}
                </span>
              ))}
              Nobody else is on this note, so it is a normal note again.
            </p>
            <p>
              <strong>
                {own
                  ? 'The shared version is different from your own note.'
                  : 'Your own note was deleted, so this is the only copy.'}
              </strong>{' '}
              <Standing isOnItsWay={isOnItsWay(at)}>
                Save it if you want to keep it.
                {earlier > 0 && ` Its earlier copies (${earlier}) are deleted either way.`}
              </Standing>
            </p>
            <More words="Read the shared version">
              <div className="cn-text">{lines.join('\n')}</div>
            </More>
            <div className="cn-answers">
              <button
                type="button"
                className="btn"
                onClick={() =>
                  run(
                    at,
                    `Save as a note: ${title}`,
                    async () => {
                      await saveAsNote(uid, doc, saved, lines);
                      await done(ids);
                    },
                    `Saved to your notes as “${saved}”.`
                  )
                }
              >
                Save as a note
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                aria-expanded={asked?.at === at}
                onClick={() =>
                  ask(
                    asked?.at === at
                      ? undefined
                      : {
                          at,
                          words: 'Permanently delete the shared version? This cannot be undone.',
                          yes: 'Delete for good',
                          no: 'Keep it',
                          danger: true,
                          run: () => run(at, `Delete shared version: ${title}`, () => done(ids))
                        }
                  )
                }
              >
                Delete shared version
              </button>
            </div>
            <Ask asked={asked} at={at} close={() => ask()} />
          </div>
        );
      })}
    </section>
  );
}
