import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ClipboardEvent, type ComponentType, type KeyboardEvent, type RefObject } from 'react';
import { FileText, X } from 'lucide-react';
import type { AppView } from '../../../core/theme/ThemeContext';
import { FindSign } from '../../../core/ui/FindSign';
import { useSay } from '../../../core/ui/useSay';
import { isSeveral, linesOf } from '../../../domain/reminders/pasted';
import type { ReadReminder } from '../../../domain/reminders/readReminder';
import type { ReminderItem } from '../../../domain/reminders/types';
import { homeLine, type HomeLine } from '../homeLine';
import './find.css';

/** With a finger the letters on the screen go away, or they would cover the line that says it was added. */
export const isTouched = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

/** What the line does with what is typed in it. */
export interface FindWays {
  /** The saved ones, to say when something that was found is due, and how full a day is. */
  reminders: readonly ReminderItem[];
  onNavigate: (view: AppView) => void;
  /**
   * Saves what was typed as a reminder and says so. `read` is what became of it when somebody pressed a day or a time.
   * False when that did not work.
   */
  onAdd: (words: string, read?: ReadReminder) => Promise<boolean>;
  /** The same for every line of a pasted list. */
  onAddMany: (lines: readonly string[]) => Promise<boolean>;
}

/** The keys that are for what falls open. */
export interface FindKeys {
  /** Enter, and the arrows up and down. */
  press: (event: Pick<KeyboardEvent, 'key' | 'repeat'>) => void;
}

/** What falls open below the line. It needs the whole search, so Home loads it only when somebody comes near. */
export interface FindRestProps extends FindWays {
  /** As it stands in the line, with all pasted lines. */
  query: string;
  line: HomeLine;
  field: RefObject<HTMLInputElement | null>;
  isOpen: boolean;
  /** Takes the keys, and gives back how to stop. */
  onKeys: (keys: FindKeys) => () => void;
  /** Whether it can find by meaning here. */
  onSmart: (isSmart: boolean) => void;
}

/** Words that stand in a line again already. Home and the list of today both have one, and each is told. */
const isBack = new WeakSet<object>();

interface FindBarProps extends FindWays {
  /** Null until it is there. */
  Rest: ComponentType<FindRestProps> | null;
  /** The keyboard, a finger or the mouse is here. */
  onNear?: () => void;
  /** Something is typed, and what fits is open. */
  onOpen?: (isOpen: boolean) => void;
  /** What stands in the empty line. The usual words say whether it finds by meaning. */
  placeholder?: string;
  className?: string;
  /** Words that were added and taken back. They stand in the line again, to change them or to try once more. */
  takenBack?: { words: string } | null;
  /** Holds what is typed while another page is open. */
  typed?: HomeLine;
}

/**
 * The white line: the one place to find something or to add it. It is there at once, so nobody has to wait to type.
 * Many pasted lines do not fit into one, so they stand in it as one thing that can be taken out again.
 */
export function FindBar({
  Rest, onNear, onOpen, placeholder, className = '', takenBack, typed, ...ways
}: FindBarProps) {
  const [own] = useState(homeLine);
  const line = typed ?? own;
  const { read, write, listen } = line;
  const query = useSyncExternalStore(listen, read);
  /** What fell open closes when the keyboard goes somewhere else. The words stay and open it again. */
  const [isOpen, setIsOpen] = useState(false);
  const [isSmart, setIsSmart] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const isList = useMemo(() => isSeveral(query), [query]);
  const isEmpty = query.trim() === '';

  const type = (next: string) => {
    write(next);
    setIsOpen(true);
    // It may have got lost on the way.
    if (!Rest) onNear?.();
  };
  const empty = () => {
    type('');
    field.current?.focus();
  };

  // Enter can come before the rest is there. Then it counts as soon as it is, unless something else was typed.
  const keys = useRef<FindKeys | null>(null);
  const waiting = useRef<string | null>(null);
  const [onKeys] = useState(() => (its: FindKeys) => {
    keys.current = its;
    if (waiting.current !== null && waiting.current === read()) its.press({ key: 'Enter', repeat: false });
    waiting.current = null;
    return () => {
      keys.current = null;
    };
  });

  useEffect(() => {
    if (!takenBack || !field.current || isBack.has(takenBack)) return;
    isBack.add(takenBack);
    // Whoever is writing the next one already is not disturbed.
    if (read().trim()) return;
    write(takenBack.words);
    // On a phone that would open the keyboard.
    if (!isTouched()) field.current.focus();
  }, [takenBack, read, write]);

  const isShown = isOpen && !isEmpty;
  useEffect(() => onOpen?.(isShown), [onOpen, isShown]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      if (isEmpty) field.current?.blur();
      else empty();
    }
    if (event.target !== field.current || isEmpty) return;
    if (isList && (event.key === 'Backspace' || event.key === 'Delete')) return empty();
    if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    if (keys.current) keys.current.press(event);
    else if (event.key === 'Enter') waiting.current = query;
  };

  /** A line would lose the ends of the pasted lines, and make one long word of them. */
  const onPaste = (event: ClipboardEvent) => {
    const pasted = event.clipboardData.getData('text');
    if (!isSeveral(pasted) && !isList) return;
    event.preventDefault();
    const text = pasted.replace(/\r\n?/g, '\n');
    type(isEmpty ? text : `${query.trimEnd()}\n${text}`);
  };

  return (
    <div
      className={`home-search ${className}`}
      role="search"
      aria-label="Home search"
      onKeyDown={onKeyDown}
      onPointerEnter={onNear}
      onFocus={() => {
        onNear?.();
        setIsOpen(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}
    >
      <div className="pill">
        <FindSign size={18} aria-hidden="true" />
        {isList && <PastedList text={query} onRemove={empty} />}
        <input
          ref={field}
          type="text"
          role="searchbox"
          autoComplete="off"
          enterKeyHint="go"
          value={isList ? '' : query}
          readOnly={isList}
          onChange={(event) => type(event.target.value)}
          onPaste={onPaste}
          placeholder={isList ? undefined : placeholder ?? (isSmart ? 'Find by meaning, or add anything' : 'Find or add anything')}
          aria-label={`${isSmart ? 'Smart search across' : 'Search'} notes and reminders, or add one`}
          className="universal-search-input"
        />
        {!isEmpty && !isList && (
          <button type="button" className="icon-btn" aria-label="Clear search" title="Clear search" onClick={empty}>
            <X size={17} aria-hidden="true" />
          </button>
        )}
        {Rest ? (
          <Rest {...ways} {...{ query, line, field, isOpen, onKeys }} onSmart={setIsSmart} />
        ) : (
          <Waits isWaiting={isShown} />
        )}
      </div>
    </div>
  );
}

/** Pasted lines, in the place of the words. */
function PastedList({ text, onRemove }: { text: string; onRemove: () => void }) {
  const count = useMemo(() => linesOf(text).length, [text]);
  const id = useId();
  return (
    <span className="find-list">
      <FileText size={16} aria-hidden="true" />
      <span id={id}>{count.toLocaleString('en-US')} lines</span>
      <button type="button" aria-label="Take the pasted lines out" title="Take them out" aria-describedby={id} onClick={onRemove}>
        <X size={14} aria-hidden="true" />
      </button>
    </span>
  );
}

/** On a slow connection what fits comes a moment later. After a while that is said, or it would look broken. */
function Waits({ isWaiting }: { isWaiting: boolean }) {
  const say = useSay();
  useEffect(() => {
    if (!isWaiting) return;
    const timer = window.setTimeout(() => say('Search is still loading. Your words stay here'), 4000);
    return () => window.clearTimeout(timer);
  }, [isWaiting, say]);
  return null;
}
