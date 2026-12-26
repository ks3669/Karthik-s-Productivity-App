import { useEffect, useState } from 'react';
import { copyChanged, explain, names, roleLabel, rpc, type CopyGroup, type Person, type Snapshot } from './api';
import { documentText, planDocument } from './document';
import { More, Trouble } from './parts';

interface Props {
  uid: string;
  copies: CopyGroup[];
  source?: string;
  /** Called with the text everyone now shares. */
  done: (doc: string) => void;
  /** Looks up the copies again after a failure. */
  recheck: () => void;
  cancel: () => void;
}

type OpenCopy = Snapshot & { group: CopyGroup; doc: string };

async function openCopy(uid: string, group: CopyGroup): Promise<OpenCopy> {
  // Pictures are not shown here, so tell the server they are not needed.
  const snapshot = await rpc<Snapshot>(uid, 'open', { id: group[0].id, known: group.map(({ id }) => id) });
  if (!snapshot.doc) throw new Error(copyChanged);
  return { ...snapshot, doc: snapshot.doc, group };
}

/** The owner reviews separate copies of one note and turns them into one. */
export function Combine({ uid, copies, source, done, recheck, cancel }: Props) {
  const [loaded, setLoaded] = useState<{ copies: CopyGroup[]; texts: OpenCopy[] }>();
  const [pick, choose] = useState<string>();
  const [attempt, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  // Never pair one list of copies with the texts of another.
  const texts = loaded?.copies === copies ? loaded.texts : undefined;
  useEffect(() => {
    let active = true;
    setLoaded(undefined);
    Promise.all(copies.map((group) => openCopy(uid, group))).then(
      (texts) => { if (active) setLoaded({ copies, texts }); },
      (e) => { if (active) fail(explain(e)); });
    return () => { active = false; };
  }, [uid, copies, attempt]);

  if (!texts) return error
    ? <Trouble retry={() => { fail(''); reload((n) => n + 1); }}>{error}</Trouble>
    : <p role="status">Opening the copies…</p>;

  // By text, not position: the list can change after a failed attempt.
  const main = Math.max(texts.findIndex((text) => text.doc === pick), 0);
  const chosen = texts[main];
  if (!chosen) return null;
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

  async function combine(chosen: OpenCopy) {
    if (!texts || busy) return;
    setBusy(true);
    fail('');
    try {
      await rpc(uid, 'combine', {
        document: chosen.doc, revision: chosen.revision, source,
        others: Object.fromEntries(texts.filter((text) => text !== chosen).map((text) => [text.doc, text.revision]))
      });
      done(chosen.doc);
    } catch (e) {
      // Always review the latest text again. The request may even have succeeded.
      fail(explain(e));
      setBusy(false);
      recheck();
    }
  }

  return (
    <div className="cn-combine" aria-busy={busy}>
      {error && <Trouble>{error}</Trouble>}
      <p>
        {same ? 'These copies have the same text.' : 'These copies are different. Choose the one everyone will use.'}{' '}
        The others are kept as earlier copies that can only be read.
      </p>
      <fieldset disabled={busy}>
        <legend className="section-label">Main copy</legend>
        {texts.map(({ group, lines, doc }, index) => {
          // Text entries are lines the main copy does not have.
          const patch = index === main ? undefined : planDocument(chosen.lines, documentText(lines)).patch;
          const extra = patch?.filter((entry) => typeof entry === 'string').length ?? 0;
          return (
            <div key={doc} className="cn-copy">
              <label className="cn-pick">
                <input
                  type="radio"
                  className="cn-dot"
                  name="main-copy"
                  checked={index === main}
                  onChange={() => choose(doc)}
                />
                <span>
                  Copy with {names(group)}
                  <small>{index === main ? 'Everyone will use this text.' : extra
                    ? `${extra} ${extra === 1 ? 'line is' : 'lines are'} different from the main copy.`
                    : 'Has nothing the main copy is missing.'}</small>
                </span>
              </label>
              <More words="Read this copy" open={!same}>
                <div className="cn-text">
                  {lines.map((line, at) => typeof patch?.[at] === 'string'
                    ? <mark key={line.id}>{line.body || ' '}</mark>
                    : <div key={line.id}>{line.body || ' '}</div>)}
                </div>
              </More>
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
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={cancel}>Cancel</button>
        {/* Not switched off while it works: the keyboard would lose its place. A second press does nothing. */}
        <button type="button" className="btn btn-primary" onClick={() => void combine(chosen)}>
          {busy ? 'Combining…' : 'Combine copies'}
        </button>
      </footer>
    </div>
  );
}
