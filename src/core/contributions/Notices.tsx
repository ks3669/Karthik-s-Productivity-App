import { useEffect, useState } from 'react';
import { explain, groupCopies, names, rpc, type Notice } from './api';
import { addsSomething, ownNote, saveAsNote } from './keepShared';

interface Props {
  uid: string;
  notices: Notice[];
  /** Marks notices as read, which also ends a shared text nobody is on. */
  done: (ids: string[], message?: string) => Promise<void>;
}

type Review = { own: boolean; lines?: string[] };

const happened = (notice: Notice) => `account was ${notice.reason}`;

/** Tells an owner, once, that people on their notes no longer have an account. */
export function Notices({ uid, notices, done }: Props) {
  // For each shared text that ends here: what would be lost with it, if anything.
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [error, fail] = useState('');
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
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

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail('');
    try {
      await work();
    } catch (e) {
      fail(explain(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = notices.filter((notice) => !notice.last || reviews[notice.doc]);
  const kept = groupCopies(ready.filter((notice) => notice.last && reviews[notice.doc].lines));
  const simple = ready.filter((notice) => !notice.last || !reviews[notice.doc].lines);

  return (
    <section aria-label="People no longer on your notes">
      {error && (
        <div className="notice is-error" role="alert">
          <span className="notice-text">{error}</span>
          <div className="notice-actions">
            <button className="btn" onClick={() => retry((n) => n + 1)}>Retry</button>
          </div>
        </div>
      )}
      {ready.length < notices.length && !error && <p role="status">Checking your notes…</p>}
      <fieldset disabled={busy}>
        {simple.length > 0 && (
          <div className="cn-card">
            <h3>No longer on your notes</h3>
            <ul>
              {simple.map((notice) => (
                <li key={notice.id}>
                  <bdi>@{notice.name}</bdi>’s {happened(notice)}. <strong>{notice.title}</strong>{' '}
                  {notice.others ? 'is still shared with the other people on it.' : 'is a normal note again.'}
                </li>
              ))}
            </ul>
            <button className="btn" onClick={() => void run(() => done(simple.map(({ id }) => id)))}>OK</button>
          </div>
        )}
        {kept.map((group) => {
          const [{ doc, title, earlier }] = group;
          const { own, lines } = reviews[doc];
          const ids = group.map(({ id }) => id);
          const saved = own ? `${title.slice(0, 140)} (shared version)` : title;
          return (
            <div key={doc} className="cn-card">
              <h3>{title}</h3>
              <p>
                {group.map((notice) => <span key={notice.id}><bdi>{names([notice])}</bdi>’s {happened(notice)}. </span>)}
                Nobody else is on this note, so it is a normal note again.
              </p>
              <p>
                <strong>{own ? 'The shared version is different from your own note.'
                  : 'Your own note was deleted, so this is the only copy.'}</strong>{' '}
                Save it if you want to keep it.
                {earlier > 0 && ` Its earlier copies (${earlier}) are deleted either way.`}
              </p>
              <details>
                <summary>Read the shared version</summary>
                <div className="cn-text">{lines!.join('\n')}</div>
              </details>
              <div className="cn-row">
                <button className="btn btn-primary" onClick={() => void run(async () => {
                  await saveAsNote(uid, doc, saved, lines!);
                  await done(ids, `Saved to your notes as “${saved}”.`);
                })}>Save as a note</button>
                <button className="btn btn-ghost" onClick={() => {
                  if (confirm('Permanently delete the shared version? This cannot be undone.')) void run(() => done(ids));
                }}>Delete shared version</button>
              </div>
            </div>
          );
        })}
      </fieldset>
    </section>
  );
}
