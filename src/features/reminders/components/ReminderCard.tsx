import { useEffect, useRef, useState, type DragEvent } from 'react';
import { CalendarClock, FileText, GripVertical, ListPlus, Timer, Trash2, X, Zap } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Notice } from '../../../core/ui/Notice';
import { getAvoidanceState, suggestStarterStep } from '../../../domain/reminders/avoidance';
import { REMINDER_CATEGORY_LABELS, type ReminderItem, type ReminderSchedule } from '../../../domain/reminders/types';
import {
  formatShortCompletedDate,
  isReminderOverdue
} from '../../../domain/reminders/overdue';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';
import { RowActions, type RowAction } from '../../../core/ui/RowActions';
import { SchedulePicker } from './SchedulePicker';
import { SubReminderTree } from './SubReminderTree';

interface ReminderCardProps {
  reminder: ReminderItem;
  isHighlighted?: boolean;
  onStopHighlight?: () => void;
  isSubComposerOpen: boolean;
  isScheduleOpen: boolean;
  draggableEnabled?: boolean;
  onDragStartCard?: (id: string) => void;
  onDropOnCard?: (targetId: string) => void;
  onTogglePrimary: (id: string) => void;
  onEditPrimaryTitle?: (id: string, nextTitle: string) => void;
  onDeletePrimary: (id: string) => void;
  onToggleSubComposer: (id: string) => void;
  onCloseSubComposer: () => void;
  onToggleSchedule: (id: string) => void;
  onCloseSchedule: () => void;
  onUpdateSchedule: (id: string, schedule: ReminderSchedule | null) => void;
  onClearCategory?: (id: string) => void;
  onAdvanceRecurring: (id: string) => void;
  onAddSub: (parentId: string, title: string) => void;
  onEditSubTitle?: (parentId: string, subId: string, nextTitle: string) => void;
  onToggleSub: (parentId: string, subId: string) => void;
  onDeleteSub: (parentId: string, subId: string) => void;
  onFocusTask?: (taskTitle: string) => void;
  onStartIgnition?: (reminder: ReminderItem) => void;
  onOpenNote?: (noteId: string) => void;
}

/** One reminder: its title, one quiet line about it, and its steps. Everything else waits for the mouse. */
export function ReminderCard({
  reminder,
  isHighlighted = false,
  onStopHighlight,
  isSubComposerOpen,
  isScheduleOpen,
  draggableEnabled = false,
  onDragStartCard,
  onDropOnCard,
  onTogglePrimary,
  onEditPrimaryTitle,
  onDeletePrimary,
  onToggleSubComposer,
  onCloseSubComposer,
  onToggleSchedule,
  onCloseSchedule,
  onUpdateSchedule,
  onClearCategory,
  onAdvanceRecurring,
  onAddSub,
  onEditSubTitle,
  onToggleSub,
  onDeleteSub,
  onFocusTask,
  onStartIgnition,
  onOpenNote
}: ReminderCardProps) {
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(reminder.title);
  const [dragOver, setDragOver] = useState(false);
  const [avoidanceOpen, setAvoidanceOpen] = useState(false);
  const [tinyStepDraft, setTinyStepDraft] = useState('');
  const [dismissedAvoidCount, setDismissedAvoidCount] = useState<number | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing) {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }
  }, [editing]);

  const commitTitleEdit = () => {
    const clean = titleDraft.trim();
    if (clean && clean !== reminder.title && onEditPrimaryTitle) {
      onEditPrimaryTitle(reminder.id, clean);
    } else {
      setTitleDraft(reminder.title);
    }
    setEditing(false);
  };

  const { completed, category, tag, title } = reminder;
  const totalSubs = reminder.subReminders.length;
  const doneSubs = reminder.subReminders.filter((s) => s.completed).length;

  const scheduleSummary = formatScheduleSummary(reminder.schedule);
  const hasSched = hasActiveSchedule(reminder.schedule);
  const isRecurring = Boolean(reminder.schedule && reminder.schedule.repeat !== 'none');
  const isOverdue = isReminderOverdue(reminder);
  const postponeCount = reminder.postponeCount ?? 0;
  const avoidance = getAvoidanceState(reminder);
  const starterStep = suggestStarterStep(reminder);
  const showAvoidanceRadar = avoidance.avoided && dismissedAvoidCount !== avoidance.postponeCount;
  const completedLabel =
    completed && reminder.completedAt ? formatShortCompletedDate(reminder.completedAt) : '';
  const canEditTitle = !completed && Boolean(onEditPrimaryTitle);

  /** The tiny-step question is answered: it stays away until the reminder is moved once more. */
  const closeAvoidance = () => {
    setTinyStepDraft('');
    setAvoidanceOpen(false);
    setDismissedAvoidCount(avoidance.postponeCount);
  };

  const actions: RowAction[] = [];
  if (!completed) {
    if (onStartIgnition) {
      actions.push({
        icon: Zap,
        label: 'Start 2 minutes',
        name: `Start 2-minute ignition for: ${title}`,
        run: () => onStartIgnition(reminder)
      });
    }
    if (onFocusTask) {
      actions.push({
        icon: Timer,
        label: 'Open in Focus Timer',
        name: `Focus on reminder: ${title}`,
        run: () => onFocusTask(title)
      });
    }
    actions.push(
      {
        icon: CalendarClock,
        label: 'Schedule',
        name: `Schedule reminder: ${title}`,
        run: () => onToggleSchedule(reminder.id),
        expanded: isScheduleOpen
      },
      {
        icon: ListPlus,
        label: 'Add a step',
        name: `Add a step to: ${title}`,
        run: () => onToggleSubComposer(reminder.id)
      }
    );
  }
  const clearCategory = category && onClearCategory ? () => onClearCategory(reminder.id) : null;
  if (clearCategory) {
    actions.push({
      icon: X,
      label: 'Remove category',
      name: `Remove category from: ${title}`,
      run: clearCategory,
      menuOnly: true
    });
  }
  actions.push({
    icon: Trash2,
    label: 'Delete',
    name: `Delete reminder: ${title}`,
    run: () => onDeletePrimary(reminder.id),
    danger: true
  });

  return (
    <m.div
      layout
      data-reminder-id={reminder.id}
      draggable={draggableEnabled && !editing && !isScheduleOpen && !isSubComposerOpen}
      onDragStart={(e) => {
        if (!draggableEnabled) return;
        const dt = (e as unknown as DragEvent).dataTransfer;
        if (dt) dt.effectAllowed = 'move';
        onDragStartCard?.(reminder.id);
      }}
      onDragOver={(e) => {
        if (!draggableEnabled) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (!draggableEnabled) return;
        e.preventDefault();
        setDragOver(false);
        onDropOnCard?.(reminder.id);
      }}
      onPointerEnter={() => {
        if (isHighlighted) onStopHighlight?.();
      }}
      onMouseEnter={() => {
        if (isHighlighted) onStopHighlight?.();
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className={`reminder-card${completed ? ' completed' : ''}${isHighlighted ? ' just-found' : ''}${
        dragOver ? ' is-drop' : ''
      }`}
    >
      <div className="rem-row hover-row">
        {draggableEnabled && !completed && (
          <span className="rem-drag-handle" title="Drag to reorder" aria-hidden="true">
            <GripVertical size={14} />
          </span>
        )}

        <input
          type="checkbox"
          className="tick rem-check"
          checked={completed}
          aria-label={`Toggle reminder: ${title}`}
          onChange={() => onTogglePrimary(reminder.id)}
        />

        <div className="rem-main">
          {editing ? (
            <input
              ref={editInputRef}
              type="text"
              maxLength={140}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitleEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitTitleEdit();
                } else if (e.key === 'Escape') {
                  setTitleDraft(title);
                  setEditing(false);
                }
              }}
              aria-label="Edit reminder title"
              className="rem-title rem-edit"
            />
          ) : canEditTitle ? (
            <button
              type="button"
              aria-description="Edit title"
              onClick={() => {
                setTitleDraft(title);
                setEditing(true);
              }}
              className="rem-title"
            >
              {title}
            </button>
          ) : (
            <span className="rem-title">{title}</span>
          )}

          <div className="rem-meta">
            {hasSched && (
              <button
                type="button"
                onClick={() => onToggleSchedule(reminder.id)}
                title="Edit reminder schedule"
                className={`rem-schedule-pill${isOverdue ? ' is-late' : ''}`}
              >
                {isOverdue ? `Overdue · ${scheduleSummary}` : scheduleSummary}
              </button>
            )}
            {completedLabel && <span>{completedLabel}</span>}
            {tag && tag !== 'General' && (
              <span className="rem-tag">
                <span className="dot" data-kind={tag} aria-hidden="true" />
                {tag}
              </span>
            )}
            {category && (
              <span className="rem-tag">
                <span className="dot" data-kind={category} aria-hidden="true" />
                {REMINDER_CATEGORY_LABELS[category]}
                {clearCategory && (
                  <button
                    type="button"
                    className="rem-cat-clear-btn"
                    aria-label={`Remove ${REMINDER_CATEGORY_LABELS[category]} category from ${title}`}
                    title="Remove category"
                    onClick={clearCategory}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
              </span>
            )}
            {!completed && postponeCount >= 2 && (
              <span title={`Rescheduled ${postponeCount} times`}>Snoozed {postponeCount}×</span>
            )}
            {totalSubs > 0 && (
              <span className="tabular-nums">
                {doneSubs} of {totalSubs} done
              </span>
            )}
            {reminder.sourceNoteId && onOpenNote && (
              <button
                type="button"
                onClick={() => onOpenNote(reminder.sourceNoteId!)}
                title={`Open the note: ${reminder.sourceNoteTitle || 'Note'}`}
                className="rem-note-link"
              >
                <FileText size={12} aria-hidden="true" />
                <span className="truncate">{reminder.sourceNoteTitle || 'Linked note'}</span>
              </button>
            )}
          </div>
        </div>

        {completed && isRecurring && (
          <button
            type="button"
            className="btn btn-ghost"
            title="Skip to next occurrence"
            onClick={() => onAdvanceRecurring(reminder.id)}
          >
            Next
          </button>
        )}
        <RowActions actions={actions} label={`More for: ${title}`} />
      </div>

      <AnimatePresence>
        {isScheduleOpen && (
          <div className="rem-under">
            <SchedulePicker
              value={reminder.schedule ?? null}
              onChange={(next) => onUpdateSchedule(reminder.id, next)}
              onClear={() => onUpdateSchedule(reminder.id, null)}
              onClose={onCloseSchedule}
            />
          </div>
        )}
      </AnimatePresence>

      {showAvoidanceRadar && (
        <div className="rem-under">
          <Notice
            role="region"
            label="Avoidance Radar"
            onClose={closeAvoidance}
            closeLabel="Dismiss avoidance prompt"
            actions={
              <>
                <button type="button" className="btn" onClick={() => setAvoidanceOpen((v) => !v)}>
                  Tiny 2-min step
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => onDeletePrimary(reminder.id)}>
                  Let go
                </button>
              </>
            }
          >
            {avoidance.message}
          </Notice>

          {avoidanceOpen && (
            <form
              className="avoidance-step-form"
              onSubmit={(e) => {
                e.preventDefault();
                const step = tinyStepDraft.trim();
                if (!step) return;
                onAddSub(reminder.id, step);
                closeAvoidance();
              }}
            >
              <input
                type="text"
                maxLength={120}
                value={tinyStepDraft}
                onChange={(e) => setTinyStepDraft(e.target.value)}
                placeholder="Smallest 2-min first step (e.g. open the folder)"
                aria-label="Tiny 2-minute first step"
                className="field"
              />
              <button type="submit" className="btn">
                Add step
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  onAddSub(reminder.id, starterStep);
                  closeAvoidance();
                }}
              >
                Use: {starterStep}
              </button>
              {onFocusTask && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    const step = tinyStepDraft.trim();
                    if (step) {
                      onAddSub(reminder.id, step);
                      onFocusTask(`${title}: ${step}`);
                    } else {
                      onFocusTask(title);
                    }
                    closeAvoidance();
                  }}
                >
                  Start focus
                </button>
              )}
            </form>
          )}
        </div>
      )}

      <SubReminderTree
        parentId={reminder.id}
        subReminders={reminder.subReminders}
        isComposerOpen={isSubComposerOpen}
        parentCompleted={completed}
        onToggleSub={onToggleSub}
        onDeleteSub={onDeleteSub}
        onAddSub={onAddSub}
        onEditSub={onEditSubTitle}
        onFocusSub={onFocusTask ? (subTitle) => onFocusTask(`${title}: ${subTitle}`) : undefined}
        onCloseComposer={onCloseSubComposer}
      />
    </m.div>
  );
}
