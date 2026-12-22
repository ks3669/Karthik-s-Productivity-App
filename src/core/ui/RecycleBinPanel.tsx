import type { ReactNode } from 'react';
import { Clock, RotateCcw, Trash2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { TrashNotice } from '../storage/trashSync';
import { BackButton } from './BackButton';
import { TrashNoticeBanner } from './TrashNoticeBanner';
import { ThemeToggle } from '../theme/ThemeToggle';

interface DeletedItem {
  id: string;
  deletedAt: number;
}

interface RecycleBinPanelProps<T extends DeletedItem> {
  service: 'notes' | 'reminder';
  items: T[];
  renderPreview: (item: T, deletedAt: ReactNode) => ReactNode;
  pendingIds?: Set<string>;
  notice?: TrashNotice | null;
  onDismissNotice?: () => void;
  onRestore: (id: string) => void;
  onDeletePermanently: (id: string, forcePurge?: boolean) => void;
  onBack: () => void;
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

export function RecycleBinPanel<T extends DeletedItem>({
  service,
  renderPreview,
  items,
  pendingIds,
  notice = null,
  onDismissNotice,
  onRestore,
  onDeletePermanently,
  onBack
}: RecycleBinPanelProps<T>) {
  const notes = service === 'notes';
  const noun = notes ? 'note' : 'item';
  return (
    <m.div
      key={notes ? 'notes-recycle-bin-focus' : 'recycle-bin-focus'}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      className={notes ? 'service-shell notes-shell max-w-[820px]' : 'service-shell reminder-shell max-w-[740px]'}
      aria-label={notes ? 'Notes Recycle Bin' : 'Recycle Bin'}
    >
      <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
        <div className="flex items-center gap-3">
          <BackButton label={notes ? 'Back to Notes' : 'Back to Reminders'} onClick={onBack} />
          <h1 className="service-heading text-[1.45rem] font-bold text-white tracking-tight inline-flex items-center gap-2">
            <Trash2 size={20} className="text-[#f87171]" aria-hidden="true" />
            <span>Recycle Bin</span>
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="service-stat-pill">
            {items.length} {items.length === 1 ? noun : `${noun}s`}
          </span>
          <ThemeToggle service={service} />
        </div>
      </div>

      <TrashNoticeBanner
        notice={notice}
        pending={Boolean(notice && pendingIds?.has(notice.itemId))}
        onDismiss={() => onDismissNotice?.()}
        onForceDelete={(id) => onDeletePermanently(id, true)}
      />

      {items.length === 0 ? (
        <div className={notes ? 'notes-library-empty' : 'reminder-empty bg-white/5 border border-dashed border-[#b9dce8]/30 rounded-[14px] px-4 py-10 text-center text-[#b9dce8] text-[0.92rem]'}>
          {notes
            ? 'Your Recycle Bin is empty. Deleted notes will wait safely here with all their formatting, outlines, and pin status intact.'
            : 'Your Recycle Bin is empty. Deleted reminders will wait safely here with all their schedules and sub-reminders intact.'}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <AnimatePresence initial={false}>
            {items.map((item) => (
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
                  {renderPreview(item, (
                    <span className="recycle-deleted-meta">
                      <Clock size={11} aria-hidden="true" />
                      <span>{formatDeletedAt(item.deletedAt)}</span>
                    </span>
                  ))}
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
            ))}
          </AnimatePresence>
        </div>
      )}
    </m.div>
  );
}
