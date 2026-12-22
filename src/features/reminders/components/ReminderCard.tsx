import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, FileText, GripVertical, Repeat, RotateCw, Timer, X, Zap } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { getAvoidanceState, suggestStarterStep } from '../../../domain/reminders/avoidance';
import { REMINDER_CATEGORY_LABELS, type ReminderItem, type ReminderSchedule } from '../../../domain/reminders/types';
import {
  formatShortCompletedDate,
  isReminderOverdue
} from '../../../domain/reminders/overdue';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';
import { SchedulePicker } from './SchedulePicker';
import { SubReminderTree } from './SubReminderTree';
import './antiProcrastination.css';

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

  const totalSubs = reminder.subReminders.length;
  const doneSubs = reminder.subReminders.filter((s) => s.completed).length;
  const pct = totalSubs > 0 ? Math.round((doneSubs / totalSubs) * 100) : 0;

  const scheduleSummary = formatScheduleSummary(reminder.schedule);
  const hasSched = hasActiveSchedule(reminder.schedule);
  const isRecurring = Boolean(reminder.schedule && reminder.schedule.repeat !== 'none');
  const isOverdue = isReminderOverdue(reminder);
  const postponeCount = reminder.postponeCount ?? 0;
  const avoidance = getAvoidanceState(reminder);
  const starterStep = suggestStarterStep(reminder);
  const showAvoidanceRadar = avoidance.avoided && dismissedAvoidCount !== avoidance.postponeCount;
  const completedLabel =
    reminder.completed && reminder.completedAt
      ? formatShortCompletedDate(reminder.completedAt)
      : '';

  return (
    <m.div
      layout
      data-reminder-id={reminder.id}
      draggable={draggableEnabled && !editing && !isScheduleOpen && !isSubComposerOpen}
      onDragStart={(e) => {
        if (!draggableEnabled) return;
        const dt = (e as unknown as React.DragEvent).dataTransfer;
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
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className={`reminder-card${reminder.completed ? ' completed' : ''}${
        isHighlighted ? ' rainbow-highlight' : ''
      }${dragOver ? ' ring-2 ring-[var(--red-tint)]' : ''}`}
    >
      <div className="flex items-center gap-2.5">
        {draggableEnabled && !reminder.completed && (
          <span
            className="rem-drag-handle"
            title="Drag to reorder"
            aria-hidden="true"
          >
            <GripVertical size={14} />
          </span>
        )}

        <input
          type="checkbox"
          className="rem-check"
          checked={reminder.completed}
          aria-label={`Toggle reminder: ${reminder.title}`}
          onChange={() => onTogglePrimary(reminder.id)}
        />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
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
                    setTitleDraft(reminder.title);
                    setEditing(false);
                  }
                }}
                aria-label="Edit reminder title"
                className="rem-inline-edit-input"
              />
            ) : (
              <span
                title={!reminder.completed && onEditPrimaryTitle ? 'Edit title' : undefined}
                onClick={() => {
                  if (!reminder.completed && onEditPrimaryTitle) {
                    setTitleDraft(reminder.title);
                    setEditing(true);
                  }
                }}
                className={`rem-title text-[0.98rem] font-semibold break-words${
                  !reminder.completed && onEditPrimaryTitle ? ' cursor-text' : ''
                }`}
              >
                {reminder.title}
              </span>
            )}
            {reminder.tag && reminder.tag !== 'General' && (
              <span className="rem-tag" data-tag={reminder.tag}>
                {reminder.tag}
              </span>
            )}
            {reminder.category && (
              <span className="rem-cat-pill-wrap">
                <span className="rem-tag" data-category={reminder.category}>
                  {REMINDER_CATEGORY_LABELS[reminder.category]}
                </span>
                {onClearCategory && (
                  <button
                    type="button"
                    className="rem-cat-clear-btn"
                    aria-label={`Remove ${REMINDER_CATEGORY_LABELS[reminder.category]} category from ${reminder.title}`}
                    title="Remove category"
                    onClick={() => onClearCategory(reminder.id)}
                  >
                    <X size={10} aria-hidden="true" />
                  </button>
                )}
              </span>
            )}
            {hasSched && (
              <button
                type="button"
                onClick={() => onToggleSchedule(reminder.id)}
                title="Edit reminder schedule"
                className={`rem-schedule-pill${isOverdue ? ' is-overdue' : ''}`}
              >
                {isRecurring ? (
                  <Repeat size={11} aria-hidden="true" />
                ) : (
                  <CalendarClock size={11} aria-hidden="true" />
                )}
                <span>{isOverdue ? `Overdue · ${scheduleSummary}` : scheduleSummary}</span>
              </button>
            )}
            {!reminder.completed && postponeCount >= 2 && (
              <span
                className="rem-snooze-pill"
                title={`Rescheduled ${postponeCount} times`}
              >
                Snoozed {postponeCount}×
              </span>
            )}
            {completedLabel && (
              <span className="rem-completed-meta">{completedLabel}</span>
            )}
            {reminder.sourceNoteId && onOpenNote && (
              <button
                type="button"
                onClick={() => onOpenNote(reminder.sourceNoteId!)}
                title={`Jump to source note: ${reminder.sourceNoteTitle || 'Note'}`}
                className="rem-note-link-pill"
              >
                <FileText size={11} aria-hidden="true" />
                <span className="truncate max-w-[140px]">
                  {reminder.sourceNoteTitle || 'Linked Note'}
                </span>
              </button>
            )}
          </div>

          {totalSubs > 0 && (
            <div className="flex items-center gap-2 mt-1.5">
              <div className="rem-progress-track">
                <div className="rem-progress-fill" style={{ width: `${pct}%` }} />
              </div>
              <span className="rem-progress-label text-[0.74rem] font-semibold text-[#4f7080]">
                {doneSubs}/{totalSubs} linked
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          {reminder.completed && isRecurring && (
            <button
              type="button"
              className="rem-mini-btn inline-flex items-center gap-1"
              title="Skip to next occurrence"
              onClick={() => onAdvanceRecurring(reminder.id)}
            >
              <RotateCw size={11} aria-hidden="true" />
              <span>Next</span>
            </button>
          )}
          {!reminder.completed && (
            <>
              {onStartIgnition && (
                <button
                  type="button"
                  className="rem-mini-btn inline-flex items-center gap-1"
                  title="2-Minute Ignition (start tiny)"
                  aria-label={`Start 2-minute ignition for: ${reminder.title}`}
                  onClick={() => onStartIgnition(reminder)}
                >
                  <Zap size={12} aria-hidden="true" />
                </button>
              )}
              {onFocusTask && (
                <button
                  type="button"
                  className="rem-mini-btn inline-flex items-center gap-1"
                  title="Open in Focus Timer"
                  aria-label={`Focus on reminder: ${reminder.title}`}
                  onClick={() => onFocusTask(reminder.title)}
                >
                  <Timer size={12} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className={`rem-mini-btn inline-flex items-center gap-1${isScheduleOpen ? ' active' : ''}`}
                title="Schedule reminder"
                aria-label={`Schedule reminder: ${reminder.title}`}
                aria-expanded={isScheduleOpen}
                onClick={() => onToggleSchedule(reminder.id)}
              >
                <CalendarClock size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="rem-mini-btn"
                title="Add sub-reminder"
                onClick={() => onToggleSubComposer(reminder.id)}
              >
                + Sub
              </button>
            </>
          )}
          <button
            type="button"
            className="rem-del-btn"
            aria-label={`Delete reminder: ${reminder.title}`}
            onClick={() => onDeletePrimary(reminder.id)}
          >
            &times;
          </button>
        </div>
      </div>

      <AnimatePresence>
        {isScheduleOpen && (
          <div className="mt-3">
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
        <div className="avoidance-radar-strip" role="region" aria-label="Avoidance Radar">
          <div className="avoidance-radar-row">
            <span className="avoidance-radar-msg">
              <AlertTriangle size={13} className="avoidance-radar-icon" aria-hidden="true" />
              <span>{avoidance.message}</span>
            </span>
            <div className="avoidance-radar-actions">
              <button
                type="button"
                className="avoidance-radar-btn"
                onClick={() => setAvoidanceOpen((v) => !v)}
              >
                Tiny 2-min step
              </button>
              <button
                type="button"
                className="avoidance-radar-btn is-ghost"
                onClick={() => onDeletePrimary(reminder.id)}
              >
                Let Go
              </button>
              <button
                type="button"
                className="avoidance-radar-dismiss"
                aria-label="Dismiss avoidance prompt"
                onClick={() => {
                  setAvoidanceOpen(false);
                  setDismissedAvoidCount(avoidance.postponeCount);
                }}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          </div>

          {avoidanceOpen && (
            <form
              className="avoidance-step-form"
              onSubmit={(e) => {
                e.preventDefault();
                const step = tinyStepDraft.trim();
                if (!step) return;
                onAddSub(reminder.id, step);
                setTinyStepDraft('');
                setAvoidanceOpen(false);
                setDismissedAvoidCount(avoidance.postponeCount);
              }}
            >
              <input
                type="text"
                maxLength={120}
                value={tinyStepDraft}
                onChange={(e) => setTinyStepDraft(e.target.value)}
                placeholder="Smallest 2-min first step (e.g. open the folder)"
                aria-label="Tiny 2-minute first step"
                className="avoidance-step-input"
              />
              <button type="submit" className="avoidance-radar-btn">
                Add step
              </button>
              <button
                type="button"
                className="avoidance-radar-btn is-ghost"
                onClick={() => {
                  onAddSub(reminder.id, starterStep);
                  setTinyStepDraft('');
                  setAvoidanceOpen(false);
                  setDismissedAvoidCount(avoidance.postponeCount);
                }}
              >
                Use: {starterStep}
              </button>
              {onFocusTask && (
                <button
                  type="button"
                  className="avoidance-radar-btn"
                  onClick={() => {
                    const step = tinyStepDraft.trim();
                    if (step) {
                      onAddSub(reminder.id, step);
                      onFocusTask(`${reminder.title}: ${step}`);
                    } else {
                      onFocusTask(reminder.title);
                    }
                    setTinyStepDraft('');
                    setAvoidanceOpen(false);
                    setDismissedAvoidCount(avoidance.postponeCount);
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
        parentCompleted={reminder.completed}
        onToggleSub={onToggleSub}
        onDeleteSub={onDeleteSub}
        onAddSub={onAddSub}
        onEditSub={onEditSubTitle}
        onFocusSub={
          onFocusTask ? (subTitle) => onFocusTask(`${reminder.title}: ${subTitle}`) : undefined
        }
        onCloseComposer={onCloseSubComposer}
      />
    </m.div>
  );
}
