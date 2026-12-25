import { ChevronsDownUp, ChevronsUpDown, Pin, PinOff, Trash2 } from 'lucide-react';
import { ExportChoices } from '../../../core/export/ExportChoices';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import type { NoteItem } from '../../../domain/notes/types';
import { noteName } from '../utils/noteSummary';
import { BinItem, type Bin } from './BinItem';

interface NoteMenuProps {
  note: NoteItem;
  /** Only a list with steps inside its steps can be folded. */
  canFold: boolean;
  isFolded: boolean;
  onFold: () => void;
  onPin: () => void;
  onDelete: () => void;
  bin: Bin;
}

/** What can be done with an open note, besides writing in it. */
export function NoteMenu({ note, canFold, isFolded, onFold, onPin, onDelete, bin }: NoteMenuProps) {
  const title = noteName(note);
  return (
    <MoreMenu label="More">
      {(close) => {
        const pick = (run: () => void) => () => {
          close();
          run();
        };
        return (
          <>
            <button type="button" className="menu-item" onClick={pick(onPin)}>
              {note.pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
              <span>{note.pinned ? 'Unpin' : 'Pin to top'}</span>
            </button>
            {canFold && (
              <button type="button" className="menu-item" onClick={pick(onFold)}>
                {isFolded ? <ChevronsUpDown size={16} aria-hidden="true" /> : <ChevronsDownUp size={16} aria-hidden="true" />}
                <span>{isFolded ? 'Show all levels' : 'Show first level only'}</span>
              </button>
            )}
            <div className="menu-line" />
            <ExportChoices label="Download this note" scope="note-single" note={{ id: note.id, title }} onDone={close} />
            <div className="menu-line" />
            <button
              type="button"
              className="menu-item"
              aria-label={`Delete note: ${title}`}
              onClick={pick(onDelete)}
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>Delete</span>
            </button>
            <div className="menu-line" />
            <BinItem bin={bin} close={close} />
          </>
        );
      }}
    </MoreMenu>
  );
}
