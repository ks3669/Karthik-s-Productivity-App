import { Clock, Pin, RotateCcw, Trash2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { TrashNotice } from '../../../core/storage/trashSync';
import { ThemeToggle } from '../../../core/theme/ThemeToggle';
import { BackButton } from '../../../core/ui/BackButton';
import { TrashNoticeBanner } from '../../../core/ui/TrashNoticeBanner';
import type { TrashedNoteItem } from '../../../domain/notes/types';
import { getNoteWordCount, summarizeNoteOneSentence } from '../utils/noteSummary';

interface NotesRecycleBinPanelProps {
  items: TrashedNoteItem[];
  pendingIds?: Set<string>;
  notice?: TrashNotice | null;
  onDismissNotice?: () => void;
  onRestore: (id: string) => void;
  onDeletePermanently: (id: string, forcePurge?: boolean) => void;
  onBackToNotes: () => void;
}

function formatDeletedAt(timestamp: number): string {
  const dt = new Date(timestamp);
  const datePart = dt.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  const timePart = dt.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  });
  return `Deleted ${datePart} at ${timePart}`;
}

export function NotesRecycleBinPanel({
  items,
  pendingIds,
  notice = null,
  onDismissNotice,
  onRestore,
  onDeletePermanently,
  onBackToNotes
}: NotesRecycleBinPanelProps) {
  return (
    <m.div
      key="notes-recycle-bin-focus"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      className="service-shell notes-shell max-w-[820px]"
      aria-label="Notes Recycle Bin"
    >
      <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
        <div className="flex items-center gap-3">
          <BackButton label="Back to Notes" onClick={onBackToNotes} />
          <h1 className="service-heading text-[1.45rem] font-bold text-white tracking-tight inline-flex items-center gap-2">
            <Trash2 size={20} className="text-[#f87171]" aria-hidden="true" />
            <span>Recycle Bin</span>
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="service-stat-pill">
            {items.length} {items.length === 1 ? 'note' : 'notes'}
          </span>
          <ThemeToggle service="notes" />
        </div>
      </div>

      <TrashNoticeBanner
        notice={notice}
        pending={Boolean(notice && pendingIds?.has(notice.itemId))}
        onDismiss={() => onDismissNotice?.()}
        onForceDelete={(id) => onDeletePermanently(id, true)}
      />

      {items.length === 0 ? (
        <div className="notes-library-empty">
          Your Recycle Bin is empty. Deleted notes will wait safely here with all their
          formatting, outlines, and pin status intact.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <AnimatePresence initial={false}>
            {items.map((item) => {
              const titleText = item.title.trim() || 'Untitled Note';
              const summary = summarizeNoteOneSentence(item);
              const words = getNoteWordCount(item.html);

              return (
                <m.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ duration: 0.15 }}
                  className="recycle-item"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {item.pinned && (
                        <Pin size={13} className="note-library-pin-badge shrink-0" aria-hidden="true" />
                      )}
                      <span className="text-[1rem] font-bold break-words">{titleText}</span>
                      <span className="recycle-status-badge">
                        {words} {words === 1 ? 'word' : 'words'}
                      </span>
                    </div>

                    <p className="mt-1.5 mb-0 text-[0.84rem] italic opacity-80 leading-relaxed">
                      {summary}
                    </p>

                    <div className="flex items-center gap-2 flex-wrap mt-2">
                      <span className="recycle-deleted-meta">
                        <Clock size={11} aria-hidden="true" />
                        <span>{formatDeletedAt(item.deletedAt)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={Boolean(pendingIds?.has(item.id))}
                      onClick={() => onRestore(item.id)}
                      className="rem-restore-btn disabled:opacity-60"
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>Put it back</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(pendingIds?.has(item.id))}
                      onClick={() => onDeletePermanently(item.id)}
                      className="rem-danger-btn rem-danger-btn-sm disabled:opacity-60"
                    >
                      {pendingIds?.has(item.id) ? 'Deleting…' : 'Delete Permanently'}
                    </button>
                  </div>
                </m.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </m.div>
  );
}
