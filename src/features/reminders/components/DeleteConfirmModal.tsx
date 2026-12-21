import { useEffect, useRef } from 'react';
import { CalendarClock, Repeat } from 'lucide-react';
import { m } from 'motion/react';
import { useFocusTrap } from '../../../core/ui/useFocusTrap';
import type { ReminderItem } from '../../../domain/reminders/types';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';

interface DeleteConfirmModalProps {
  reminder: ReminderItem;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmModal({
  reminder,
  onCancel,
  onConfirm
}: DeleteConfirmModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const backdropPressedRef = useRef(false);
  useFocusTrap(cardRef, true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const scheduleSummary = formatScheduleSummary(reminder.schedule);
  const hasSched = hasActiveSchedule(reminder.schedule);
  const isRecurring = Boolean(reminder.schedule && reminder.schedule.repeat !== 'none');

  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13 }}
      className="rem-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="deleteConfirmHeading"
      onPointerDown={(e) => {
        backdropPressedRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropPressedRef.current;
        backdropPressedRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <m.div
        ref={cardRef}
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 6 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
        className="rem-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="deleteConfirmHeading" className="rem-modal-title">
          Are you super sure you wanna delete this reminder? 😱🚨
        </h2>
        <p className="rem-modal-sub">
          Take a quick look below before it goes to your Recycle Bin:
        </p>

        {/* Actual Reminder Preview */}
        <div className="rem-preview-box">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="rem-preview-title">{reminder.title}</span>
            {reminder.tag && reminder.tag !== 'General' && (
              <span className="rem-tag" data-tag={reminder.tag}>
                {reminder.tag}
              </span>
            )}
            {hasSched && (
              <span className="rem-schedule-pill">
                {isRecurring ? (
                  <Repeat size={11} aria-hidden="true" />
                ) : (
                  <CalendarClock size={11} aria-hidden="true" />
                )}
                <span>{scheduleSummary}</span>
              </span>
            )}
          </div>

          {reminder.subReminders.length > 0 && (
            <ul className="rem-preview-subs">
              {reminder.subReminders.map((sub) => (
                <li key={sub.id} className={sub.completed ? 'line-through opacity-65' : ''}>
                  {sub.title}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 mt-5 flex-wrap">
          <button type="button" onClick={onCancel} className="rem-cancel-btn">
            Cancel deletion
          </button>
          <button type="button" onClick={onConfirm} className="rem-danger-btn">
            Yes, I am sure!
          </button>
        </div>
      </m.div>
    </m.div>
  );
}
