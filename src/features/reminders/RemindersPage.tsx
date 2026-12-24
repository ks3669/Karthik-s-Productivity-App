import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useOptionalAuth } from '../../core/auth/AuthContext';
import { setPendingFocusTask, setPendingHighlightTarget } from '../../core/bridge/playgroundBridge';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { Notice } from '../../core/ui/Notice';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { getCategoryAvoidanceHint } from '../../domain/reminders/avoidance';
import {
  getOverdueReminders,
  type OverdueTarget,
  type RescheduleSnapshotEntry
} from '../../domain/reminders/overdue';
import { startSprint, type SprintState } from '../../domain/reminders/sprint';
import type { ReminderItem } from '../../domain/reminders/types';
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
import { OverdueTriageBar, type TriageUndoNotice } from './components/OverdueTriageBar';
import { ReminderCard } from './components/ReminderCard';
import { ReminderResults, type CardMode, type ReminderDisplayMode } from './components/ReminderResults';
import { RemindersHeader } from './components/RemindersHeader';
import { ReminderTrashPreview } from './components/ReminderTrashPreview';
import { ReminderWindows } from './components/ReminderWindows';
import { WeeklyMirrorPanel } from './components/WeeklyMirrorPanel';
import { usePendingSprint } from './hooks/usePendingSprint';
import { useReminderDraft } from './hooks/useReminderDraft';
import { useReminderFilters } from './hooks/useReminderFilters';
import { useReminders } from './hooks/useReminders';
import './reminders.css';

const TARGET_LABELS: Record<OverdueTarget, string> = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  weekend: 'This weekend'
};

/**
 * What the model on this device does with the saved reminders by itself: it sorts the ones
 * without a category once, and it learns from the categories a person chose or refused.
 */
function useCategorySweep(
  reminders: ReminderItem[],
  scopeId: string,
  applyCategoriesBatch: ReturnType<typeof useReminders>['applyCategoriesBatch']
) {
  const [notice, setNotice] = useState<{ appliedCount: number; unsureIds: string[] } | null>(null);
  /** Goes up each time the model becomes ready, so that what waits for it runs again. */
  const [modelReadyTick, setModelReadyTick] = useState(0);
  const sweepingScopeRef = useRef<string | null>(null);
  const remindersRef = useRef(reminders);
  useEffect(() => {
    remindersRef.current = reminders;
  }, [reminders]);

  useEffect(() => {
    return subscribeBgeState((state) => {
      if (state.status === 'ready') {
        setModelReadyTick((n) => n + 1);
      }
    });
  }, []);

  // Clear any sweep banner when switching between guest and signed-in accounts.
  useEffect(() => {
    setNotice(null);
  }, [scopeId]);

  // One-time on-device V2 sweep for uncategorized reminders.
  useEffect(() => {
    if (
      !isLocalMlEnabled() ||
      hasCompletedCategorySweep(scopeId) ||
      sweepingScopeRef.current === scopeId
    ) {
      return;
    }
    const candidates = findUncategorizedForSweep(remindersRef.current);
    if (candidates.length === 0) {
      markCategorySweepCompleted(scopeId);
      return;
    }

    let cancelled = false;
    sweepingScopeRef.current = scopeId;
    const timerId = window.setTimeout(() => {
      void runLocalCategorySweep(candidates, predictLocalSchedule, () => cancelled)
        .then((res) => {
          if (res.aborted || cancelled || res.failedAll) return;
          markCategorySweepCompleted(scopeId);
          if (res.applied.length > 0) {
            applyCategoriesBatch(res.applied);
          }
          if (res.applied.length > 0 || res.unsureIds.length > 0) {
            setNotice({ appliedCount: res.applied.length, unsureIds: res.unsureIds });
          }
        })
        .finally(() => {
          if (sweepingScopeRef.current === scopeId) {
            sweepingScopeRef.current = null;
          }
        });
    }, 600);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [scopeId, modelReadyTick, applyCategoriesBatch]);

  // Lazy hybrid hydration: rebuilds local IndexedDB vectors from synced tiny feedback flags.
  useEffect(() => {
    if (!isLocalMlEnabled() || !scopeId || reminders.length === 0) return;
    let cancelled = false;
    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      void syncPersonalMemoriesFromReminders(remindersRef.current, scopeId);
    }, 1800);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [scopeId, modelReadyTick, reminders.length]);

  return { sweepNotice: notice, dismissSweepNotice: () => setNotice(null), modelReadyTick };
}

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
  const auth = useOptionalAuth();
  const scopeId = auth?.user?.id || 'guest';
  const emailFinds = useEmailReview();

  const [displayMode, setDisplayMode] = useState<ReminderDisplayMode>('list');
  const [weekOffset, setWeekOffset] = useState(0);
  const [showCompleted, setShowCompleted] = useState(true);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [openStepsId, setOpenStepsId] = useState<string | null>(null);
  const [openScheduleId, setOpenScheduleId] = useState<string | null>(null);

  const [binOpen, setBinOpen] = useState(false);
  const [mirrorOpen, setMirrorOpen] = useState(false);
  const [alertsHelpOpen, setAlertsHelpOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [ignitionId, setIgnitionId] = useState<string | null>(null);
  const [sprint, setSprint] = useState<SprintState | null>(null);
  const [triageUndo, setTriageUndo] = useState<{
    notice: TriageUndoNotice;
    snapshot: RescheduleSnapshotEntry[];
  } | null>(null);

  // A sprint asked for on Home ("Do this now") starts here once its tasks are on the page.
  usePendingSprint(
    activeReminders,
    useCallback((ids: string[]) => setSprint(startSprint(ids)), [])
  );
  const { sweepNotice, dismissSweepNotice, modelReadyTick } = useCategorySweep(
    reminders,
    scopeId,
    saved.applyCategoriesBatch
  );
  const draft = useReminderDraft(saved, recordPersonalCategoryFeedback);
  const filters = useReminderFilters({
    reminders,
    activeReminders,
    completedReminders,
    scopeId,
    modelReadyTick
  });

  useEffect(() => {
    if (binOpen) {
      void syncRecycleBinOnOpen();
    }
  }, [binOpen]);

  const { highlightedId, clearHighlight } = useScrollAndHighlight(
    'reminder',
    (id) => (id ? `[data-reminder-id="${id}"]` : '.reminder-card'),
    activeReminders.length + completedReminders.length
  );

  useEffect(() => {
    document.title = binOpen
      ? 'Recycle Bin · Reminders · Productivity Hub'
      : 'Reminders · Productivity Hub';
  }, [binOpen]);

  const overdueReminders = useMemo(() => getOverdueReminders(activeReminders), [activeReminders]);
  const weeklyMirror = useMemo(() => buildWeeklyMirror(reminders), [reminders]);

  const moveAllOverdue = (target: OverdueTarget) => {
    const snapshot = rescheduleReminders(overdueReminders.map((r) => r.id), target);
    if (snapshot.length === 0) return;
    setTriageUndo({
      notice: { count: snapshot.length, targetLabel: TARGET_LABELS[target] },
      snapshot
    });
  };

  /** Continues in the focus timer with this task in it. */
  const openInTimer = (taskTitle: string) => {
    setPendingFocusTask(taskTitle);
    onLaunchPomodoro();
  };

  const clearCategory = (id: string) => {
    const target = reminders.find((r) => r.id === id);
    let feedback: ReminderItem['categoryFeedback'] = null;
    if (target?.category) {
      feedback = { s: 'removed', c: target.category, t: Date.now() };
      void recordPersonalCategoryFeedback({
        title: target.title,
        category: target.category,
        action: 'removed',
        updatedAt: feedback.t
      });
    }
    saved.updateReminderCategory(id, null, feedback);
  };

  const moveToBin = (id: string) => {
    if (openScheduleId === id) setOpenScheduleId(null);
    if (openStepsId === id) setOpenStepsId(null);
    saved.moveReminderToTrash(id);
    setDeletingId(null);
  };

  function renderCard(rem: ReminderItem, mode: CardMode) {
    const completed = mode === 'completed';
    return (
      <ReminderCard
        key={rem.id}
        reminder={rem}
        isHighlighted={highlightedId === rem.id}
        onStopHighlight={clearHighlight}
        draggableEnabled={mode === 'active' && filters.canReorder}
        onDragStartCard={mode === 'active' ? setDraggedId : undefined}
        onDropOnCard={mode === 'active' ? (targetId) => {
          if (draggedId && draggedId !== targetId) {
            saved.reorderActiveReminders(draggedId, targetId);
          }
          setDraggedId(null);
        } : undefined}
        onEditPrimaryTitle={completed ? undefined : saved.editReminderTitle}
        isSubComposerOpen={!completed && openStepsId === rem.id}
        isScheduleOpen={openScheduleId === rem.id}
        onTogglePrimary={toggleReminder}
        onDeletePrimary={setDeletingId}
        onToggleSubComposer={(id) => {
          if (!completed) setOpenStepsId((cur) => (cur === id ? null : id));
        }}
        onCloseSubComposer={() => { if (!completed) setOpenStepsId(null); }}
        onToggleSchedule={(id) => setOpenScheduleId((cur) => (cur === id ? null : id))}
        onCloseSchedule={() => setOpenScheduleId(null)}
        onUpdateSchedule={saved.updateReminderSchedule}
        onClearCategory={clearCategory}
        onAdvanceRecurring={saved.advanceRecurringReminder}
        onAddSub={saved.addSubReminder}
        onEditSubTitle={completed ? undefined : saved.editSubReminderTitle}
        onToggleSub={saved.toggleSubReminder}
        onDeleteSub={saved.deleteSubReminder}
        onOpenNote={onOpenNote}
        onStartIgnition={completed ? undefined : (item) => setIgnitionId(item.id)}
        onFocusTask={completed ? undefined : openInTimer}
      />
    );
  }

  return (
    <section className="page" aria-label="Reminder">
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
        <div key="workspace" className="reminders fade-in">
          <ScrollPlace name="list" />
          <RemindersHeader
            sampleReminder={activeReminders[0]}
            alertsHelpOpen={alertsHelpOpen}
            onAlertsHelp={setAlertsHelpOpen}
            mirrorOpen={mirrorOpen}
            onMirror={setMirrorOpen}
          />

          <div className="rem-top">
            <AddReminder draft={draft}>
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
            <OverdueTriageBar
              overdueCount={overdueReminders.length}
              onMoveAll={moveAllOverdue}
              onDoNow={() => setSprint(startSprint(overdueReminders.map((r) => r.id)))}
              undoNotice={triageUndo?.notice ?? null}
              onUndo={() => {
                if (triageUndo) {
                  saved.undoReschedule(triageUndo.snapshot);
                  setTriageUndo(null);
                }
              }}
              onDismissUndo={() => setTriageUndo(null)}
            />
            {sweepNotice && (
              <Notice onClose={dismissSweepNotice}>
                {sweepNotice.appliedCount > 0
                  ? `Sorted ${sweepNotice.appliedCount} reminder${sweepNotice.appliedCount === 1 ? '' : 's'} into categories`
                  : 'Category sweep finished'}
                {sweepNotice.unsureIds.length > 0 && ` · ${sweepNotice.unsureIds.length} unsure`}
              </Notice>
            )}
          </div>

          {mirrorOpen && (
            <WeeklyMirrorPanel
              stats={weeklyMirror}
              onStartIgnition={(rem) => setIgnitionId(rem.id)}
              onShrink={(rem, stepTitle) => saved.addSubReminder(rem.id, stepTitle)}
              onLetGo={setDeletingId}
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

          <FilterLine
            filters={filters}
            displayMode={displayMode}
            onDisplayMode={setDisplayMode}
            onDoTogether={(ids) => setSprint(startSprint(ids))}
          />

          <ReminderResults
            displayMode={displayMode}
            weekOffset={weekOffset}
            onChangeWeekOffset={setWeekOffset}
            onSelectReminder={(id) => {
              setPendingHighlightTarget('reminder', id);
              setDisplayMode('list');
            }}
            filteredActive={filters.active}
            filteredCompleted={filters.completed}
            hasActive={activeReminders.length > 0}
            showCompleted={showCompleted}
            onToggleCompleted={() => setShowCompleted((v) => !v)}
            renderCard={renderCard}
          />

          <button type="button" onClick={() => setBinOpen(true)} className="btn btn-ghost bin-open-btn">
            <Trash2 size={15} aria-hidden="true" />
            Recycle Bin
            {saved.trashedReminders.length > 0 && <span className="count">{saved.trashedReminders.length}</span>}
          </button>
        </div>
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
        deleting={reminders.find((r) => r.id === deletingId) ?? null}
        onDelete={moveToBin}
        onCancelDelete={() => setDeletingId(null)}
      />
    </section>
  );
}
