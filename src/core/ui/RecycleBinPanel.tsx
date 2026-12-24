import { useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { clockTime, dayName, inSentence } from '../../domain/reminders/inWords';
import { toIsoDate } from '../../domain/reminders/schedule';
import type { TrashNotice } from '../storage/trashSync';
import { PageHeader } from './PageHeader';
import { ScrollPlace } from './ScrollPlace';
import { TrashNoticeBanner } from './TrashNoticeBanner';
import { Unfold } from './Unfold';
import './recycleBin.css';

interface DeletedItem {
  id: string;
  title: string;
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

/** "deleted today, 7:40 AM" and "deleted Dec 11": the time only helps while it is fresh. */
function deletedWhen(timestamp: number): ReactNode {
  const when = new Date(timestamp);
  const day = dayName(toIsoDate(when), new Date());
  const time = clockTime(when.getHours() * 60 + when.getMinutes());
  return (
    <span title={when.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}>
      deleted {inSentence(day)}
      {/^(Today|Yesterday)$/.test(day) && `, ${time}`}
    </span>
  );
}

/** What was deleted waits here. One press puts it back. Only what cannot be taken back is asked twice. */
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
  const [asking, setAsking] = useState<string | null>(null);

  return (
    <div className="bin fade-in" aria-label={notes ? 'Notes Recycle Bin' : 'Recycle Bin'}>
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
        <div className="rows">
          <AnimatePresence initial={false}>
            {items.map((item) => {
              const pending = Boolean(pendingIds?.has(item.id));
              const name = item.title.trim() || 'Untitled Note';
              const asked = asking === item.id;
              return (
                <m.div
                  key={item.id}
                  layout="position"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="row recycle-item"
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setAsking(null);
                  }}
                >
                  <div className="row-line hover-row">
                    <div className="recycle-words">
                      {renderPreview(item, deletedWhen(item.deletedAt))}
                      <span className="recycle-actions">
                        <button
                          type="button"
                          className="btn plain is-strong"
                          disabled={pending}
                          aria-label={`Put it back: ${name}`}
                          onClick={() => onRestore(item.id)}
                        >
                          Put it back
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={pending}
                          aria-label={`Delete permanently: ${name}`}
                          title="Delete permanently"
                          aria-expanded={asked}
                          onClick={() => setAsking(asked ? null : item.id)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </span>
                    </div>
                  </div>
                  <Unfold open={asked}>
                    <div className="recycle-ask" role="group" aria-label={`Delete permanently: ${name}`}>
                      <span>This cannot be taken back.</span>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={pending}
                        onClick={() => onDeletePermanently(item.id)}
                      >
                        {pending ? 'Deleting…' : 'Delete permanently'}
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={() => setAsking(null)}>
                        Keep it
                      </button>
                    </div>
                  </Unfold>
                </m.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
