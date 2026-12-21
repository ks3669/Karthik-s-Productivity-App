import { CalendarClock, Clock, Repeat, RotateCcw, Trash2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { TrashNotice } from '../../../core/storage/trashSync';
import { BackButton } from '../../../core/ui/BackButton';
import { TrashNoticeBanner } from '../../../core/ui/TrashNoticeBanner';
import { ThemeToggle } from '../../../core/theme/ThemeToggle';
import type { TrashedReminderItem } from '../../../domain/reminders/types';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';

interface RecycleBinPanelProps {
  items: TrashedReminderItem[];
  pendingIds?: Set<string>;
  notice?: TrashNotice | null;
  onDismissNotice?: () => void;
  onRestore: (id: string) => void;
  onDeletePermanently: (id: string, forcePurge?: boolean) => void;
  onBackToReminders: () => void;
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

export function RecycleBinPanel({
  items,
  pendingIds,
  notice = null,
  onDismissNotice,
  onRestore,
  onDeletePermanently,
  onBackToReminders
}: RecycleBinPanelProps) {
  return (
    <m.div
      key="recycle-bin-focus"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      className="service-shell reminder-shell max-w-[740px]"
      aria-label="Recycle Bin"
    >
      <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
        <div className="flex items-center gap-3">
          <BackButton label="Back to Reminders" onClick={onBackToReminders} />
          <h1 className="service-heading text-[1.45rem] font-bold text-white tracking-tight inline-flex items-center gap-2">
            <Trash2 size={20} className="text-[#f87171]" aria-hidden="true" />
            <span>Recycle Bin</span>
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="service-stat-pill">
            {items.length} {items.length === 1 ? 'item' : 'items'}
          </span>
          <ThemeToggle service="reminder" />
        </div>
      </div>

      <TrashNoticeBanner
        notice={notice}
        pending={Boolean(notice && pendingIds?.has(notice.itemId))}
        onDismiss={() => onDismissNotice?.()}
        onForceDelete={(id) => onDeletePermanently(id, true)}
      />

      {items.length === 0 ? (
        <div className="reminder-empty bg-white/5 border border-dashed border-[#b9dce8]/30 rounded-[14px] px-4 py-10 text-center text-[#b9dce8] text-[0.92rem]">
          Your Recycle Bin is empty. Deleted reminders will wait safely here with all their
          schedules and sub-reminders intact.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <AnimatePresence initial={false}>
            {items.map((item) => {
              const schedSummary = formatScheduleSummary(item.schedule);
              const hasSched = hasActiveSchedule(item.schedule);
              const isRecurring = Boolean(item.schedule && item.schedule.repeat !== 'none');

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
                      <span
                        className={`rem-title text-[1rem] font-bold break-words${
                          item.completed ? ' line-through opacity-75' : ''
                        }`}
                      >
                        {item.title}
                      </span>
                      {item.tag && item.tag !== 'General' && (
                        <span className="rem-tag" data-tag={item.tag}>
                          {item.tag}
                        </span>
                      )}
                      {item.completed && (
                        <span className="recycle-status-badge">Was completed</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap mt-2">
                      <span className="recycle-deleted-meta">
                        <Clock size={11} aria-hidden="true" />
                        <span>{formatDeletedAt(item.deletedAt)}</span>
                      </span>

                      {hasSched && (
                        <span className="rem-schedule-pill">
                          {isRecurring ? (
                            <Repeat size={11} aria-hidden="true" />
                          ) : (
                            <CalendarClock size={11} aria-hidden="true" />
                          )}
                          <span>{schedSummary}</span>
                        </span>
                      )}
                    </div>

                    {item.subReminders.length > 0 && (
                      <ul className="recycle-subs-list">
                        {item.subReminders.map((sub) => (
                          <li
                            key={sub.id}
                            className={sub.completed ? 'line-through opacity-65' : ''}
                          >
                            {sub.title}
                          </li>
                        ))}
                      </ul>
                    )}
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
