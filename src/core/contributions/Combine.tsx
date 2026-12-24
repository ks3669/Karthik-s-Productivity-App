import { useEffect, useState } from 'react';
import { explain, names, roleLabel, rpc, type Person, type Share, type Snapshot } from './api';
import { documentText, planDocument } from './document';

interface Props {
  uid: string;
  copies: Share[][];
  source?: string;
  /** Called with the text everyone now shares. */
  done: (doc: string) => void;
  /** Looks up the copies again after a failure. */
  recheck: () => void;
  cancel: () => void;
}

/** The owner reviews separate copies of one note and turns them into one. */
export function Combine({ uid, copies, source, done, recheck, cancel }: Props) {
  const [loaded, setLoaded] = useState<{ copies: Share[][]; texts: Snapshot[] }>();
  const [pick, choose] = useState<string>();
  const [attempt, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  useEffect(() => {
    let active = true;
    setLoaded(undefined);
    // Pictures are not shown here, so tell the server they are not needed.
    Promise.all(copies.map((group) =>
      rpc<Snapshot>(uid, 'open', { id: group[0].id, known: group.map(({ id }) => id) }))).then(
      (texts) => { if (active) setLoaded({ copies, texts }); },
      (e) => { if (active) fail(explain(e)); });
    return () => { active = false; };
  }, [uid, copies, attempt]);

  // Never pair one list of copies with the texts of another.
  const texts = loaded?.copies === copies ? loaded.texts : undefined;
  if (!texts) return error ? (
    <div className="notice is-error" role="alert">
      <span className="notice-text">{error}</span>
      <div className="notice-actions">
        <button className="btn" onClick={() => { fail(''); reload((n) => n + 1); }}>Retry</button>
      </div>
    </div>
  ) : <p role="status">Opening the copies…</p>;

  // By text, not position: the list can change after a failed attempt.
  const main = Math.max(texts.findIndex((text) => text.doc === pick), 0);
  const chosen = texts[main];
  const same = texts.every((text) => documentText(text.lines) === documentText(chosen.lines));
  // One place per person, with the lower access. The server applies the same rule.
  const people = new Map<string, Pick<Person, 'role' | 'state'>>();
  for (const person of texts.flatMap((text) => text.people ?? [])) {
    if (person.me || !person.name) continue;
    const before = people.get(person.name);
    people.set(person.name, {
      role: before?.role === 'read' ? 'read' : person.role,
      state: before?.state === 'accepted' ? 'accepted' : person.state
    });
  }

  async function combine() {
    if (!texts || busy) return;
    setBusy(true);
    fail('');
    try {
      await rpc(uid, 'combine', {
        document: chosen.doc, revision: chosen.revision, source,
        others: Object.fromEntries(texts.filter((text) => text !== chosen).map((text) => [text.doc, text.revision]))
      });
      done(chosen.doc!);
    } catch (e) {
      // Always review the latest text again. The request may even have succeeded.
      fail(explain(e));
      setBusy(false);
      recheck();
    }
  }

  return (
    <div className="cn-combine">
      {error && <p className="notice is-error" role="alert">{error}</p>}
      <p>
        {same ? 'These copies have the same text.' : 'These copies are different. Choose the one everyone will use.'}{' '}
        The others are kept as earlier copies that can only be read.
      </p>
      <fieldset disabled={busy}>
        <legend className="section-label">Main copy</legend>
        {copies.map((group, index) => {
          const { lines } = texts[index];
          // Text entries are lines the main copy does not have.
          const patch = index === main ? undefined : planDocument(chosen.lines, documentText(lines)).patch;
          const extra = patch?.filter((entry) => typeof entry === 'string').length ?? 0;
          return (
            <div key={texts[index].doc} className="cn-copy">
              <label className="cn-pick">
                <input type="radio" name="main-copy" checked={index === main} onChange={() => choose(texts[index].doc)} />
                Copy with {names(group)}
              </label>
              <p>{index === main ? 'Everyone will use this text.' : extra
                ? `${extra} ${extra === 1 ? 'line is' : 'lines are'} different from the main copy.`
                : 'Has nothing the main copy is missing.'}</p>
              <details open={!same}>
                <summary>Read this copy</summary>
                <div className="cn-text">
                  {lines.map((line, at) => typeof patch?.[at] === 'string'
                    ? <mark key={line.id}>{line.body || ' '}</mark>
                    : <div key={line.id}>{line.body || ' '}</div>)}
                </div>
              </details>
            </div>
          );
        })}
      </fieldset>
      <h3 className="section-label">Who will be on it</h3>
      <ul>
        {[...people].map(([name, { role, state }]) => (
          <li key={name}>
            <bdi>@{name}</bdi> · {roleLabel(role)}{state === 'pending' && ' · Awaiting reply'}
          </li>
        ))}
      </ul>
      <p>
        They will all see the main copy and who last changed each line. Usernames and pictures of guests
        appear to other guests after they have been told.
      </p>
      <footer className="dialog-actions">
        <button type="button" className="btn btn-lg" disabled={busy} onClick={cancel}>Cancel</button>
        <button type="button" className="btn btn-lg btn-primary" disabled={busy} onClick={() => void combine()}>
          {busy ? 'Combining…' : 'Combine copies'}
        </button>
      </footer>
    </div>
  );
}
