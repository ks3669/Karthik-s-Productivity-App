import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { getActiveUserScopeId } from '../storage/scope';
import { explain, mergeSnapshot, rpc, type Inbox, type Share, type Snapshot } from './api';
import { documentText, hasChanges, mergeDraft, planDocument, wholeText } from './document';
import { removeSharedNoteCache, upsertSharedNoteBodyCache } from './sharedSearchCache';

type Session = {
  /** The newest text from the server. */
  doc?: Snapshot;
  /** What is in the field, once somebody has typed there. */
  draft?: string;
  /** The text the draft was written on, as long as `doc` is another one. */
  start?: string;
  conflict?: boolean;
};
type Reply = (Snapshot & { saved?: boolean }) | { unchanged: true };
/** A text on its way to the server: what was saved before, what was in the field, and what should be saved. */
type Sent = { revision: number; before: string; field: string; text: string };

/** The draft together with what others have saved. Null when both changed the same words. */
function join({ doc, draft, start }: Session) {
  const saved = documentText(doc?.lines ?? []);
  if (draft === undefined) return saved;
  return start === undefined ? wholeText(draft) : mergeDraft(start, wholeText(draft), saved);
}

function isSaved(session: Session) {
  const { doc, draft, start } = session;
  return draft === undefined || (doc ? join(session) === documentText(doc.lines) : draft === start);
}

/** Keep one in-memory draft and one pending request per open note. */
export function useSharedDraft(uid: string, opened: Share, onEnded?: () => void) {
  // An owner reaches the text through any person on it, so this can change.
  const [share, follow] = useState(opened);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connection, warn] = useState('');
  const [session, setSession] = useState<Session>({});
  // The timer and pending requests must see keystrokes made after they started.
  const current = useRef(session);
  const composing = useRef(false);
  const onItsWay = useRef<'look' | 'save' | undefined>(undefined);
  const sent = useRef<Sent[]>([]);
  const nextTry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const closing = useRef(false);
  const sequence = useRef(0);
  const lastChange = useRef(Date.now());
  // An answer can take a while, and the notes of the page may be others by then.
  const whenEnded = useRef(onEnded);
  useLayoutEffect(() => {
    whenEnded.current = onEnded;
  }, [onEnded]);
  const { doc } = session;
  const canEdit = !!doc && (share.owner || doc.access === 'write');
  const edit = canEdit && editing;
  const dirty = !isSaved(session);

  function update(next: Session) {
    current.current = next;
    setSession(next);
  }

  // The person this copy was opened through may be gone while others remain.
  async function findAnotherWay() {
    const doc = current.current.doc?.doc ?? share.doc;
    if (!share.owner || !doc) return undefined;
    const { items, notices } = await rpc<Inbox>(uid, 'inbox', { notices: true }).catch((): Inbox => ({ items: [] }));
    if (notices?.some((notice) => notice.doc === doc && !notice.others)) return 'ended';
    const others = items.filter((item) => item.owner && item.doc === doc && item.id !== share.id);
    return others.find((item) => item.state === 'accepted') ?? others[0];
  }

  /** What the server does not have yet, if it can be sent. */
  function unsent() {
    const { doc, draft, conflict } = current.current;
    if (!doc || draft === undefined || conflict || !(share.owner || doc.access === 'write')) return undefined;
    const before = documentText(doc.lines), text = join(current.current);
    if (text === null || text === before) return undefined;
    const { patch } = planDocument(doc.lines, text);
    return patch && { patch, sent: { revision: doc.revision, before, field: draft, text } };
  }

  /** Brings a text from the server and the words in the field together. */
  function take(next: Snapshot) {
    const { doc, draft, start, conflict } = current.current;
    const before = documentText(doc?.lines ?? []), remote = documentText(next.lines);
    const field = draft ?? start ?? before;
    // The answer to a save can get lost. What I sent did arrive when all of its changes are in this text.
    const arrived = sent.current.filter((one) => hasChanges(one.before, one.text, remote));
    const last = arrived.find((one) => one.text === remote) ?? arrived.at(-1);
    sent.current = sent.current.filter((one) => one.revision >= next.revision);
    const from = wholeText(last?.field ?? start ?? before), text = wholeText(field);
    // Two different versions wait for the answer of the person. Two equal ones need no question.
    const joined = conflict && text !== remote ? null : mergeDraft(from, text, remote);
    // Drawn at once: a letter typed into the old text would look as if I had deleted what is new in it.
    flushSync(() => {
      if (joined === null) update({ doc: next, draft: field, conflict: true });
      // A new text in the field would break off the word that the keyboard is still putting together.
      else if (composing.current && joined !== field) update({ doc: next, draft: field, start: from });
      else update({ doc: next, draft: joined === remote ? undefined : joined });
    });
  }

  /** Shows what others saved while the keyboard was still putting a word together. A save on its way does this too. */
  function settle() {
    const { doc, start } = current.current;
    if (doc && start !== undefined && !composing.current && onItsWay.current !== 'save') take(doc);
  }

  function applyReply(doc: Snapshot | undefined, reply: Reply): boolean {
    warn('');
    if ('unchanged' in reply) {
      settle();
      return false;
    }
    const news = mergeSnapshot(doc, reply);
    lastChange.current = Date.now();
    take(news);
    if (news.state === 'accepted') {
      void upsertSharedNoteBodyCache(uid, { ...share, state: news.state, access: news.access }, documentText(news.lines));
    } else {
      void removeSharedNoteCache(uid, share.id);
    }
    if (closing.current && isSaved(current.current)) setEditing(false);
    if (!unsent()) {
      closing.current = false;
      return false;
    }
    // Somebody else was faster, "Done" waits for it, or nobody is here for the next turn.
    return !reply.saved || closing.current || document.hidden || !document.hasFocus();
  }

  async function handleFailure(error: unknown, ticket: number) {
    // While nobody is looking there is nobody to tell. Coming back sends it again.
    if (ticket !== sequence.current || document.hidden) return;
    let msg = explain(error);
    if (/no longer available/i.test(msg)) {
      const other = await findAnotherWay();
      if (ticket !== sequence.current) return;
      // Same text and revision, so the draft simply continues.
      if (other && other !== 'ended') return follow(other);
      void removeSharedNoteCache(uid, share.id);
      if (other) {
        if (current.current.draft === undefined) return whenEnded.current?.();
        msg = 'Nobody else is on this note any more, so it is a normal note again. Copy your draft, then go back.';
      }
    }
    warn(msg);
    // Revalidate access with a fresh snapshot before allowing any further save.
    closing.current = false;
    const { doc: last, draft, start = documentText(last?.lines ?? []), conflict } = current.current;
    update(draft === undefined ? {} : { draft, start, conflict });
  }

  async function sync(tries = 0) {
    // One save at a time. A look makes room for it, and comes only while somebody is looking.
    if (onItsWay.current === 'save') return;
    clearTimeout(nextTry.current);
    const next = unsent();
    if (!next && (onItsWay.current || document.hidden)) return setBusy(false);
    const { doc } = current.current;
    const ticket = ++sequence.current;
    let isUrgent = false;
    onItsWay.current = next ? 'save' : 'look';
    if (next) {
      setBusy(true);
      sent.current.push(next.sent);
    }
    try {
      const reply = await rpc<Reply>(uid, next ? 'document' : 'open', {
        id: share.id, revision: doc?.revision, lines: next?.patch,
        // Whose picture is already here. Someone unnamed may get one later.
        known: doc ? doc.people?.filter((person) => person.name).map((person) => person.key) : [],
      }, { keepalive: !!next });
      if (ticket !== sequence.current) return;
      isUrgent = applyReply(doc, reply);
    } catch (error) {
      await handleFailure(error, ticket);
    } finally {
      if (ticket === sequence.current) {
        onItsWay.current = undefined;
        if (!isUrgent || tries > 5) setBusy(false);
        else if (!tries || document.hidden) void sync(tries + 1);
        // Others who write now are trying again as well, so not all in the same moment.
        else nextTry.current = setTimeout(() => void sync(tries + 1), Math.random() * Math.min(2000, 150 * 2 ** tries));
      }
    }
  }

  // An edit changes the current draft, but must not restart polling or the retry timer.
  const poll = useEffectEvent(() => void sync());
  const hasPendingEdit = useEffectEvent(() => !!unsent());
  const cancelRequest = () => {
    sequence.current++;
    onItsWay.current = undefined;
  };
  useEffect(() => {
    poll();
    let lastPoll = Date.now();
    let timer: ReturnType<typeof setInterval> | undefined;
    let windowFocused =
      typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const isPaused = () => document.hidden || !windowFocused;

    const startPolling = () => {
      if (timer || isPaused()) return;
      timer = setInterval(() => {
        const now = Date.now();
        const { doc, draft } = current.current;
        const isWaiting = doc ? hasPendingEdit() : draft !== undefined;
        if (isPaused() || (!isWaiting && now - lastChange.current > 60000 && now - lastPoll < 30000)) return;
        lastPoll = now;
        poll();
      }, 6000);
    };
    const stopPolling = () => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    const sendNow = () => {
      if (hasPendingEdit()) poll();
    };
    const resume = () => {
      if (isPaused()) {
        stopPolling();
        sendNow();
        return;
      }
      lastPoll = Date.now();
      poll();
      startPolling();
    };
    const onVisibility = () => {
      if (!document.hidden) {
        // A phone may have cut off what was on its way, and tells nobody. The server takes only one of the two.
        cancelRequest();
        setBusy(false);
      }
      resume();
    };
    const onBlur = () => {
      windowFocused = false;
      resume();
    };
    const onFocus = () => {
      windowFocused = true;
      resume();
    };
    startPolling();
    document.addEventListener('visibilitychange', onVisibility);
    // At `pagehide` it can be too late: when the page is loaded again, Chrome sometimes drops what starts only then.
    window.addEventListener('beforeunload', sendNow);
    window.addEventListener('pagehide', sendNow);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelRequest();
      clearTimeout(nextTry.current);
      stopPolling();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', sendNow);
      window.removeEventListener('pagehide', sendNow);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [uid, share.id]);

  useEffect(() => {
    if (!dirty && !busy) return;
    function guard(event: Event) {
      if (busy || !window.confirm('Discard your unsaved edits?')) event.preventDefault();
    }
    window.addEventListener('playground:leave-shared-note', guard);
    function preventLoss(event: BeforeUnloadEvent) {
      // After signing out nobody is here any more who could save these words.
      if (uid !== getActiveUserScopeId()) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', preventLoss);
    return () => {
      window.removeEventListener('playground:leave-shared-note', guard);
      window.removeEventListener('beforeunload', preventLoss);
    };
  }, [dirty, busy, uid]);

  function toggleEditing() {
    lastChange.current = Date.now();
    closing.current = edit && dirty;
    if (closing.current) void sync();
    else setEditing(!editing);
  }

  function change(text: string) {
    lastChange.current = Date.now();
    const now = current.current;
    update({ ...now, draft: text, conflict: now.conflict && text !== documentText(now.doc?.lines ?? []) });
  }

  function compose(active: boolean) {
    composing.current = active;
    // The last letters can come right after the end of a word.
    if (!active) setTimeout(settle);
  }

  function acceptNames() {
    rpc(uid, 'names', { id: share.id }).then(() => sync(), (error) => warn(explain(error)));
  }

  function chooseVersion(keepDraft: boolean) {
    if (!doc) return;
    if (!keepDraft) return update({ doc });
    // The saved text that was looked at, and what the draft says by now.
    update({ doc, draft: current.current.draft });
    void sync();
  }

  return {
    share, session, canEdit, edit, busy, dirty, connection,
    toggleEditing, change, compose, acceptNames, chooseVersion, retry: () => void sync()
  };
}
