import { useContext, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import { setPendingHighlightTarget, startNote } from '../../../core/bridge/playgroundBridge';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import { SMART_SEARCH_SIZE, SmartSearchStatus } from '../../../core/search/SmartSearchStatus';
import type { SmartSearchPhase } from '../../../core/search/smartSearchPhase';
import { useWorkspaceSearch } from '../../../core/search/useWorkspaceSearch';
import type { AppView } from '../../../core/theme/ThemeContext';
import { Ai, Stars } from '../../../core/ui/Ai';
import { useSay } from '../../../core/ui/useSay';
import type { ReminderItem } from '../../../domain/reminders/types';
import { foundLines, needsDone, type FoundLine } from '../foundLines';
import { homeLine, type HomeLine } from '../homeLine';
import { FoundButton, FoundPanel } from './FoundPanel';

/** With a finger the letters on the screen go away, or they would cover the line that says it was added. */
const isTouched = () => window.matchMedia?.('(pointer: coarse)').matches;

interface UniversalSearchBarProps {
  /** The saved ones, to say when something that was found is due. */
  reminders: readonly ReminderItem[];
  onNavigate: (view: AppView) => void;
  /** Saves what was typed as a reminder and says so. False when that did not work. */
  onAdd: (words: string) => Promise<boolean>;
  /** Words that were added and taken back. They stand in the line again, to change them or to try once more. */
  takenBack?: { words: string } | null;
  /** Holds what is typed while another page is open. */
  typed?: HomeLine;
}

/** The white line on Home: the one place to find something or to add it. What fits falls open below. */
export function UniversalSearchBar({ reminders: saved, onNavigate, onAdd, takenBack, typed }: UniversalSearchBarProps) {
  const [own] = useState(homeLine);
  const { read, write: setQuery, listen } = typed ?? own;
  const query = useSyncExternalStore(listen, read);
  /** The panel closes when the keyboard goes somewhere else. The words stay and open it again. */
  const [open, setOpen] = useState(false);
  /** The line that was chosen with the arrow keys or the mouse. Enter runs it, or else the first one. */
  const [picked, setPicked] = useState<string | null>(null);
  const answered = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const sharedWorkspace = useContext(SharedWorkspace);
  const say = useSay();
  const results = useWorkspaceSearch(query, 5);
  const words = query.trim();
  const { first, reminders, notes, offers } = foundLines(words, results, new Date(), saved);
  const lines = [...(first ? [first] : []), ...reminders, ...notes, ...offers];
  const nothingFound = lines.every(({ kind }) => kind === 'add' || kind === 'write');
  // Matching by meaning is opt-in, so only promise it once this device can do it.
  const smart = results.searchMode === 'hybrid';

  // Other words mean other lines, so the arrow keys start at the top again. Results that come in
  // later move the lines, but never the choice.
  useEffect(() => setPicked(null), [words]);
  const current = Math.max(0, lines.findIndex((line) => line.id === picked));
  const chosen = lines[current];

  const type = (next: string) => {
    setQuery(next);
    setOpen(true);
    answered.current = false;
  };

  useEffect(() => {
    // Whoever is writing the next one already is not disturbed.
    if (!takenBack || !field.current || field.current.value.trim()) return;
    setQuery(takenBack.words);
    answered.current = false;
    // On a phone that would open the keyboard.
    if (!isTouched()) field.current.focus();
  }, [takenBack, setQuery]);

  const empty = () => {
    type('');
    field.current?.focus();
  };

  const openHit = (line: FoundLine) => {
    const id = line.id.slice(line.kind.length + 1);
    setQuery('');
    if (line.kind === 'reminder') {
      setPendingHighlightTarget('reminder', id);
      onNavigate('reminder');
      return;
    }
    const share = results.sharedById.get(id);
    if (share && sharedWorkspace) return sharedWorkspace.openNote(share);
    const isOriginal = results.notes.find((note) => note.id === id)?.privateOriginal;
    if (isOriginal && sharedWorkspace?.openOriginal) return sharedWorkspace.openOriginal(id);
    setPendingHighlightTarget('notes', id);
    onNavigate('notes');
  };

  /** What was used leaves the line, wherever somebody is by now. What was typed on meanwhile is the beginning of the next one. */
  const takeOut = () => {
    const there = read();
    const isAll = there.trim() === words;
    if (isAll) setQuery('');
    else if (there.startsWith(query)) setQuery(there.slice(query.length).trimStart());
    return isAll;
  };

  /** The note opens on its page, ready to write in. */
  const startWriting = async () => {
    if (await startNote(words).then(Boolean, () => false)) {
      takeOut();
      // Somebody who went to another page meanwhile is not called back.
      if (field.current) onNavigate('notes');
      return;
    }
    answered.current = false;
    say('That was not saved. Your words are still here');
  };

  /** A double press, or Enter held down, does it once. What was typed stays when it could not be saved. */
  const run = async (line: FoundLine) => {
    if (answered.current) return;
    answered.current = true;
    if (line.kind === 'write') return startWriting();
    if (line.kind !== 'add') return openHit(line);
    if ((await onAdd(words)) && takeOut()) {
      if (isTouched()) field.current?.blur();
      return;
    }
    answered.current = false;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      if (words) empty();
      else field.current?.blur();
    }
    if (event.target !== field.current || !chosen) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) void run(chosen);
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + lines.length) % lines.length;
    const line = lines[next];
    if (!line) return;
    setPicked(line.id);
    event.currentTarget.querySelectorAll('.hit')[next]?.scrollIntoView?.({ block: 'nearest' });
  };

  const drawLine = (line: FoundLine) => (
    <FoundButton
      key={line.id}
      line={line}
      isActive={line === chosen}
      onPick={() => setPicked(line.id)}
      onRun={() => void run(line)}
    />
  );

  return (
    <div
      className="home-search"
      role="search"
      aria-label="Home search"
      onKeyDown={onKeyDown}
      onFocus={() => setOpen(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <div className="pill">
        <Search size={18} aria-hidden="true" />
        <input
          ref={field}
          type="text"
          role="searchbox"
          autoComplete="off"
          enterKeyHint="go"
          value={query}
          onChange={(event) => type(event.target.value)}
          placeholder={smart ? 'Find by meaning, or add anything' : 'Find or add anything'}
          aria-label={`${smart ? 'Smart search across' : 'Search'} notes and reminders, or add one`}
          className="universal-search-input"
        />
        {words ? (
          <button
            type="button"
            className="icon-btn"
            aria-label="Clear search"
            title="Clear search"
            onClick={empty}
          >
            <X size={17} aria-hidden="true" />
          </button>
        ) : (
          <SmartHint phase={results.phase} smart={smart} onEnable={results.enableSmartSearch} />
        )}
        <FoundPanel open={open && words !== ''} words={words}>
          {nothingFound && (
            <p className="found-nothing">
              {results.phase.kind === 'looking' ? 'Nothing yet for' : 'No matching notes or reminders for'}{' '}
              &ldquo;{words}&rdquo;.
            </p>
          )}
          {first && (first.kind === 'add' ? drawLine(first) : (
            // Its picture is only for the eyes, so somebody who hears the page is told what it is.
            <div role="group" aria-label={first.kind === 'note' ? 'Note' : 'Reminder'}>
              {drawLine(first)}
            </div>
          ))}
          <div role="group" aria-label={`Reminders (${reminders.length})`} className="universal-search-group">
            {reminders.map(drawLine)}
          </div>
          <div role="group" aria-label={`Notes (${notes.length})`} className="universal-search-group">
            {notes.map(drawLine)}
          </div>
          {offers.map(drawLine)}
          {words.length >= 3 && (
            <SmartSearchStatus
              phase={results.phase} onEnable={results.enableSmartSearch} onDecline={results.declineSmartSearch}
            />
          )}
        </FoundPanel>
      </div>
      {/* Tells a screen reader which line Enter would run while the arrow keys move. */}
      <span className="sr-only" role="status">
        {open && words && chosen && [chosen.title, needsDone(chosen) && 'Done', chosen.side].filter(Boolean).join(', ')}
      </span>
    </div>
  );
}

/** At the end of the empty line: how well it can search, or the offer to make it better. Not on phones. */
function SmartHint({ phase, smart, onEnable }: { phase: SmartSearchPhase; smart: boolean; onEnable: () => void }) {
  if (phase.kind === 'off' || phase.kind === 'unfinished' || phase.kind === 'error') {
    return (
      <button
        type="button"
        className="ai universal-search-hint"
        title={phase.kind === 'error' ? undefined : `Find notes by meaning, privately on this device (${SMART_SEARCH_SIZE})`}
        onClick={onEnable}
      >
        <Stars />
        <span>{phase.kind === 'error' ? 'Retry smart search' : 'Turn on smart search'}</span>
      </button>
    );
  }
  // Said only when it is known, so that nothing changes under the eyes while the page opens.
  if (phase.kind === 'checking') return null;
  return (
    <span className="universal-search-hint">
      {phase.kind === 'downloading' ? (
        `Downloading ${phase.percent}%`
      ) : phase.kind === 'starting' ? (
        'Starting…'
      ) : smart ? (
        <Ai>Smart search</Ai>
      ) : (
        'Keyword search'
      )}
    </span>
  );
}
