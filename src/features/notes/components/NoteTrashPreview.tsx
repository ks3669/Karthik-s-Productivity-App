import type { ReactNode } from 'react';
import type { NoteItem } from '../../../domain/notes/types';
import { changedLabel, getNoteWordCount, noteExcerpt } from '../utils/noteSummary';

interface NoteTrashPreviewProps {
  item: NoteItem;
  deletedAt?: ReactNode;
}

/** A note as it is shown before it is deleted and in the Recycle Bin: words only, no buttons. */
export function NoteTrashPreview({ item, deletedAt }: NoteTrashPreviewProps) {
  const words = getNoteWordCount(item.html);
  return (
    <>
      <div className="trash-title">{item.title.trim() || 'Untitled Note'}</div>
      <div className="trash-meta">{noteExcerpt(item.html, item.title)}</div>
      <div className="trash-meta">
        {deletedAt ?? <span>{changedLabel(item.updatedAt)}</span>}
        <span>
          {words} {words === 1 ? 'word' : 'words'}
        </span>
      </div>
    </>
  );
}
