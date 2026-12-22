import type { ReactNode } from 'react';
import { Pin } from 'lucide-react';
import type { NoteItem } from '../../../domain/notes/types';
import { formatNoteUpdatedLabel, getNoteWordCount, summarizeNoteOneSentence } from '../utils/noteSummary';

interface NoteTrashPreviewProps {
  item: NoteItem;
  deletedAt?: ReactNode;
}

export function NoteTrashPreview({ item, deletedAt }: NoteTrashPreviewProps) {
  const words = getNoteWordCount(item.html);
  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        {item.pinned && (
          <Pin size={13} className="note-library-pin-badge shrink-0" aria-hidden="true" />
        )}
        <span className={deletedAt ? 'text-[1rem] font-bold break-words' : 'rem-preview-title'}>
          {item.title.trim() || 'Untitled Note'}
        </span>
        <span className="recycle-status-badge">
          {!deletedAt && <>{formatNoteUpdatedLabel(item.updatedAt)} &middot; </>}
          {words} {words === 1 ? 'word' : 'words'}
        </span>
      </div>
      <p className={deletedAt
        ? 'mt-1.5 mb-0 text-[0.84rem] italic opacity-80 leading-relaxed'
        : 'mt-2 mb-0 text-[0.85rem] italic opacity-80 leading-relaxed'}>
        {summarizeNoteOneSentence(item)}
      </p>
      {deletedAt && <div className="flex items-center gap-2 flex-wrap mt-2">{deletedAt}</div>}
    </>
  );
}
