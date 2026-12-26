import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { useOptionalAuth } from '../../core/auth/AuthContext';
import { setPendingFocusTask, setPendingHighlightTarget } from '../../core/bridge/playgroundBridge';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { Ai } from '../../core/ui/Ai';
import { Notice } from '../../core/ui/Notice';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { useHeldRows } from '../../core/ui/useHeldRows';
import { useSay } from '../../core/ui/useSay';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { useTwoPages } from '../../core/ui/useTwoPages';
import { getCategoryAvoidanceHint } from '../../domain/reminders/avoidance';
import { categoryOf, groupByDay, inOneList } from '../../domain/reminders/listGroups';
import { getOverdueReminders } from '../../domain/reminders/overdue';
import { createEmptySchedule } from '../../domain/reminders/schedule';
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
import { AddReminder } from './components/AddReminder';
import { DuplicateQuestion } from './components/DuplicateQuestion';
import { FilterLine } from './components/FilterLine';
import { ImportReview } from './components/ImportReview';
import { ListHeading } from './components/ListHeading';
import { LateOnes } from './components/LateOnes';
import { ReminderCard } from './components/ReminderCard';
import { ReminderResults, type ListLayout, type ReminderDisplayMode } from './components/ReminderResults';
import { RemindersHeader } from './components/RemindersHeader';
import { ReminderTrashPreview } from './components/ReminderTrashPreview';
import { ReminderWindows } from './components/ReminderWindows';
import { WeeklyMirrorPanel } from './components/WeeklyMirrorPanel';
import type { RenderRow } from './components/listLayouts';
import { useCategorySweep, type CategoryModel } from './hooks/useCategorySweep';
import { useLitRows } from './hooks/useLitRows';
import { useNow } from './hooks/useNow';
import { useOwnOrder } from './hooks/useOwnOrder';
import { useReminderChanges } from './hooks/useReminderChanges';
import { useReminderDraft } from './hooks/useReminderDraft';
import { useReminderFilters } from './hooks/useReminderFilters';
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

/**
 * The Reminders page. Everything the page has to remember is held here, some of it in the hooks
 * next to it. The parts of the page only show it and say what was pressed. What comes from other
 * parts of the app, such as the category helper, is brought in here and nowhere else.
 */
export function RemindersPage({
  onLaunchPomodoro,
  renderFocusCard,
  onOpenNote,
  onOpenNotes
}: {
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
  const { lit, light, unfolded, unfold } = useLitRows();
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

  const [displayMode, setDisplayMode] = useState<ReminderDisplayMode>('list');
  const [weekOffset, setWeekOffset] = useState(0);
  const [completedOpen, setCompletedOpen] = useState(false);
  /** A search shows at once what it finds among the finished ones. */
  const [foundOpen, setFoundOpen] = useState(true);

  const roomy = useTwoPages(page);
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
    openNotes: onOpenNotes
  });
  const filters = useReminderFilters({
    reminders,
    activeReminders: useMemo(() => placed.filter((one) => !one.completed), [placed]),
    completedReminders: useMemo(() => placed.filter((one) => one.completed), [placed]),
    now,
    scopeId,
    modelReadyTick
  });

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
    setDisplayMode('list');
    if (![...filters.active, ...filters.completed].some((one) => one.id === id)) {
      filters.showFilter('all');
      filters.setSearchQuery('');
    }
    if (!target.completed) return unfold([id]);
    setCompletedOpen(true);
    setFoundOpen(true);
  };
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
    document.title = binOpen
      ? 'Recycle Bin · Reminders · Productivity Hub'
      : 'Reminders · Productivity Hub';
  }, [binOpen]);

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

  /** Begins a new reminder for a day that was pressed in the calendar. */
  const addOn = (day: string | null) => {
    draft.setSchedule(day ? { ...createEmptySchedule(), date: day } : null);
    const line = page.current?.querySelector<HTMLElement>('.reminder-composer > input');
    line?.focus({ preventScroll: true });
    const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    line?.closest('.ws-stage-body')?.scrollTo({ top: 0, behavior: isStill ? 'auto' : 'smooth' });
  };

  const remove = (reminder: ReminderItem) => {
    below.leave(reminder);
    changes.remove(reminder);
  };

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

  return (
    <section
      ref={page}
      className={binOpen ? 'page' : 'page reminders spread'}
      style={{ '--way-back': `${WAY_BACK_MS}ms` } as CSSProperties}
      aria-label="Reminder"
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
          <ScrollPlace name="list" />
          <RemindersHeader
            filters={filters}
            displayMode={displayMode}
            onDisplayMode={setDisplayMode}
            activeCount={activeReminders.length}
            doneCount={completedReminders.length}
            sampleReminder={activeReminders[0]}
            alertsHelpOpen={alertsHelpOpen}
            onAlertsHelp={setAlertsHelpOpen}
            mirrorOpen={mirrorOpen}
            onMirror={setMirrorOpen}
            binCount={saved.trashedReminders.length}
            onOpenBin={() => setBinOpen(true)}
          />

          <div className="rem-top" onMouseDown={keepKeyboard}>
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
            <WeeklyMirrorPanel
              open={mirrorOpen}
              stats={weeklyMirror}
              onStartIgnition={(rem) => setIgnitionId(rem.id)}
              onShrink={(rem, step) => changes.addStep(rem.id, rem.title, step)}
              onLetGo={remove}
              onClose={() => setMirrorOpen(false)}
            />
          </div>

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

          <FilterLine filters={filters} onForgetOrder={isInOwnOrder ? changes.forgetOrder : undefined} />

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
            displayMode={displayMode}
            weekOffset={weekOffset}
            onChangeWeekOffset={setWeekOffset}
            onAddOn={addOn}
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
            roomy={roomy}
            keep={unfolded}
            completedOpen={isSearching ? foundOpen : completedOpen}
            onToggleCompleted={() => (isSearching ? setFoundOpen : setCompletedOpen)((open) => !open)}
            renderRow={renderRow}
          />

          <div className="drawer">
            <button type="button" onClick={() => setBinOpen(true)} className="btn btn-ghost bin-open-btn">
              <Trash2 size={15} aria-hidden="true" />
              Recycle Bin
              {saved.trashedReminders.length > 0 && <span className="count">{saved.trashedReminders.length}</span>}
            </button>
          </div>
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
