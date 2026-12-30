import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, ChevronRight, FileText, Plus, Timer, Trash2 } from 'lucide-react';
import { setPendingFocusTask } from '../../core/bridge/playgroundBridge';
import { InLeaf } from '../../core/ui/LeafPlaces';
import { closeLeaf, isOpenLeaf, leafKey, openLeaf } from '../../core/ui/leaves';
import { MoreMenu } from '../../core/ui/MoreMenu';
import { Unfold } from '../../core/ui/Unfold';
import { useCloseOutside } from '../../core/ui/useCloseOutside';
import { doneWords, scheduleWords, whenInFull } from '../../domain/reminders/inWords';
import { groupByDay, inOneList } from '../../domain/reminders/listGroups';
import { LONGEST_TITLE } from '../../domain/reminders/title';
import { REMINDER_CATEGORY_LABELS, type ReminderItem } from '../../domain/reminders/types';
import { Rename } from './components/Rename';
import { SchedulePicker } from './components/SchedulePicker';
import { SubReminderTree } from './components/SubReminderTree';
import type { SharedReminders } from './useHomeReminders';
import './reminders.css';
import './opened.css';

interface OpenedReminderProps {
  /** The leaf it stands in. */
  at: string;
  id: string;
  isLeaving: boolean;
  reminders: SharedReminders;
  /** Two minutes with this one. */
  onStart: (id: string) => void;
  /** To its place in the list, with everything that can be done there. */
  onOpenInList: (id: string) => void;
  /** To its day (YYYY-MM-DD) in the calendar. */
  onShowInCalendar: (id: string, day: string) => void;
  onOpenTimer: () => void;
}

/** One reminder, on its own: when it is, its steps, the note it came from, and a button to begin. */
export function OpenedReminder({ at, id, isLeaving, reminders, onStart, onOpenInList, onShowInCalendar, onOpenTimer }: OpenedReminderProps) {
  const { all, isRead } = reminders;
  const now = all.find((one) => one.id === id);
  // While it shrinks away it still shows what was on it, also when it was just deleted.
  const [last, setLast] = useState(now);
  if (now && now !== last) setLast(now);
  const isGone = isRead && !now;
  useEffect(() => {
    if (isGone && !isLeaving && isOpenLeaf(at)) closeLeaf();
  }, [isGone, isLeaving, at]);

  const reminder = now ?? last;
  if (!reminder) return null;
  return (
    <InLeaf
      at={at}
      name={reminder.title}
      ends={
        <>
          <button
            type="button"
            className="icon-btn"
            aria-label="Open in Reminders"
            title="Open in Reminders"
            onClick={() => onOpenInList(id)}
          >
            <ArrowUpRight size={19} aria-hidden="true" />
          </button>
          <MoreMenu label={`More for: ${reminder.title}`}>
            {(close) => (
              <>
                {!reminder.completed && (
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      setPendingFocusTask(reminder.title);
                      onOpenTimer();
                    }}
                  >
                    <Timer size={16} aria-hidden="true" />
                    <span>Focus on it with the timer</span>
                  </button>
                )}
                <button
                  type="button"
                  className="menu-item is-danger"
                  onClick={() => {
                    close();
                    reminders.edit.remove(reminder);
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </>
            )}
          </MoreMenu>
        </>
      }
    >
      <Words reminder={reminder} reminders={reminders} isLeaving={isLeaving} onStart={onStart} onShowInCalendar={onShowInCalendar} />
    </InLeaf>
  );
}

function Words({ reminder, reminders: { now, all, tick, edit }, isLeaving, onStart, onShowInCalendar }: {
  reminder: ReminderItem;
} & Pick<OpenedReminderProps, 'reminders' | 'isLeaving' | 'onStart' | 'onShowInCalendar'>) {
  const { id, title, completed, schedule, subReminders: steps, sourceNoteId: note } = reminder;
  /** How it was when its calendar opened. That is what is said when it closes. */
  const [before, setBefore] = useState<ReminderItem | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const typed = useRef('');
  const ticked = steps.filter((step) => step.completed).length;

  const closeCalendar = () => {
    if (before) edit.scheduledSince(before);
    setBefore(null);
  };
  /** Words in the field are never thrown away by closing it. */
  const closeField = () => {
    if (typed.current.trim()) edit.addStep(id, typed.current);
    typed.current = '';
    setIsAdding(false);
  };
  // As in the list: a press beside it or Escape closes what is open, and so does everything that leads away from here.
  const isOpen = isAdding || before !== null;
  const closeBoth = ({ isQuiet = false } = {}) => {
    closeField();
    if (isQuiet) setBefore(null);
    else closeCalendar();
  };
  useCloseOutside(isOpen, (part) => part.matches('.sub-composer, .opened-calendar, .opened-when, .opened-add'), closeBoth);
  const latest = useRef(closeBoth);
  useLayoutEffect(() => {
    latest.current = closeBoth;
  });
  useEffect(() => {
    if (isLeaving) latest.current();
  }, [isLeaving]);
  useEffect(() => {
    const leavePage = () => latest.current();
    window.addEventListener('pagehide', leavePage, true);
    return () => {
      window.removeEventListener('pagehide', leavePage, true);
      leavePage();
    };
  }, []);

  return (
    <div className={`opened reminders${completed ? ' is-done' : ''}`}>
      <div className="opened-head">
        <input
          type="checkbox"
          className="tick"
          checked={completed}
          aria-label={`Toggle reminder: ${title}`}
          onChange={() => tick(reminder)}
        />
        <h1 className="leaf-title" data-leaf-title>
          <Rename
            words={title}
            label="Edit reminder title"
            max={LONGEST_TITLE}
            className="opened-title"
            onSave={completed ? undefined : (next) => edit.rename(id, next)}
          />
        </h1>
      </div>

      <Info
        reminder={reminder}
        now={now}
        isOpen={before !== null}
        onPress={() => (before ? closeCalendar() : setBefore(reminder))}
        onShowInCalendar={onShowInCalendar}
      />
      <Unfold open={before !== null} className="opened-calendar">
        <SchedulePicker
          reminders={all}
          reminderId={id}
          value={schedule ?? null}
          onChange={(next) => edit.schedule(id, next)}
          onClear={() => edit.schedule(id, null)}
          onClose={closeCalendar}
        />
      </Unfold>

      <section className="opened-part" aria-label="Steps">
        {steps.length > 0 && (
          <h2 className="section-label">
            Steps <span className="count">{ticked} of {steps.length} done</span>
          </h2>
        )}
        <SubReminderTree
          parentId={id}
          subReminders={steps}
          isComposerOpen={isAdding}
          parentCompleted={completed}
          onToggleSub={edit.tickStep}
          onEditSub={edit.renameStep}
          onDeleteSub={(_, stepId) => {
            const step = steps.find((one) => one.id === stepId);
            if (step) edit.removeStep(reminder, step);
          }}
          newStep={{ words: () => typed.current, write: (words) => { typed.current = words; } }}
          onCloseComposer={closeField}
        />
        {!completed && !isAdding && (
          <button type="button" className="btn plain opened-add" onClick={() => setIsAdding(true)}>
            <Plus size={16} aria-hidden="true" />
            Add a step
          </button>
        )}
      </section>

      {note && (
        <section className="opened-part" aria-label="From your notes">
          <h2 className="section-label">From your notes</h2>
          <button type="button" className="opened-note" data-opens={leafKey('note', note)} onClick={() => openLeaf('note', note)}>
            <FileText size={18} aria-hidden="true" />
            <span data-leaf-words>{reminder.sourceNoteTitle || 'Linked note'}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </section>
      )}

      {!completed && (
        <div className="opened-start">
          <button type="button" className="btn btn-primary" data-opens={leafKey('start')} onClick={() => onStart(id)}>
            Start now
          </button>
        </div>
      )}
    </div>
  );
}

/** When it is and what kind of thing. A press on the day changes it, and the sign behind it leads there. */
function Info({ reminder, now, isOpen, onPress, onShowInCalendar }: {
  reminder: ReminderItem;
  now: Date;
  isOpen: boolean;
  onPress: () => void;
} & Pick<OpenedReminderProps, 'onShowInCalendar'>) {
  const { id, completed, category, tag, schedule } = reminder;
  const [item] = useMemo(() => inOneList(groupByDay([reminder], now)), [reminder, now]);
  /** One that comes again has many days. This is the one it speaks of. */
  const day = completed ? null : item?.day;
  const when = completed ? doneWords(reminder, now) : item && day ? whenInFull(item, now) : scheduleWords(schedule, now);
  return (
    <div className="opened-info">
      <button
        type="button"
        className={`opened-when${item?.late ? ' is-late' : ''}`}
        aria-expanded={isOpen}
        title={completed ? undefined : 'Press to change'}
        disabled={completed}
        onClick={onPress}
      >
        {when || 'Pick a day'}
      </button>
      {day && (
        <button
          type="button"
          className="icon-btn opened-place"
          aria-label="Show in Calendar"
          title="Show in Calendar"
          onClick={() => onShowInCalendar(id, day)}
        >
          <CalendarDays size={18} aria-hidden="true" />
        </button>
      )}
      {tag === 'Urgent' && <span className="tag"><i className="dot" data-kind="Urgent" aria-hidden="true" />Urgent</span>}
      {category && <span className="tag"><i className="dot" data-kind={category} aria-hidden="true" />{REMINDER_CATEGORY_LABELS[category]}</span>}
    </div>
  );
}
