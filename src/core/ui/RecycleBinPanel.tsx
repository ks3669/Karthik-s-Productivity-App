import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { clockTime, dayName, inSentence } from '../../domain/reminders/inWords';
import { toIsoDate } from '../../domain/reminders/schedule';
import type { TrashNotice } from '../storage/trashSync';
import { fadesFrom } from './motionStart';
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

/** What was deleted waits here. One press puts it back. Only what cannot be undone is asked twice. */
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
  const bin = useRef<HTMLDivElement>(null);
  const pressed = useRef<{ id: string; line: Element; next: Element | null } | null>(null);

  const press = (id: string, button: Element) => {
    const line = button.closest('.recycle-item')!;
    pressed.current = { id, line, next: line.nextElementSibling ?? line.previousElementSibling };
  };

  // What was pressed to come here is gone, so the keyboard begins in the bin and not at the top of the app.
  useEffect(() => {
    if (document.activeElement === document.body) bin.current?.focus({ preventScroll: true });
  }, []);

  // The same when a line is gone: the next one has the keyboard. Not a button of it, or Space would press that.
  useEffect(() => {
    const gone = pressed.current;
    if (!gone || items.some((item) => item.id === gone.id)) return;
    pressed.current = null;
    const at = document.activeElement;
    if (at && at !== document.body && !gone.line.contains(at)) return;
    const next = gone.next?.isConnected ? gone.next : bin.current;
    if (next instanceof HTMLElement) next.focus({ preventScroll: true });
  }, [items]);

  return (
    <div
      ref={bin}
      tabIndex={-1}
      role="region"
      aria-label={notes ? 'Notes Recycle Bin' : 'Recycle Bin'}
      className="bin fade-in"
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
        <div className="rows">
          <AnimatePresence initial={false}>
            {items.map((item) => {
              const pending = Boolean(pendingIds?.has(item.id));
              const name = item.title.trim() || (notes ? 'Untitled Note' : 'this reminder');
              const asked = asking === item.id;
              return (
                <m.div
                  key={item.id}
                  tabIndex={-1}
                  layout="position"
                  initial={fadesFrom({ opacity: 0 })}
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
                          onClick={(event) => {
                            press(item.id, event.currentTarget);
                            onRestore(item.id);
                          }}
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
                      <span>This cannot be undone.</span>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={pending}
                        onClick={(event) => {
                          press(item.id, event.currentTarget);
                          onDeletePermanently(item.id);
                        }}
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
