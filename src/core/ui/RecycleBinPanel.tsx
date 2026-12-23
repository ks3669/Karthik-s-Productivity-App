import type { ReactNode } from 'react';
import { AnimatePresence, m } from 'motion/react';
import type { TrashNotice } from '../storage/trashSync';
import { PageHeader } from './PageHeader';
import { ScrollPlace } from './ScrollPlace';
import { TrashNoticeBanner } from './TrashNoticeBanner';
import './recycleBin.css';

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
  const when = new Date(timestamp);
  const day = when.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const time = when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `Deleted ${day} at ${time}`;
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
  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      className="bin"
      aria-label={notes ? 'Notes Recycle Bin' : 'Recycle Bin'}
    >
      <ScrollPlace name="bin" />
      <PageHeader title="Recycle Bin" back={{ label: notes ? 'Notes' : 'Reminders', onClick: onBack }} />

      <TrashNoticeBanner
        notice={notice}
        pending={Boolean(notice && pendingIds?.has(notice.itemId))}
        onDismiss={() => onDismissNotice?.()}
        onForceDelete={(id) => onDeletePermanently(id, true)}
      />

      {items.length === 0 ? (
        <p className="empty">
          The Recycle Bin is empty. Deleted {notes ? 'notes' : 'reminders'} wait here until you put them back.
        </p>
      ) : (
        <AnimatePresence initial={false}>
          {items.map((item) => {
            const pending = Boolean(pendingIds?.has(item.id));
            return (
              <m.div
                key={item.id}
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="recycle-item"
              >
                <div className="recycle-words">
                  {renderPreview(item, <span>{formatDeletedAt(item.deletedAt)}</span>)}
                </div>
                <div className="recycle-actions">
                  <button type="button" className="btn" disabled={pending} onClick={() => onRestore(item.id)}>
                    Put it back
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={pending}
                    onClick={() => onDeletePermanently(item.id)}
                  >
                    {pending ? 'Deleting…' : 'Delete permanently'}
                  </button>
                </div>
              </m.div>
            );
          })}
        </AnimatePresence>
      )}
    </m.div>
  );
}
