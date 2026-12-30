import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useOptionalAuth } from '../../core/auth/AuthContext';
import { consumeAskedPlace, onAskedPlace, setPendingFocusTask, setPendingHighlightTarget } from '../../core/bridge/playgroundBridge';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { Ai } from '../../core/ui/Ai';
import { FindBox } from '../../core/ui/FindBox';
import { openLeaf } from '../../core/ui/leaves';
import { Notice } from '../../core/ui/Notice';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { useHeldRows } from '../../core/ui/useHeldRows';
import { useSay } from '../../core/ui/useSay';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { getCategoryAvoidanceHint } from '../../domain/reminders/avoidance';
import { categoryOf, groupByDay, inOneList } from '../../domain/reminders/listGroups';
import { getOverdueReminders } from '../../domain/reminders/overdue';
import { toIsoDate } from '../../domain/reminders/schedule';
import { startSprint, takeBackDone, type SprintState } from '../../domain/reminders/sprint';
import type { ReminderCategory, ReminderItem } from '../../domain/reminders/types';
import { buildWeeklyMirror } from '../../domain/reminders/weeklyMirror';
import { useEmailReview } from '../gmail/useEmailReview';
import {
  SuggestionLine,
  findUncategorizedForSweep,
  hasCompletedCategorySweep,
  isLocalMlEnabled,
  markCategorySweepCompleted,
  predictLocalSchedule,
  recordPersonalCategoryFeedback,
  runLocalCategorySweep,
  subscribeBgeState,
  syncPersonalMemoriesFromReminders
} from '../smartSchedule/index';
import { AddReminder, AlertsOffer } from './components/AddReminder';
import { CalendarHeader } from './components/CalendarHeader';
import { DuplicateQuestion } from './components/DuplicateQuestion';
import { FilterLine } from './components/FilterLine';
import { ImportReview } from './components/ImportReview';
import { ListHeading } from './components/ListHeading';
import { LateOnes } from './components/LateOnes';
import { PageMenu, type PageMenuProps } from './components/PageMenu';
import { ReminderCard } from './components/ReminderCard';
import { ReminderResults, type ListLayout } from './components/ReminderResults';
import { RemindersHeader } from './components/RemindersHeader';
import { ReminderTrashPreview } from './components/ReminderTrashPreview';
import { ReminderWindows } from './components/ReminderWindows';
import { WeeklyMirrorPanel } from './components/WeeklyMirrorPanel';
import type { AddingAt } from './components/WeekAgendaView';
import type { RenderRow } from './components/listLayouts';
import { ANY_DAY } from './components/calendarModel';
import { useCalendarOnShow } from './hooks/useCalendarOnShow';
import { useCategorySweep, type CategoryModel } from './hooks/useCategorySweep';
import { useLitRows } from './hooks/useLitRows';
import { useNow } from './hooks/useNow';
import { useOwnOrder } from './hooks/useOwnOrder';
import { useReminderChanges } from './hooks/useReminderChanges';
import { useReminderDraft } from './hooks/useReminderDraft';
import { useReminderFilters } from './hooks/useReminderFilters';
import { useReminderLook, type ReminderPlace } from './hooks/useReminderLook';
import { useReminders } from './hooks/useReminders';
import { useRowPart } from './hooks/useRowPart';
import { isInSight } from './utils/inSight';
import './reminders.css';

/**
 * How long a ticked row stays where it is. So long the same circle takes the tick back, and nothing below
 * moves under the finger. The ring around the circle runs out in this time.
 */
const WAY_BACK_MS = 6000;
/** Two presses on one circle that come closer than this are one press with a trembling hand. */
const ONE_PRESS_MS = 350;

/**
 * An answer goes with the first press of a double click, and the second one lands on what has come to its
 * place. Where nothing can be pressed and no words can be marked it does not take the keyboard along: the
 * letters go on in the line.
 */
const keepKeyboard = (event: MouseEvent) => {
  const on = event.target as Element;
  const hasWords = [...on.childNodes].some((part) => part.nodeType === Node.TEXT_NODE && part.textContent?.trim());
  const canBePressed = on.closest('button, a, input, textarea, select, label, [tabindex], [contenteditable]');
  if (event.detail === 2 && !hasWords && !event.currentTarget.contains(canBePressed)) event.preventDefault();
};

/** The one that somebody wants to work on now, or one step of it. `title` is what the clock shows. */
interface FocusTask {
  id: string;
  title: string;
  step?: string;
}

/** The model that knows categories, handed to the hook that uses it. */
const categoryModel: CategoryModel = {
  isOn: isLocalMlEnabled,
  watch: subscribeBgeState,
  hasSorted: hasCompletedCategorySweep,
  markSorted: markCategorySweepCompleted,
  findUnsorted: findUncategorizedForSweep,
  sort: (candidates, shouldStop) => runLocalCategorySweep(candidates, predictLocalSchedule, shouldStop),
  learnFrom: syncPersonalMemoriesFromReminders
};

const nowhere = () => {};

/**
 * The Reminders page, and the Calendar: the same reminders as a list or as days, with the same line to add one and
 * the same things that can be done with each. Everything the page has to remember is held here, some of it in the
 * hooks next to it. The parts of the page only show it and say what was pressed. What comes from other parts of the
 * app, such as the category helper, is brought in here and nowhere else.
 */
export function RemindersPage({
  isCalendar = false,
  onShow = nowhere,
  onLaunchPomodoro,
  renderFocusCard,
  onOpenNote,
  onOpenNotes
}: Partial<ReminderPlace> & {
  onLaunchPomodoro: () => void;
  /** Draws the card with the focus clock over this page. Without it "Focus" goes to the Focus Timer page. */
  renderFocusCard?: (card: {
    asked: FocusTask | null;
    reminders: ReminderItem[];
    onDone: (task: FocusTask) => void;
  }) => ReactNode;
  onOpenNote?: (noteId: string) => void;
  /** To Notes, where a note that was started here opens by itself. */
  onOpenNotes?: () => void;
}) {
  const saved = useReminders();
  const { reminders, activeReminders, completedReminders, rescheduleReminders } = saved;
  const now = useNow();
  const say = useSay();
  const { lit, light, unfolded, revealed, unfold } = useLitRows();
  const { ownOrder, giveOrder, isInOwnOrder } = useOwnOrder(reminders, now);
  const page = useRef<HTMLElement>(null);
  const { changes, shown, onItsWay } = useReminderChanges(saved, {
    say,
    light,
    inSight: (id) => isInSight(page.current, id),
    ownOrder,
    giveOrder,
    show: (id) => setPendingHighlightTarget('reminder', id),
    learnCategory: recordPersonalCategoryFeedback
  });
  const rows = useHeldRows(shown);
  const { placed, held } = rows;
  const below = useRowPart(rows, changes.scheduledSince, saved.addSubReminder);
  const auth = useOptionalAuth();
  const scopeId = auth?.user?.id || 'guest';
  const emailFinds = useEmailReview();

  const calendar = useCalendarOnShow(now);
  /** In the calendar the line to add one is only there when somebody wants it. */
  const [addingAt, setAddingAt] = useState<AddingAt | null>(null);
  const [completedOpen, setCompletedOpen] = useState(false);
  /** A search shows at once what it finds among the finished ones. */
  const [foundOpen, setFoundOpen] = useState(true);

  const [binOpen, setBinOpen] = useState(false);
  const [mirrorOpen, setMirrorOpen] = useState(false);
  const [alertsHelpOpen, setAlertsHelpOpen] = useState(false);
  const [ignitionId, setIgnitionId] = useState<string | null>(null);
  const [sprint, setSprint] = useState<SprintState | null>(null);
  const [focusOn, setFocusOn] = useState<FocusTask | null>(null);

  const { sweepNotice, dismissSweepNotice, modelReadyTick } = useCategorySweep(
    categoryModel,
    reminders,
    scopeId,
    saved.applyCategoriesBatch
  );
  const draft = useReminderDraft(saved, {
    say,
    light,
    changes,
    learnCategory: recordPersonalCategoryFeedback,
    openNotes: onOpenNotes,
    onTaken: () => setAddingAt(null)
  });
  const filters = useReminderFilters({
    reminders,
    activeReminders: useMemo(() => placed.filter((one) => !one.completed), [placed]),
    completedReminders: useMemo(() => placed.filter((one) => one.completed), [placed]),
    now,
    scopeId,
    modelReadyTick
  });
  const view = useReminderLook(page, filters, { isCalendar, onShow });
  // The menu leads from the list to the calendar and back. What was open on the one is nothing for the other.
  const [wasCalendar, setWasCalendar] = useState(isCalendar);
  if (wasCalendar !== isCalendar) {
    setWasCalendar(isCalendar);
    setBinOpen(false);
    setAddingAt(null);
  }

  useEffect(() => {
    if (binOpen) {
      void syncRecycleBinOnOpen();
    }
  }, [binOpen]);

  /** Makes sure that one reminder can be seen, wherever it stands and whatever is open now. */
  const reveal = (id: string) => {
    const target = reminders.find((one) => one.id === id);
    if (!target) return;
    setBinOpen(false);
    view.showList();
    if (![...filters.active, ...filters.completed].some((one) => one.id === id)) {
      filters.showFilter('all');
      filters.setSearchQuery('');
    }
    if (!target.completed) return unfold([id]);
    setCompletedOpen(true);
    setFoundOpen(true);
  };
  /** The same in the calendar. A search or a filter could hide it there. */
  const findOnItsDay = useEffectEvent(() => {
    const place = consumeAskedPlace();
    if (!place) return;
    setBinOpen(false);
    filters.setSearchQuery('');
    if (!filters.active.some((one) => one.id === place.id)) filters.showFilter('all');
    calendar.find(place.id, place.day);
  });
  // Before the page is painted, or it would show this month first.
  useLayoutEffect(() => {
    findOnItsDay();
    return onAskedPlace(findOnItsDay);
  }, []);
  const { highlightedId, clearHighlight } = useScrollAndHighlight(
    'reminder',
    (id) => {
      // This is asked once a link to a reminder has come in, right before it is looked for.
      if (id) reveal(id);
      return id ? `[data-reminder-id="${id}"]` : '.reminder-card';
    },
    activeReminders.length + completedReminders.length
  );

  useEffect(() => {
    const place = isCalendar ? 'Calendar' : 'Reminders';
    document.title = binOpen ? `Recycle Bin · ${place} · Productivity Hub` : `${place} · Productivity Hub`;
  }, [binOpen, isCalendar]);

  const late = useMemo(() => getOverdueReminders(activeReminders, now), [activeReminders, now]);
  const isSearching = filters.searchQuery.trim() !== '';
  useEffect(() => {
    if (!isSearching) setFoundOpen(true);
  }, [isSearching]);
  const layout = ((): ListLayout => {
    if (isSearching || ['urgent', 'energy', 'batch'].includes(filters.filter)) return 'flat';
    if (filters.sort === 'category' && filters.filter !== 'category') return 'categories';
    return filters.filter === 'today' ? 'parts' : 'days';
  })();
  const weeklyMirror = useMemo(() => buildWeeklyMirror(reminders), [reminders]);

  /** Continues in the focus timer with this task in it. */
  const openInTimer = (taskTitle: string) => {
    setPendingFocusTask(taskTitle);
    onLaunchPomodoro();
  };

  /** Opens the card with the clock. What comes behind the words of the reminder is the step it is about. */
  const focus = (reminder: ReminderItem, words: string) => {
    if (!renderFocusCard) return openInTimer(words);
    below.close();
    const step = words.startsWith(`${reminder.title}: `) ? words.slice(reminder.title.length + 2) : undefined;
    setFocusOn({ id: reminder.id, title: words, step });
  };

  const find = (id: string) => reminders.find((one) => one.id === id);

  /** Shows one category alone, from the top. Pressed again it shows everything, with this one lit. */
  const pressCategory = (category: ReminderCategory | null, from?: string) => {
    if (filters.filter === 'category' && filters.category === category) {
      filters.showFilter('all');
      if (from) setPendingHighlightTarget('reminder', from);
      return;
    }
    filters.showCategory(category);
    const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    page.current?.closest('.ws-stage-body')?.scrollTo({ top: 0, behavior: isStill ? 'auto' : 'smooth' });
  };

  const setCategory = (reminder: ReminderItem, category: ReminderCategory | null) => {
    changes.setCategory(reminder, category);
    // By category it goes to another group now, and the eye has to find it again.
    if (layout === 'categories') light([reminder.id]);
  };

  const tick = (reminder: ReminderItem, undoMore?: () => void) => {
    below.leave(reminder, reminder.completed ? 0 : WAY_BACK_MS);
    if (!reminder.completed) ticked.current.add(reminder.id);
    changes.tick(reminder, undoMore);
  };
  // Taken back from somewhere else, like the quiet line, it stands where it belongs now and waits no longer.
  const ticked = useRef(new Set<string>());
  const { letGo } = rows;
  useEffect(() => {
    for (const id of ticked.current) {
      if (reminders.some((one) => one.id === id && one.completed)) continue;
      ticked.current.delete(id);
      letGo(id);
    }
  }, [reminders, letGo]);
  const lastPress = useRef({ id: '', at: 0 });
  /** The circle of a row. Pressed once it is done, pressed again it is not. */
  const pressCircle = (reminder: ReminderItem) => {
    const { id, at } = lastPress.current;
    if (id === reminder.id && Date.now() - at < ONE_PRESS_MS) return;
    lastPress.current = { id: reminder.id, at: Date.now() };
    tick(reminder);
  };

  /** "Done" in the two minutes or in the sprint is the same as the tick in the row, so it says the same. */
  const doneInWindow = (id: string) => {
    const reminder = find(id);
    if (reminder) tick(reminder, () => setSprint((going) => going && takeBackDone(going)));
  };

  /** "Done" on the card with the clock. One that was ticked meanwhile stays ticked. */
  const doneInFocus = ({ id, step: words }: FocusTask) => {
    const reminder = find(id);
    if (!reminder || reminder.completed) return;
    if (!words) return tick(reminder);
    const step = reminder.subReminders.find((one) => one.title === words && !one.completed);
    if (!step) return;
    saved.toggleSubReminder(id, step.id);
    say(`Done: ${words}`, { undo: () => saved.toggleSubReminder(id, step.id) });
  };

  /** Words that were typed already stay in the line, for the next time it opens. */
  const stopAdding = () => {
    draft.startOn(null);
    setAddingAt(null);
  };
  /** Begins a new reminder for a day of the calendar, on the page or on the day that lies open on it. */
  const addOn = (day: string | null, at: AddingAt = 'page') => {
    // The button of a day that lies open closes the line again. The one of the card may mean another day.
    if (at !== 'page' && at === addingAt) return stopAdding();
    draft.startOn(day);
    setAddingAt(at);
    if (at !== 'page') return;
    const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    page.current?.closest('.ws-stage-body')?.scrollTo({ top: 0, behavior: isStill ? 'auto' : 'smooth' });
  };
  /** The day that is looked at, or today when that one is over or nobody has chosen any. */
  const dayToAdd = () => {
    const today = toIsoDate(now);
    const { chosen } = calendar;
    if (chosen === ANY_DAY) return null;
    return chosen && chosen > today ? chosen : today;
  };

  const remove = (reminder: ReminderItem) => {
    below.leave(reminder);
    changes.remove(reminder);
  };

  /** In the calendar a row opens the reminder on its own, on top of the days. */
  const openOn = (mode: Parameters<RenderRow>[1]) =>
    isCalendar && mode !== 'active' ? (id: string, from: HTMLElement) => openLeaf('reminder', id, from) : undefined;

  const renderRow: RenderRow = (listed, mode, place, above, isInHand) => {
    const completed = mode === 'completed';
    // One that is held stands where it was, but it says what it is now.
    const isHeld = held.has(listed.id);
    const rem = (isHeld && find(listed.id)) || listed;
    const isTicking = !completed && rem.completed;
    const placeNow = isHeld && !isTicking ? inOneList(groupByDay([rem], now))[0] : place;
    const isMoved = isHeld && rem.schedule !== listed.schedule;
    const open = below.openPart(rem.id);
    return (
      <ReminderCard
        key={rem.id}
        reminder={rem}
        now={now}
        reminders={reminders}
        place={placeNow}
        above={isMoved && above !== 'category' ? undefined : above}
        isCategoryAlone={filters.filter === 'category'}
        onPressCategory={() => pressCategory(categoryOf(rem), rem.id)}
        isTicking={isTicking}
        isOnItsWay={onItsWay.has(rem.id)}
        isHighlighted={highlightedId === rem.id || lit.has(rem.id)}
        onStopHighlight={clearHighlight}
        canMove={Boolean(place) && mode === 'active' && filters.canMove && !rem.completed}
        isInHand={isInHand}
        onEditPrimaryTitle={completed ? undefined : saved.editReminderTitle}
        onOpen={openOn(mode)}
        isSubComposerOpen={!completed && open === 'step'}
        isScheduleOpen={open === 'date'}
        isCategoryOpen={open === 'category'}
        onTogglePrimary={() => pressCircle(rem)}
        onDeletePrimary={() => remove(rem)}
        onToggleSubComposer={() => below.toggle(rem, 'step')}
        onCloseSubComposer={below.close}
        newStep={below.step}
        onToggleSchedule={() => below.toggle(rem, 'date')}
        onCloseSchedule={below.close}
        onUpdateSchedule={saved.updateReminderSchedule}
        onClearCategory={() => setCategory(rem, null)}
        onToggleCategory={() => below.toggle(rem, 'category')}
        onChooseCategory={(_, category) => setCategory(rem, category)}
        onAdvanceRecurring={() => {
          below.leave(rem);
          changes.bringBack(rem.id);
        }}
        onAddSub={saved.addSubReminder}
        onEditSubTitle={completed ? undefined : saved.editSubReminderTitle}
        onToggleSub={saved.toggleSubReminder}
        onDeleteSub={(_, stepId) => {
          const step = rem.subReminders.find((one) => one.id === stepId);
          if (step) changes.removeStep(rem, step);
        }}
        onOpenNote={onOpenNote}
        onStartIgnition={
          completed
            ? undefined
            : () => {
                below.close();
                setIgnitionId(rem.id);
              }
        }
        onFocusTask={completed ? undefined : (words) => focus(rem, words)}
      />
    );
  };

  const menu: PageMenuProps = {
    filterChoice: view.filterChoice,
    sampleReminder: activeReminders[0],
    alertsHelpOpen,
    onAlertsHelp: setAlertsHelpOpen,
    mirrorOpen,
    onMirror: setMirrorOpen,
    binCount: saved.trashedReminders.length,
    onOpenBin: () => setBinOpen(true)
  };
  const addLine = (
    <AddReminder draft={draft} now={now} reminders={reminders}>
      <DuplicateQuestion
        conflict={draft.duplicate}
        line={draft.title}
        reminders={reminders}
        now={now}
        onAsk={() => draft.setScheduleOpen(false)}
        onKeepExisting={draft.answerDuplicate.keepExisting}
        onUseIncoming={draft.answerDuplicate.takeNew}
        onKeepBoth={draft.answerDuplicate.keepBoth}
        onCancel={draft.answerDuplicate.cancel}
      />
      <SuggestionLine
        title={draft.title}
        reminders={reminders}
        schedule={draft.schedule}
        category={draft.category}
        linkedNoteId={draft.sourceNote?.noteId}
        getCategoryHint={(category) => getCategoryAvoidanceHint(reminders, category)?.message ?? null}
        onTakeCategory={draft.takeCategory}
        onDismissCategory={draft.dismissCategory}
        onShowCategory={draft.rememberSuggestion}
        onOpenNote={onOpenNote}
        onLinkNote={draft.setSourceNote}
        onAddAsStep={draft.addAsStep}
      />
    </AddReminder>
  );
  const lineInCalendar = <LineInCalendar onClose={stopAdding}>{addLine}</LineInCalendar>;
  const look = { list: 'reminders fills one-column', split: 'reminders spread', agenda: 'reminders calendar' }[view.look];

  const drawTop = () =>
    isCalendar ? (
      <CalendarHeader
        calendar={calendar}
        now={now}
        isAdding={addingAt === 'page'}
        onAdd={() => (addingAt === 'page' ? stopAdding() : addOn(dayToAdd()))}
      >
        {filters.canSearch && (
          <FindBox isSign value={filters.searchQuery} onChange={filters.setSearchQuery} label="Search reminders" />
        )}
        <PageMenu {...menu} />
      </CalendarHeader>
    ) : (
      <RemindersHeader
        filters={filters}
        view={view}
        activeCount={activeReminders.length}
        doneCount={completedReminders.length}
        {...menu}
      />
    );
  /** What wants something from somebody waits on the list. The calendar only shows the days. */
  const drawWaiting = () =>
    !isCalendar && (
      <div className="rem-between">
        <LateOnes
          count={late.length}
          onDoNow={() => setSprint(startSprint(late.map(({ id }) => id)))}
          onMoveAll={(target) => changes.moveTogether(late, target)}
        />
        {sweepNotice && <SweepNotice {...sweepNotice} onClose={dismissSweepNotice} />}
        {auth?.status === 'authenticated' && emailFinds.reviewState.items.length > 0 && (
          <ImportReview
            items={emailFinds.reviewState.items}
            now={now}
            say={say}
            onEdit={(id, change) => void emailFinds.updateCandidate(id, change)}
            onAdd={emailFinds.approveCandidate}
            onAddAll={emailFinds.approveAllCandidates}
            onDismiss={emailFinds.dismissCandidate}
            onDismissAll={emailFinds.clearReviewQueue}
          />
        )}
      </div>
    );
  const drawLine = () => {
    if (!isCalendar) return addLine;
    if (addingAt === 'page') return lineInCalendar;
    // The line has closed with the reminder it made, and this is about that one.
    return !addingAt && draft.offersAlerts && <AlertsOffer onClose={draft.dismissAlertsOffer} />;
  };

  return (
    <section
      ref={page}
      className={binOpen ? 'page' : `page ${look}`}
      style={{ '--way-back': `${WAY_BACK_MS}ms` } as CSSProperties}
      aria-label={isCalendar ? 'Calendar' : 'Reminder'}
    >
      {binOpen ? (
        <RecycleBinPanel
          service="reminder"
          renderPreview={(item, deletedAt) => <ReminderTrashPreview item={item} now={now} deletedAt={deletedAt} />}
          key="bin"
          items={saved.trashedReminders}
          pendingIds={saved.pendingTrashIds}
          notice={saved.trashNotice}
          onDismissNotice={saved.dismissTrashNotice}
          onRestore={(id) => {
            const reminder = saved.trashedReminders.find((one) => one.id === id);
            if (reminder) void changes.putBack(reminder);
          }}
          onDeletePermanently={(id, forcePurge) => void saved.deletePermanently(id, forcePurge)}
          onBack={() => {
            saved.dismissTrashNotice();
            setBinOpen(false);
          }}
        />
      ) : (
        <>
          <ScrollPlace key={view.look === 'agenda' ? 'calendar' : 'list'} name={view.look === 'agenda' ? 'calendar' : 'list'} />
          {drawTop()}

          <div className="rem-top" onMouseDown={keepKeyboard}>
            {drawLine()}
            <WeeklyMirrorPanel
              open={mirrorOpen}
              stats={weeklyMirror}
              onStartIgnition={(rem) => setIgnitionId(rem.id)}
              onShrink={(rem, step) => changes.addStep(rem.id, rem.title, step)}
              onLetGo={remove}
              onClose={() => setMirrorOpen(false)}
            />
          </div>

          {drawWaiting()}

          {view.showsFilters && (
            <FilterLine filters={filters} onForgetOrder={isInOwnOrder ? changes.forgetOrder : undefined} />
          )}

          <ReminderResults
            page={page}
            carrying={{
              say,
              onLift: below.close,
              onPutDown: (id, becomes, beside) => {
                changes.putDown(id, becomes, beside);
                unfold([id]);
              },
              show: (id) => light([id])
            }}
            look={view.look}
            calendar={calendar}
            onAddOn={addOn}
            addingAt={addingAt}
            addLine={lineInCalendar}
            now={now}
            active={filters.active}
            completed={filters.completed}
            layout={layout}
            ownOrder={ownOrder}
            heading={
              ['batch', 'energy'].includes(filters.filter) && (
                <ListHeading filters={filters} onDoTogether={(ids) => setSprint(startSprint(ids))} />
              )
            }
            onShowCategory={pressCategory}
            alwaysToday={!isSearching && filters.filter === 'all'}
            needsDay={filters.filter === 'scheduled'}
            onShowParts={() => filters.showFilter('today')}
            query={filters.searchQuery}
            onAddQuery={() => {
              draft.submit(filters.searchQuery);
              filters.setSearchQuery('');
            }}
            isElsewhere={filters.isElsewhere}
            onLookEverywhere={() => filters.showFilter('all')}
            openCount={activeReminders.length}
            keep={unfolded}
            revealed={revealed}
            completedOpen={isSearching ? foundOpen : completedOpen}
            onToggleCompleted={() => (isSearching ? setFoundOpen : setCompletedOpen)((open) => !open)}
            renderRow={renderRow}
          />
        </>
      )}

      <ReminderWindows
        activeReminders={activeReminders}
        ignitionReminder={activeReminders.find((r) => r.id === ignitionId) ?? null}
        onCloseIgnition={() => setIgnitionId(null)}
        sprint={sprint}
        onSprint={setSprint}
        onDone={doneInWindow}
        onMove={(id, target) => rescheduleReminders([id], target)}
        onKeepGoing={openInTimer}
      />
      {renderFocusCard?.({ asked: focusOn, reminders: activeReminders, onDone: doneInFocus })}
    </section>
  );
}

/** The line to add one, in the calendar. It has the keyboard at once, and goes away with Escape or the button that opened it. */
function LineInCalendar({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const line = box.current;
    const from = document.activeElement;
    line?.querySelector<HTMLElement>('.reminder-composer > input')?.focus({ preventScroll: true });
    return () => {
      if (line?.contains(document.activeElement) && from instanceof HTMLElement) from.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div
      ref={box}
      className="cal-line-to-add fade-in"
      onKeyDown={(event) => {
        // The choice of a day and a question that are open in it hear Escape first.
        const isBusy = box.current?.querySelector('.reminder-composer > .unfold.is-on, .doubles.is-on');
        if (event.key !== 'Escape' || event.defaultPrevented || isBusy) return;
        event.stopPropagation();
        onClose();
      }}
    >
      {children}
    </div>
  );
}

function SweepNotice({ appliedCount, unsureIds, onClose }: {
  appliedCount: number;
  unsureIds: string[];
  onClose: () => void;
}) {
  return (
    <Notice bare onClose={onClose}>
      {appliedCount > 0 ? (
        <Ai>
          Sorted {appliedCount} reminder{appliedCount === 1 ? '' : 's'} into categories
        </Ai>
      ) : (
        'Category sweep finished'
      )}
      {unsureIds.length > 0 && ` · ${unsureIds.length} unsure`}
    </Notice>
  );
}
