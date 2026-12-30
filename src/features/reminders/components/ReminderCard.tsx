import { useRef, useState } from 'react';
import { CalendarClock, FileText, GripVertical, ListPlus, Tag, Timer, Trash2, Undo2, X, Zap } from 'lucide-react';
import { leafKey } from '../../../core/ui/leaves';
import { pressable } from '../../../core/ui/pressable';
import { RowActions, type RowAction } from '../../../core/ui/RowActions';
import { Unfold } from '../../../core/ui/Unfold';
import {
  doneWords,
  inSentence,
  scheduleWords,
  whenInFull,
  whenInLine,
  type SaidAbove
} from '../../../domain/reminders/inWords';
import { looksImportant, type ListedReminder } from '../../../domain/reminders/listGroups';
import { hasActiveSchedule } from '../../../domain/reminders/schedule';
import { LONGEST_TITLE } from '../../../domain/reminders/title';
import {
  REMINDER_CATEGORY_LABELS,
  type ReminderCategory,
  type ReminderItem,
  type ReminderSchedule
} from '../../../domain/reminders/types';
import type { StepWords } from '../hooks/useRowPart';
import { useSeenWhenOpen } from '../hooks/useSeenWhenOpen';
import { CategoryChoice } from './CategoryChoice';
import { OftenMoved } from './OftenMoved';
import { Rename } from './Rename';
import { SchedulePicker } from './SchedulePicker';
import { SubReminderTree } from './SubReminderTree';

interface ReminderCardProps {
  reminder: ReminderItem;
  now: Date;
  /** Where it stands in the list. A completed one stands nowhere. */
  place?: ListedReminder;
  /** What the heading above says already, so that the row does not say it again. */
  above?: SaidAbove | 'category';
  /** The list shows only this category now. */
  isCategoryAlone?: boolean;
  /** It was just ticked and is still there for a moment, so that the tick can be seen. */
  isTicking?: boolean;
  /** It was just taken back from the Recycle Bin and is not quite there yet: to be seen, not to be pressed. */
  isOnItsWay?: boolean;
  /** For the calendar, which shows how much is on a day already. */
  reminders?: readonly ReminderItem[];
  isHighlighted?: boolean;
  onStopHighlight?: () => void;
  isSubComposerOpen: boolean;
  isScheduleOpen: boolean;
  isCategoryOpen?: boolean;
  /** It can be carried to another place. */
  canMove?: boolean;
  /** It is in the hand now, so here it cannot be seen. */
  isInHand?: boolean;
  onTogglePrimary: (id: string) => void;
  onEditPrimaryTitle?: (id: string, nextTitle: string) => void;
  /** Opens it on its own when its words are pressed, as in the calendar. There they are changed as well. */
  onOpen?: (id: string, from: HTMLElement) => void;
  onDeletePrimary: (id: string) => void;
  onToggleSubComposer: (id: string) => void;
  onCloseSubComposer: () => void;
  /** What is typed in the field for a new step. Closing the field adds it. */
  newStep: StepWords;
  onToggleSchedule: (id: string) => void;
  onCloseSchedule: () => void;
  onUpdateSchedule: (id: string, schedule: ReminderSchedule | null) => void;
  onClearCategory?: (id: string) => void;
  onToggleCategory?: (id: string) => void;
  onChooseCategory?: (id: string, category: ReminderCategory | null) => void;
  /** Shows only its category, or everything again. */
  onPressCategory?: (id: string) => void;
  onAdvanceRecurring: (id: string) => void;
  onAddSub: (parentId: string, title: string) => void;
  onEditSubTitle?: (parentId: string, subId: string, nextTitle: string) => void;
  onToggleSub: (parentId: string, subId: string) => void;
  onDeleteSub: (parentId: string, subId: string) => void;
  onFocusTask?: (taskTitle: string) => void;
  onStartIgnition?: (reminder: ReminderItem) => void;
  onOpenNote?: (noteId: string) => void;
}

/** One reminder: a circle, its words, and right behind them all that belongs to it. Its steps are below. */
export function ReminderCard(props: ReminderCardProps) {
  const {
    reminder, isTicking = false, isOnItsWay = false, isHighlighted = false, onStopHighlight,
    isSubComposerOpen, isScheduleOpen, isCategoryOpen = false, canMove = false,
    onTogglePrimary, onEditPrimaryTitle, onOpen
  } = props;
  const [editing, setEditing] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const isOpen = isScheduleOpen || isCategoryOpen || isSubComposerOpen;
  useSeenWhenOpen(row, isOpen);

  const { id, completed, title } = reminder;
  const isMovable = canMove && !editing && !isOpen;

  return (
    <div
      ref={row}
      data-reminder-id={id}
      data-opens={onOpen && leafKey('reminder', id)}
      inert={isOnItsWay}
      onPointerEnter={() => {
        if (isHighlighted) onStopHighlight?.();
      }}
      className={cardClass(props, isMovable)}
    >
      <div className="row-line hover-row">
        {canMove && (
          <span className="rem-drag-handle" title="Drag to reorder" aria-hidden="true">
            <GripVertical size={14} />
          </span>
        )}
        {isTicking && (
          <span className="rem-way-back" aria-hidden="true">
            <svg className="is-ring" viewBox="0 0 28 28">
              <circle cx="14" cy="14" r="12.5" pathLength={100} />
            </svg>
            <Undo2 className="is-arrow" size={11} strokeWidth={2.5} />
          </span>
        )}
        <input
          type="checkbox"
          className={`tick${isTicking ? ' just-done' : ''}`}
          checked={completed}
          aria-label={`Toggle reminder: ${title}`}
          title={isTicking ? 'Press again to take it back' : undefined}
          onChange={() => onTogglePrimary(id)}
        />
        <div className="row-words">
          {onOpen ? (
            <span className="row-title" {...pressable(() => onOpen(id, row.current!))}>{title}</span>
          ) : (
            <Rename
              words={title}
              label="Edit reminder title"
              max={LONGEST_TITLE}
              keys={isMovable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
              onSave={completed || !onEditPrimaryTitle ? undefined : (next) => onEditPrimaryTitle(id, next)}
              onEditing={setEditing}
            />
          )}{' '}
          <RowInfo {...props} />
        </div>
      </div>

      <RowOptions {...props} isOpen={isOpen} />
    </div>
  );
}

function cardClass({ reminder, isTicking, isHighlighted, isInHand }: ReminderCardProps, isMovable: boolean) {
  return [
    'row reminder-card',
    reminder.completed && !isTicking && 'is-done',
    isTicking && 'is-ticking',
    isHighlighted && 'just-found',
    isMovable && 'is-movable',
    isInHand && 'is-in-hand'
  ].filter(Boolean).join(' ');
}

/** Keep the same order in the row and in its More menu. */
function rowActions({
  reminder, isScheduleOpen, isCategoryOpen = false, onToggleSchedule, onStartIgnition,
  onFocusTask, onToggleSubComposer, onToggleCategory, onClearCategory, onDeletePrimary
}: ReminderCardProps) {
  const { completed, schedule, title, id, category } = reminder;
  const actions: RowAction[] = [];
  if (!completed) {
    actions.push({
      icon: CalendarClock,
      label: hasActiveSchedule(schedule) ? 'Choose a date' : 'Pick a day',
      name: `Schedule reminder: ${title}`,
      run: () => onToggleSchedule(id),
      expanded: isScheduleOpen
    });
    if (onStartIgnition) {
      actions.push({
        icon: Zap,
        label: '2 minutes',
        name: `Start 2-minute ignition for: ${title}`,
        run: () => onStartIgnition(reminder)
      });
    }
    if (onFocusTask) {
      actions.push({
        icon: Timer,
        label: 'Focus',
        name: `Focus on reminder: ${title}`,
        run: () => onFocusTask(title)
      });
    }
    actions.push({
      icon: ListPlus,
      label: 'Add a step',
      name: `Add a step to: ${title}`,
      run: () => onToggleSubComposer(id)
    });
    if (onToggleCategory) {
      actions.push({
        icon: Tag,
        label: 'Category',
        name: `Choose a category for: ${title}`,
        run: () => onToggleCategory(id),
        expanded: isCategoryOpen
      });
    }
  }
  const clearCategory = category && onClearCategory ? () => onClearCategory(id) : null;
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
    run: () => onDeletePrimary(id),
    danger: true
  });
  return { actions, clearCategory };
}

function RowInfo(props: ReminderCardProps) {
  const {
    reminder, now, place, above, isTicking, isScheduleOpen, onToggleSchedule,
    isCategoryAlone, onPressCategory, onOpenNote, onAdvanceRecurring
  } = props;
  const {
    id, title, completed, tag, category, schedule, postponeCount = 0, sourceNoteId, subReminders: steps
  } = reminder;
  const isRepeating = Boolean(schedule && schedule.repeat !== 'none');
  const { actions, clearCategory } = rowActions(props);

  return (
    <span className="row-info">
      <When
        // As long as it can be taken back the line says what it said, so it never gets longer.
        reminder={isTicking ? { ...reminder, completed: false, completedAt: undefined } : reminder}
        now={now}
        place={place}
        above={above === 'category' ? undefined : above}
        postponeCount={postponeCount}
        isOpen={isScheduleOpen}
        onPress={() => onToggleSchedule(id)}
      />
      {tag && tag !== 'General' && (
        <span className="tag">
          <i className="dot" data-kind={tag} aria-hidden="true" />
          {tag}
        </span>
      )}
      {category && above !== 'category' && (
        <span className="rem-tag">
          <button
            type="button"
            className="tag"
            title={isCategoryAlone ? 'Show everything again' : `Show only ${REMINDER_CATEGORY_LABELS[category]}`}
            onClick={() => onPressCategory?.(id)}
          >
            <i className="dot" data-kind={category} aria-hidden="true" />
            <span>{REMINDER_CATEGORY_LABELS[category]}</span>
          </button>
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
      {steps.length > 0 && (
        <span className="tag">
          {steps.filter((step) => step.completed).length} of {steps.length} done
        </span>
      )}
      {sourceNoteId && onOpenNote && (
        <button
          type="button"
          onClick={() => onOpenNote(sourceNoteId)}
          title={`Open the note: ${reminder.sourceNoteTitle || 'Note'}`}
          className="tag rem-note-link"
          data-opens={leafKey('note', sourceNoteId)}
        >
          <FileText size={12} aria-hidden="true" />
          <span className="truncate" data-leaf-words>{reminder.sourceNoteTitle || 'Linked note'}</span>
        </button>
      )}
      {completed && isRepeating && (
        <button
          type="button"
          className="btn plain is-strong"
          title="Skip to next occurrence"
          onClick={() => onAdvanceRecurring(id)}
        >
          Next
        </button>
      )}
      <RowActions actions={actions} label={`More for: ${title}`} />
    </span>
  );
}

/** The optional controls and steps below the row. */
function RowOptions({
  reminder, reminders, isOpen, isScheduleOpen, isCategoryOpen = false, isSubComposerOpen,
  onUpdateSchedule, onCloseSchedule, onToggleCategory, onChooseCategory, onAddSub, onDeletePrimary,
  onFocusTask, onToggleSub, onDeleteSub, newStep, onEditSubTitle, onCloseSubComposer
}: ReminderCardProps & { isOpen: boolean }) {
  const { id, title, schedule, category, completed, subReminders: steps } = reminder;
  return (
    <>
      <Unfold open={isScheduleOpen} className="rem-under is-wide">
        <SchedulePicker
          reminders={reminders}
          reminderId={id}
          value={schedule ?? null}
          onChange={(next) => onUpdateSchedule(id, next)}
          onClear={() => onUpdateSchedule(id, null)}
          onClose={onCloseSchedule}
        />
      </Unfold>
      <Unfold open={isCategoryOpen && !completed} className="rem-under">
        <CategoryChoice
          title={title}
          value={category ?? null}
          onChoose={(next) => {
            onToggleCategory?.(id);
            onChooseCategory?.(id, next);
          }}
        />
      </Unfold>

      {!completed && (
        <OftenMoved
          reminder={reminder}
          isBusy={isOpen}
          onAddStep={onAddSub}
          onLetGo={onDeletePrimary}
          onFocusTask={onFocusTask}
        />
      )}

      <SubReminderTree
        parentId={id}
        subReminders={steps}
        isComposerOpen={isSubComposerOpen}
        parentCompleted={completed}
        onToggleSub={onToggleSub}
        onDeleteSub={onDeleteSub}
        newStep={newStep}
        onEditSub={onEditSubTitle}
        onFocusSub={onFocusTask ? (subTitle) => onFocusTask(`${title}: ${subTitle}`) : undefined}
        onCloseComposer={onCloseSubComposer}
      />
    </>
  );
}

interface WhenProps {
  reminder: ReminderItem;
  now: Date;
  place?: ListedReminder;
  above?: SaidAbove;
  postponeCount: number;
  /** Its calendar is open. */
  isOpen: boolean;
  onPress: () => void;
}

/**
 * When it is, right behind the title, and the way to change it. A late one always says its time too.
 * How often it was moved is only said once it is pressed: the list counts nothing against anybody.
 */
function When({ reminder, now, place, above, postponeCount, isOpen, onPress }: WhenProps) {
  const { completed, schedule } = reminder;

  if (completed || !place) {
    const words = inSentence(scheduleWords(schedule, now));
    const done = completed ? doneWords(reminder, now) : '';
    return (
      <>
        {words && (
          <button type="button" className="row-when" title="Edit reminder schedule" aria-expanded={isOpen} onClick={onPress}>
            {words}
          </button>
        )}
        {done && <span className="row-when">{done}</span>}
      </>
    );
  }

  const inFull = whenInFull(place, now);
  const words = place.late ? inSentence(inFull) : whenInLine(place, now, above);
  const mayMatter = place.day === null && looksImportant(reminder);
  const wasMoved = postponeCount >= 2;
  // The hint of a mouse is also what a screen reader says after the words. They are not said twice.
  const hint = [words ? !place.late && inFull : 'No day yet', wasMoved && `Moved ${postponeCount} times so far`, 'Press to change'];
  return (
    <>
      {(words || mayMatter) && (
        <button
          type="button"
          className={`row-when${place.late ? ' is-late' : ''}${words ? '' : ' is-ask'}`}
          title={hint.filter(Boolean).join('. ')}
          aria-expanded={isOpen}
          onClick={onPress}
        >
          {words || 'pick a day'}
        </button>
      )}
      {isOpen && wasMoved && <span className="tag">moved {postponeCount} times so far</span>}
      {mayMatter && <span className="tag">looks important</span>}
    </>
  );
}
