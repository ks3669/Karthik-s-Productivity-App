import { useContext, type ReactNode } from 'react';
import { Pin, PinOff, Trash2 } from 'lucide-react';
import { groupCopies, names, roleLabel } from '../../../core/contributions/api';
import { SharedAvatars, type useSharedLibrary } from '../../../core/contributions/sharedLibrary';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import { HighlightedText } from '../../../core/search/HighlightedText';
import type { NoteSearchHit } from '../../../core/search/searchEngine';
import { pressable } from '../../../core/ui/pressable';
import { RowActions } from '../../../core/ui/RowActions';
import type { NoteItem } from '../../../domain/notes/types';
import type { LibraryRow, SharedLibraryRow } from '../utils/libraryRows';
import {
  createdLabel,
  formatNoteUpdatedLabel,
  getNoteWordCount,
  noteExcerpt,
  noteName,
  wordsLabel
} from '../utils/noteSummary';

type Sharing = ReturnType<typeof useSharedLibrary>;

interface RowProps {
  id?: string;
  title: string;
  /** While searching: the words that were found in the title. */
  terms?: string[];
  isPinned?: boolean;
  /** A search or a link led to this one, so it is lit for a moment. */
  isFound?: boolean;
  onStopFound?: () => void;
  open: () => void;
  /** What belongs to the note, right behind its title. */
  info: ReactNode;
  children?: ReactNode;
}

/** One note in the list. A press anywhere on it opens the note, the keyboard reaches its title. */
function Row({ id, title, terms, isPinned, isFound, onStopFound, open, info, children }: RowProps) {
  return (
    <div
      role="listitem"
      tabIndex={-1}
      data-note-id={id}
      className={`row note-library-card${isFound ? ' just-found' : ''}`}
      onMouseMove={isFound ? onStopFound : undefined}
      onClick={open}
    >
      <div className="row-line hover-row">
        <div className="row-words">
          <span
            className="row-title note-library-title"
            {...pressable((event) => {
              event.stopPropagation();
              open();
            })}
          >
            <HighlightedText text={title} terms={terms} />
            {isPinned && <Pin size={13} className="note-library-pin" aria-label="Pinned" />}
          </span>
          <span className="row-info note-library-meta">{info}</span>
          {children}
        </div>
      </div>
    </div>
  );
}

/** Where the searched words are. It may take more than one line, so that they are always in sight. */
function Found({ hit }: { hit: NoteSearchHit }) {
  return (
    <p className="note-library-summary is-excerpt">
      <HighlightedText text={hit.excerpt} terms={hit.matchedTerms} />
    </p>
  );
}

/** A note that somebody else shared with this account. */
export function SharedRow({ row: { shares, found }, sharing }: { row: SharedLibraryRow; sharing: Sharing }) {
  const workspace = useContext(SharedWorkspace);
  const [item] = shares;
  return (
    <Row
      title={item.title}
      terms={found?.hit.matchedTerms}
      open={() => workspace?.openNote(item)}
      info={
        <>
          {sharing.library && <SharedAvatars items={shares} library={sharing.library} mine={sharing.mine} />}
          <span>
            Shared with <bdi>{names(shares)}</bdi> · {roleLabel(item.owner ? 'owner' : item.access)}
          </span>
        </>
      }
    >
      {found?.hit.excerpt && (
        <div className="note-line">
          <Found hit={found.hit} />
        </div>
      )}
    </Row>
  );
}

const read = new WeakMap<NoteItem, { excerpt: string; words: number }>();

/** What the list says about a note's text. Reading it takes a while, and every letter of a search draws the list again. */
function readOnce(note: NoteItem) {
  const known = read.get(note);
  if (known) return known;
  const now = { excerpt: noteExcerpt(note.html, note.title), words: getNoteWordCount(note.html) };
  read.set(note, now);
  return now;
}

interface OwnRowProps {
  note: NoteItem;
  row: LibraryRow;
  sharing: Sharing;
  /** Where the words of a search were found in this note. */
  hit?: NoteSearchHit;
  isFound: boolean;
  onStopFound?: () => void;
  onOpen: (id: string) => void;
  onCombine?: (id: string) => void;
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
}

/** A note of one's own, with the copies of it that are shared. */
export function OwnRow({
  note,
  row: { shares, found },
  sharing,
  hit: ownHit,
  isFound,
  onStopFound,
  onOpen,
  onCombine,
  onTogglePin,
  onDelete
}: OwnRowProps) {
  const workspace = useContext(SharedWorkspace);
  const copies = groupCopies(shares);
  const isShared = shares.length > 0;
  const hit = found?.hit ?? ownHit;
  const title = noteName(note);
  const { excerpt, words } = readOnce(note);

  // The version that has the words of the search. Without a search the shared one, if there is only one.
  const open = () => {
    const version = found ? found.share : copies.length === 1 ? shares[0] : undefined;
    if (version) workspace?.openNote(version);
    else onOpen(note.id);
  };
  const version = (label: string, run: () => void) => (
    <button
      key={label}
      type="button"
      className="tag library-version"
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
    >
      <span>{label}</span>
    </button>
  );

  return (
    <Row
      id={note.id}
      title={title}
      terms={hit?.matchedTerms}
      isPinned={note.pinned}
      isFound={isFound}
      onStopFound={onStopFound}
      open={open}
      info={
        <>
          <span className="row-when">
            <span className="sr-only">Changed </span>
            {formatNoteUpdatedLabel(note.updatedAt)}
          </span>
          {isShared && sharing.library && (
            <SharedAvatars items={shares} library={sharing.library} mine={sharing.mine} />
          )}
          {found && !found.share && <span>Found in your private original</span>}
          {copies.length === 1
            ? version('Private original', () => onOpen(note.id))
            : copies.map((group, index) =>
                version(`Open ${names(group)} · ${index + 1}`, () => workspace?.openNote(group[0]))
              )}
          {copies.length > 1 &&
            onCombine &&
            shares.every((share) => share.doc) &&
            version('Combine copies', () => onCombine(note.id))}
          <NoteActions note={note} isShared={isShared} onTogglePin={onTogglePin} onDelete={onDelete} />
          <span className="note-facts" title={isShared ? 'About your private original' : undefined}>
            {createdLabel(note.createdAt ?? note.updatedAt)} · {wordsLabel(words)}
          </span>
        </>
      }
    >
      <div className="note-line">
        {hit?.excerpt ? <Found hit={hit} /> : <p className="note-library-summary">{excerpt}</p>}
      </div>
    </Row>
  );
}

function NoteActions({ note, isShared, onTogglePin, onDelete }:
  Pick<OwnRowProps, 'note' | 'onTogglePin' | 'onDelete'> & { isShared: boolean }) {
  const title = noteName(note);
  return (
    <RowActions
      label={`More for: ${title}`}
      actions={[
        {
          id: 'pin',
          icon: note.pinned ? PinOff : Pin,
          label: note.pinned ? 'Unpin' : 'Pin to top',
          name: `${note.pinned ? 'Unpin' : 'Pin'} note: ${title}`,
          run: () => onTogglePin(note.id)
        },
        {
          icon: Trash2,
          label: isShared ? 'Delete private original' : 'Delete',
          name: `Delete ${isShared ? 'private original' : 'note'}: ${title}`,
          run: () => onDelete(note.id),
          danger: true
        }
      ]}
    />
  );
}
