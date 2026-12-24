import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useOptionalAuth } from '../../core/auth/AuthContext';
import { setPendingFocusTask, setPendingHighlightTarget } from '../../core/bridge/playgroundBridge';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { Notice } from '../../core/ui/Notice';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { useSay } from '../../core/ui/useSay';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { getCategoryAvoidanceHint } from '../../domain/reminders/avoidance';
import {
  canTradePlaces,
  categoryOf,
  groupByDay,
  inOneList,
  type ListedReminder
} from '../../domain/reminders/listGroups';
import { startSprint, type SprintState } from '../../domain/reminders/sprint';
import type { ReminderCategory, ReminderItem } from '../../domain/reminders/types';
import { buildWeeklyMirror } from '../../domain/reminders/weeklyMirror';
import { useEmailReview } from '../gmail/useEmailReview';
import {
  DejaVuStrip,
  SmartScheduleChip,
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
import { FilterLine } from './components/FilterLine';
import { ImportReview } from './components/ImportReview';
import { ListHeading } from './components/ListHeading';
import { OverdueTriageBar } from './components/OverdueTriageBar';
import { ReminderCard } from './components/ReminderCard';
import { ReminderResults, type ListLayout, type ReminderDisplayMode } from './components/ReminderResults';
import { RemindersHeader } from './components/RemindersHeader';
import { ReminderTrashPreview } from './components/ReminderTrashPreview';
import { ReminderWindows } from './components/ReminderWindows';
import { WeeklyMirrorPanel } from './components/WeeklyMirrorPanel';
import type { RenderRow } from './components/listLayouts';
import { useCategorySweep, type CategoryModel } from './hooks/useCategorySweep';
import { useNow } from './hooks/useNow';
import { useOverdueTogether } from './hooks/useOverdueTogether';
import { usePendingSprint } from './hooks/usePendingSprint';
import { useReminderChanges } from './hooks/useReminderChanges';
import { useReminderDraft } from './hooks/useReminderDraft';
import { useReminderFilters } from './hooks/useReminderFilters';
import { useReminders } from './hooks/useReminders';
import { useHeldRows, useLitRows } from './hooks/useRowMoments';
import { useTwoPages } from './hooks/useTwoPages';
import './reminders.css';

/** How long a ticked row stays, so that the tick can be seen. */
const TICK_MS = 620;

type RowPart = 'date' | 'category' | 'step';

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
  onOpenNote
}: {
  onLaunchPomodoro: () => void;
  onOpenNote?: (noteId: string) => void;
}) {
  const saved = useReminders();
  const { reminders, activeReminders, completedReminders, toggleReminder, rescheduleReminders } = saved;
  const now = useNow();
  const say = useSay();
  const { lit, light, unfolded, unfold } = useLitRows();
  const { changes, shown, onItsWay } = useReminderChanges(saved, {
    say,
    light,
    learnCategory: recordPersonalCategoryFeedback
  });
  const { placed, held, hold, letGo } = useHeldRows(shown);
  const auth = useOptionalAuth();
  const scopeId = auth?.user?.id || 'guest';
  const emailFinds = useEmailReview();

  const [displayMode, setDisplayMode] = useState<ReminderDisplayMode>('list');
  const [weekOffset, setWeekOffset] = useState(0);
  const [completedOpen, setCompletedOpen] = useState(false);
  const [dragged, setDragged] = useState<ListedReminder | null>(null);
  /** What is open below a row. Only one thing at a time, so that the list stays calm. */
  const [opened, setOpened] = useState<{ id: string; part: RowPart } | null>(null);

  const page = useRef<HTMLElement>(null);
  const roomy = useTwoPages(page);
  const [binOpen, setBinOpen] = useState(false);
  const [mirrorOpen, setMirrorOpen] = useState(false);
  const [alertsHelpOpen, setAlertsHelpOpen] = useState(false);
  const [ignitionId, setIgnitionId] = useState<string | null>(null);
  const [sprint, setSprint] = useState<SprintState | null>(null);

  // A sprint asked for on Home ("Do this now") starts here once its tasks are on the page.
  usePendingSprint(
    activeReminders,
    useCallback((ids: string[]) => setSprint(startSprint(ids)), [])
  );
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
    learnCategory: recordPersonalCategoryFeedback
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
    if (target.completed) setCompletedOpen(true);
    else unfold([id]);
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

  const late = useOverdueTogether(activeReminders, saved);
  const isSearching = filters.searchQuery.trim() !== '';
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

  const tick = (reminder: ReminderItem) => {
    if (reminder.completed) letGo(reminder.id);
    else hold(reminder, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : TICK_MS);
    changes.tick(reminder);
  };

  // While the calendar is open every press counts at once, and the row stays where it is. When it
  // closes, the row goes to its new place, and that is said once.
  const closePart = () => {
    setOpened(null);
    if (opened?.part !== 'date') return;
    const before = held.get(opened.id);
    letGo(opened.id);
    if (before) changes.scheduledSince(before);
  };
  const togglePart = (reminder: ReminderItem, part: RowPart) => {
    closePart();
    if (opened?.id === reminder.id && opened.part === part) return;
    if (part === 'date') hold(reminder);
    setOpened({ id: reminder.id, part });
  };

  const remove = (reminder: ReminderItem) => {
    if (opened?.id === reminder.id) {
      setOpened(null);
      letGo(reminder.id);
    }
    changes.remove(reminder);
  };

  const renderRow: RenderRow = (listed, mode, place, above) => {
    const completed = mode === 'completed';
    // One that is held stands where it was, but it says what it is now.
    const isHeld = held.has(listed.id);
    const rem = (isHeld && find(listed.id)) || listed;
    const isTicking = !completed && rem.completed;
    const placeNow = isHeld && !isTicking ? inOneList(groupByDay([rem], now))[0] : place;
    const isMoved = isHeld && rem.schedule !== listed.schedule;
    const open = opened?.id === rem.id ? opened.part : null;
    return (
      <ReminderCard
        key={rem.id}
        reminder={rem}
        now={now}
        place={placeNow}
        above={isMoved && above !== 'category' ? undefined : above}
        isCategoryAlone={filters.filter === 'category'}
        onPressCategory={() => pressCategory(categoryOf(rem), rem.id)}
        isTicking={isTicking}
        isOnItsWay={onItsWay.has(rem.id)}
        isHighlighted={highlightedId === rem.id || lit.has(rem.id)}
        onStopHighlight={clearHighlight}
        draggableEnabled={mode === 'active' && filters.canReorder}
        onDragStartCard={() => setDragged(place ?? null)}
        canDropHere={Boolean(dragged && place && dragged !== place && canTradePlaces(dragged, place))}
        onDropOnCard={(targetId) => {
          if (dragged) changes.reorder(dragged.reminder.id, targetId);
          setDragged(null);
        }}
        onEditPrimaryTitle={completed ? undefined : saved.editReminderTitle}
        isSubComposerOpen={!completed && open === 'step'}
        isScheduleOpen={open === 'date'}
        isCategoryOpen={open === 'category'}
        onTogglePrimary={() => tick(rem)}
        onDeletePrimary={() => remove(rem)}
        onToggleSubComposer={() => togglePart(rem, 'step')}
        onCloseSubComposer={closePart}
        onToggleSchedule={() => togglePart(rem, 'date')}
        onCloseSchedule={closePart}
        onUpdateSchedule={saved.updateReminderSchedule}
        onClearCategory={() => setCategory(rem, null)}
        onToggleCategory={() => togglePart(rem, 'category')}
        onChooseCategory={(_, category) => setCategory(rem, category)}
        onAdvanceRecurring={changes.bringBack}
        onAddSub={saved.addSubReminder}
        onEditSubTitle={completed ? undefined : saved.editSubReminderTitle}
        onToggleSub={saved.toggleSubReminder}
        onDeleteSub={(_, stepId) => {
          const step = rem.subReminders.find((one) => one.id === stepId);
          if (step) changes.removeStep(rem, step);
        }}
        onOpenNote={onOpenNote}
        onStartIgnition={completed ? undefined : (item) => setIgnitionId(item.id)}
        onFocusTask={completed ? undefined : openInTimer}
      />
    );
  };

  return (
    <section ref={page} className={binOpen ? 'page' : 'page reminders spread'} aria-label="Reminder">
      {binOpen ? (
        <RecycleBinPanel
          service="reminder"
          renderPreview={(item, deletedAt) => <ReminderTrashPreview item={item} deletedAt={deletedAt} />}
          key="bin"
          items={saved.trashedReminders}
          pendingIds={saved.pendingTrashIds}
          notice={saved.trashNotice}
          onDismissNotice={saved.dismissTrashNotice}
          onRestore={(id) => void saved.restoreFromTrash(id)}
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
          />

          <div className="rem-top">
            <AddReminder draft={draft} now={now}>
              <SmartScheduleChip
                title={draft.title}
                currentSchedule={draft.schedule}
                currentCategory={draft.category}
                getCategoryHint={(category) => getCategoryAvoidanceHint(reminders, category)?.message ?? null}
                onApply={draft.takeSuggestion}
                onDismissSuggestion={draft.dismissSuggestion}
                onSuggestedCategoryChange={draft.rememberSuggestion}
              />
              <DejaVuStrip
                query={draft.title}
                reminders={reminders}
                linkedNoteId={draft.sourceNote?.noteId ?? null}
                onOpenNote={onOpenNote}
                onLinkNote={draft.setSourceNote}
                onAddAsSubtask={draft.addAsStep}
              />
            </AddReminder>
          </div>

          <div className="rem-between">
            <OverdueTriageBar
              overdueCount={late.overdueIds.length}
              onMoveAll={late.moveAll}
              onDoNow={() => setSprint(startSprint(late.overdueIds))}
              undoNotice={late.movedNotice}
              onUndo={late.undoMoved}
              onDismissUndo={late.dismissMoved}
            />
            {sweepNotice && (
              <Notice onClose={dismissSweepNotice}>
                {sweepNotice.appliedCount > 0
                  ? `Sorted ${sweepNotice.appliedCount} reminder${sweepNotice.appliedCount === 1 ? '' : 's'} into categories`
                  : 'Category sweep finished'}
                {sweepNotice.unsureIds.length > 0 && ` · ${sweepNotice.unsureIds.length} unsure`}
              </Notice>
            )}
            {mirrorOpen && (
              <WeeklyMirrorPanel
                stats={weeklyMirror}
                onStartIgnition={(rem) => setIgnitionId(rem.id)}
                onShrink={(rem, stepTitle) => saved.addSubReminder(rem.id, stepTitle)}
                onLetGo={(id) => {
                  const reminder = find(id);
                  if (reminder) remove(reminder);
                }}
                onClose={() => setMirrorOpen(false)}
              />
            )}
            {auth?.status === 'authenticated' && emailFinds.reviewState.items.length > 0 && (
              <ImportReview
                items={emailFinds.reviewState.items}
                onEdit={(id, patch) => void emailFinds.updateCandidate(id, patch)}
                onAdd={(id) => void emailFinds.approveCandidate(id)}
                onAddAll={() => void emailFinds.approveAllCandidates()}
                onDismiss={(id) => void emailFinds.dismissCandidate(id)}
                onDismissAll={() => void emailFinds.clearReviewQueue()}
              />
            )}
          </div>

          <FilterLine filters={filters} />

          <ReminderResults
            displayMode={displayMode}
            weekOffset={weekOffset}
            onChangeWeekOffset={setWeekOffset}
            onSelectReminder={(id) => {
              setPendingHighlightTarget('reminder', id);
              setDisplayMode('list');
            }}
            now={now}
            active={filters.active}
            completed={filters.completed}
            layout={layout}
            heading={
              !isSearching && ['batch', 'energy'].includes(filters.filter) && (
                <ListHeading filters={filters} onDoTogether={(ids) => setSprint(startSprint(ids))} />
              )
            }
            onShowCategory={pressCategory}
            alwaysToday={!isSearching && filters.filter === 'all'}
            onShowParts={() => filters.showFilter('today')}
            query={filters.searchQuery}
            onAddQuery={() => {
              draft.submit(filters.searchQuery);
              filters.setSearchQuery('');
            }}
            openCount={activeReminders.length}
            roomy={roomy}
            keep={unfolded}
            completedOpen={completedOpen}
            onToggleCompleted={() => setCompletedOpen((open) => !open)}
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
        onDone={toggleReminder}
        onMove={(id, target) => rescheduleReminders([id], target)}
        onKeepGoing={openInTimer}
        draft={draft}
      />
    </section>
  );
}
