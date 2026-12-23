import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellOff, CalendarClock, CalendarDays, List, Mic, Rows3, Square, Trash2, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useOptionalAuth } from '../../core/auth/AuthContext';
import { setPendingFocusTask, setPendingHighlightTarget } from '../../core/bridge/playgroundBridge';
import { createRemindersSearchIndex } from '../../core/search/searchEngine';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { useSpeechToText } from '../../core/voice/useSpeechToText';
import { parseSpokenReminder } from '../../core/voice/voiceCleaner';
import { useEmailReview } from '../gmail/useEmailReview';
import {
  DejaVuStrip,
  SmartScheduleChip,
  findUncategorizedForSweep,
  hasCompletedCategorySweep,
  isLocalMlEnabled,
  listDejaVuVectors,
  markCategorySweepCompleted,
  predictLocalSchedule,
  recordPersonalCategoryFeedback,
  runLocalCategorySweep,
  subscribeBgeState,
  syncPersonalMemoriesFromReminders
} from '../smartSchedule/index';
import { getCategoryAvoidanceHint } from '../../domain/reminders/avoidance';
import { getBatchClusters } from '../../domain/reminders/batchMode';
import { planDay } from '../../domain/reminders/dayPlan';
import { evaluateDuplicateReminder } from '../../domain/reminders/dedupe';
import { getEnergyMatches } from '../../domain/reminders/energyMatch';
import { buildWeeklyMirror } from '../../domain/reminders/weeklyMirror';
import { occursOnDate } from '../../domain/reminders/occurrence';
import {
  getOverdueReminders,
  type OverdueTarget,
  type RescheduleSnapshotEntry
} from '../../domain/reminders/overdue';
import { parseReminderDraft } from '../../domain/reminders/parseReminder';
import { formatScheduleSummary, hasActiveSchedule, toIsoDate } from '../../domain/reminders/schedule';
import { startSprint, type SprintState } from '../../domain/reminders/sprint';
import { ExportChoices } from '../../core/export/ExportChoices';
import { DeleteConfirmModal } from '../../core/ui/DeleteConfirmModal';
import { Overlay } from '../../core/ui/Dialog';
import { MoreMenu } from '../../core/ui/MoreMenu';
import { Notice } from '../../core/ui/Notice';
import { PageHeader } from '../../core/ui/PageHeader';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import {
  DuplicateConflictModal,
  type PendingDuplicateConflict
} from './components/DuplicateConflictModal';
import { OverdueTriageBar, type TriageUndoNotice } from './components/OverdueTriageBar';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { ReminderTrashPreview } from './components/ReminderTrashPreview';
import { AlertsControls, DesktopAlertsHelp } from './components/AlertsControls';
import { useReminderAlerts } from './components/ReminderAlertsContext';
import { ImportReview } from './components/ImportReview';
import { ReminderCard } from './components/ReminderCard';
import { QuickSprint } from './components/QuickSprint';
import { SchedulePicker } from './components/SchedulePicker';
import { TwoMinuteIgnition } from './components/TwoMinuteIgnition';
import { WeeklyMirrorPanel } from './components/WeeklyMirrorPanel';
import { TagDropdown } from './components/TagDropdown';
import { getDesktopAlertsState } from './utils/alertPlan';
import { ReminderResults, type CardMode, type ReminderDisplayMode } from './components/ReminderResults';
import { usePendingSprint } from './hooks/usePendingSprint';
import { useReminders } from './hooks/useReminders';
import './reminders.css';
import {
  REMINDER_CATEGORY_LABELS,
  type ReminderCategory,
  type ReminderItem,
  type ReminderSchedule,
  type ReminderTag
} from '../../domain/reminders/types';

type ReminderFilter = 'all' | 'today' | 'urgent' | 'scheduled' | 'energy' | 'batch';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'urgent', label: 'Urgent' },
  { id: 'scheduled', label: 'Scheduled' }
] as const;

const BATCH_REASONS: Record<string, string> = {
  fuzzy: 'Grouped by shared word or similar spelling',
  semantic: 'Grouped by meaning, on this device',
  category: 'Grouped by category'
};

export function RemindersPage({
  onLaunchPomodoro,
  onOpenNote
}: {
  onLaunchPomodoro: () => void;
  onOpenNote?: (noteId: string) => void;
}) {
  const {
    reminders,
    activeReminders,
    completedReminders,
    trashedReminders,
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice,
    addReminder,
    mergeDuplicateReminder,
    restoreOriginalReminder,
    editReminderTitle,
    editSubReminderTitle,
    reorderActiveReminders,
    updateReminderSchedule,
    updateReminderCategory,
    applyCategoriesBatch,
    rescheduleReminders,
    undoReschedule,
    advanceRecurringReminder,
    toggleReminder,
    moveReminderToTrash,
    restoreFromTrash,
    deletePermanently,
    addSubReminder,
    toggleSubReminder,
    deleteSubReminder
  } = useReminders();

  const [draftTitle, setDraftTitle] = useState('');
  const [draftTag, setDraftTag] = useState<ReminderTag>('General');
  const [draftCategory, setDraftCategory] = useState<ReminderCategory | null>(null);
  const [draftSourceNote, setDraftSourceNote] = useState<{ noteId: string; noteTitle: string } | null>(null);
  const [draftSchedule, setDraftSchedule] = useState<ReminderSchedule | null>(null);
  const [composerSchedOpen, setComposerSchedOpen] = useState(false);

  const [activeFilter, setActiveFilter] = useState<ReminderFilter>('all');
  const [displayMode, setDisplayMode] = useState<ReminderDisplayMode>('list');
  const [weekOffset, setWeekOffset] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const [openSubComposerId, setOpenSubComposerId] = useState<string | null>(null);
  const [openCardScheduleId, setOpenCardScheduleId] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(true);
  const auth = useOptionalAuth();
  const isAuthenticated = auth?.status === 'authenticated';
  const {
    reviewState,
    updateCandidate,
    approveCandidate,
    approveAllCandidates,
    dismissCandidate,
    clearReviewQueue
  } = useEmailReview();

  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [binOpen, setBinOpen] = useState(false);
  const [triageUndo, setTriageUndo] = useState<{
    notice: TriageUndoNotice;
    snapshot: RescheduleSnapshotEntry[];
  } | null>(null);
  const [sweepNotice, setSweepNotice] = useState<{
    appliedCount: number;
    unsureIds: string[];
  } | null>(null);
  const [mirrorOpen, setMirrorOpen] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [dismissedBatchIds, setDismissedBatchIds] = useState<Set<string>>(() => new Set());
  const [ignitionReminderId, setIgnitionReminderId] = useState<string | null>(null);
  const [sprint, setSprint] = useState<SprintState | null>(null);
  // A sprint asked for on Home ("Do this now") starts here once its tasks are on the page.
  usePendingSprint(
    activeReminders,
    useCallback((ids: string[]) => setSprint(startSprint(ids)), [])
  );
  const [subtaskNotice, setSubtaskNotice] = useState<{
    childTitle: string;
    parentTitle: string;
  } | null>(null);
  const [autoParseNotice, setAutoParseNotice] = useState<{
    id: string;
    rawTitle: string;
    savedTitle: string;
    schedSummary: string;
  } | null>(null);
  const [dupNotice, setDupNotice] = useState<string | null>(null);
  const [desktopAlertsHelpOpen, setDesktopAlertsHelpOpen] = useState(false);
  const [pendingDuplicate, setPendingDuplicate] = useState<
    (PendingDuplicateConflict & {
      category: ReminderCategory | null;
      sourceNote: { noteId: string; noteTitle: string } | null;
      feedback: ReminderItem['categoryFeedback'];
    }) | null
  >(null);
  useEffect(() => {
    if (!subtaskNotice) return;
    const timerId = window.setTimeout(() => setSubtaskNotice(null), 5000);
    return () => window.clearTimeout(timerId);
  }, [subtaskNotice]);
  useEffect(() => {
    if (!autoParseNotice) return;
    const timerId = window.setTimeout(() => setAutoParseNotice(null), 8000);
    return () => window.clearTimeout(timerId);
  }, [autoParseNotice]);
  useEffect(() => {
    if (!dupNotice) return;
    const timerId = window.setTimeout(() => setDupNotice(null), 6000);
    return () => window.clearTimeout(timerId);
  }, [dupNotice]);
  const [localMlReadyTick, setLocalMlReadyTick] = useState(0);
  const [semanticVectors, setSemanticVectors] = useState<Map<string, Float32Array>>(() => new Map());
  const sweepingScopeRef = useRef<string | null>(null);
  const lastSuggestedCatRef = useRef<{ title: string; category: ReminderCategory } | null>(null);
  const draftField = useRef<HTMLInputElement>(null);
  const draftFeedbackRef = useRef<ReminderItem['categoryFeedback']>(null);
  const remindersRef = useRef(reminders);
  useEffect(() => {
    remindersRef.current = reminders;
  }, [reminders]);

  useEffect(() => {
    return subscribeBgeState((state) => {
      if (state.status === 'ready') {
        setLocalMlReadyTick((n) => n + 1);
      }
    });
  }, []);

  const scopeId = auth?.user?.id || 'guest';

  // Clear any sweep banner when switching between guest and signed-in accounts.
  useEffect(() => {
    setSweepNotice(null);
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
            setSweepNotice({ appliedCount: res.applied.length, unsureIds: res.unsureIds });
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
  }, [scopeId, localMlReadyTick, applyCategoriesBatch]);

  const voice = useSpeechToText({
    continuous: false,
    onInterim: (interim) => {
      setDraftTitle(interim.slice(0, 140));
    },
    onFinal: (spoken) => {
      const parsed = parseSpokenReminder(spoken);
      if (parsed.title) {
        setDraftTitle(parsed.title);
      }
      if (parsed.date || parsed.time) {
        setDraftSchedule({
          date: parsed.date || toIsoDate(new Date()),
          time: parsed.time,
          repeat: 'none'
        });
      }
      if (parsed.tag !== 'General') {
        setDraftTag(parsed.tag);
      }
    }
  });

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
  }, [scopeId, localMlReadyTick, reminders.length]);

  useEffect(() => {
    if (binOpen) {
      void syncRecycleBinOnOpen();
    }
  }, [binOpen]);

  const { highlightedId: highlightedReminderId, clearHighlight } = useScrollAndHighlight(
    'reminder',
    (id) => (id ? `[data-reminder-id="${id}"]` : '.reminder-card'),
    activeReminders.length + completedReminders.length
  );

  const { permission, alertsEnabled, macBridgeConnected, enableAlerts, toggleAlertsMuted } = useReminderAlerts();

  useEffect(() => {
    document.title = binOpen
      ? 'Recycle Bin · Reminders · Productivity Hub'
      : 'Reminders · Productivity Hub';
  }, [binOpen]);

  const remindersSearchIndex = useMemo(
    () => createRemindersSearchIndex(reminders),
    [reminders]
  );

  const matchedSearchIds = useMemo(
    () => (searchQuery.trim() ? remindersSearchIndex.searchIds(searchQuery) : null),
    [remindersSearchIndex, searchQuery]
  );

  const overdueReminders = useMemo(
    () => getOverdueReminders(activeReminders),
    [activeReminders]
  );

  // "Today" means the same here as on Home: late, due today, or marked Today.
  const todayIds = useMemo(() => {
    const plan = planDay(activeReminders, new Date());
    return new Set([...plan.earlier, ...plan.today].map((task) => task.reminder.id));
  }, [activeReminders]);

  const energyMatches = useMemo(
    () => getEnergyMatches(reminders),
    [reminders]
  );

  // Reuse already-computed on-device Déjà Vu vectors for semantic batching (zero extra inference).
  useEffect(() => {
    let cancelled = false;
    void listDejaVuVectors(scopeId).then((rows) => {
      if (cancelled) return;
      const map = new Map<string, Float32Array>();
      for (const row of rows) {
        if (row.kind === 'reminder' && row.itemId && row.vector) {
          map.set(row.itemId, row.vector);
        }
      }
      setSemanticVectors(map);
    });
    return () => {
      cancelled = true;
    };
  }, [scopeId, localMlReadyTick, activeReminders.length]);

  const batchClusters = useMemo(
    () => getBatchClusters(activeReminders, { semanticVectors }),
    [activeReminders, semanticVectors]
  );

  const visibleBatchClusters = useMemo(
    () => batchClusters.filter((c) => !dismissedBatchIds.has(c.id)),
    [batchClusters, dismissedBatchIds]
  );

  const activeBatchCluster = useMemo(() => {
    if (activeFilter !== 'batch' || !selectedBatchId) return null;
    return batchClusters.find((c) => c.id === selectedBatchId) ?? null;
  }, [activeFilter, batchClusters, selectedBatchId]);

  const weeklyMirror = useMemo(
    () => buildWeeklyMirror(reminders),
    [reminders]
  );

  useEffect(() => {
    if (activeFilter === 'energy' && (!energyMatches || energyMatches.matchedIds.size === 0)) {
      setActiveFilter('all');
    }
    if (
      activeFilter === 'batch' &&
      (!selectedBatchId || !batchClusters.some((c) => c.id === selectedBatchId))
    ) {
      setActiveFilter('all');
      setSelectedBatchId(null);
    }
  }, [activeFilter, energyMatches, batchClusters, selectedBatchId]);

  const handleBulkMoveOverdue = (target: OverdueTarget) => {
    const ids = overdueReminders.map((r) => r.id);
    const snapshot = rescheduleReminders(ids, target);
    if (snapshot.length === 0) return;
    const targetLabel =
      target === 'today' ? 'Today' : target === 'tomorrow' ? 'Tomorrow' : 'This weekend';
    setTriageUndo({
      notice: { count: snapshot.length, targetLabel },
      snapshot
    });
  };

  const filteredActive = useMemo(() => {
    return activeReminders.filter((rem) => {
      if (activeFilter === 'today' && rem.tag !== 'Today' && !todayIds.has(rem.id)) return false;
      if (activeFilter === 'urgent' && rem.tag !== 'Urgent') return false;
      if (activeFilter === 'scheduled' && !hasActiveSchedule(rem.schedule)) return false;
      if (activeFilter === 'energy' && !energyMatches?.matchedIds.has(rem.id)) return false;
      if (activeFilter === 'batch' && !activeBatchCluster?.matchedIds.has(rem.id)) return false;
      if (matchedSearchIds && !matchedSearchIds.has(rem.id)) return false;
      return true;
    });
  }, [activeFilter, activeReminders, todayIds, energyMatches, activeBatchCluster, matchedSearchIds]);

  const filteredCompleted = useMemo(() => {
    if (activeFilter === 'energy' || activeFilter === 'batch') return [];
    const today = new Date();
    return completedReminders.filter((rem) => {
      if (activeFilter === 'today' && rem.tag !== 'Today' && !occursOnDate(rem.schedule, today)) return false;
      if (activeFilter === 'urgent' && rem.tag !== 'Urgent') return false;
      if (activeFilter === 'scheduled' && !hasActiveSchedule(rem.schedule)) return false;
      if (matchedSearchIds && !matchedSearchIds.has(rem.id)) return false;
      return true;
    });
  }, [activeFilter, completedReminders, matchedSearchIds]);

  const canDragReorder = activeFilter === 'all' && !searchQuery.trim() && filteredActive.length > 1;

  const draftSchedSummary = formatScheduleSummary(draftSchedule);
  const draftHasSched = hasActiveSchedule(draftSchedule);
  const pendingDeleteReminder: ReminderItem | null =
    pendingDeleteId ? reminders.find((r) => r.id === pendingDeleteId) ?? null : null;
  const ignitionReminder: ReminderItem | null =
    ignitionReminderId ? activeReminders.find((r) => r.id === ignitionReminderId) ?? null : null;

  const resetComposer = () => {
    draftFeedbackRef.current = null;
    lastSuggestedCatRef.current = null;
    setDraftTitle('');
    setDraftTag('General');
    setDraftCategory(null);
    setDraftSourceNote(null);
    setDraftSchedule(null);
    setComposerSchedOpen(false);
  };

  const submitDraft = () => {
    const cleanTitle = draftTitle.trim();
    if (!cleanTitle) return;
    const parsed = !draftSchedule ? parseReminderDraft(cleanTitle) : null;
    const finalTitle = parsed ? parsed.title : cleanTitle;
    const finalSchedule = draftSchedule ?? parsed?.schedule ?? null;
    const finalTag =
      draftTag !== 'General' ? draftTag : (parsed?.tag ?? draftTag);
    let feedback = draftFeedbackRef.current ?? null;
    const lastSug = lastSuggestedCatRef.current;
    // Record soft `ignored` signal when a category suggestion was visible
    // for this exact title and the user submitted without clicking Apply or Dismiss.
    if (!feedback && !draftCategory && lastSug && lastSug.title === cleanTitle) {
      feedback = { s: 'ignored', c: lastSug.category, t: Date.now() };
      void recordPersonalCategoryFeedback({
        title: finalTitle,
        category: lastSug.category,
        action: 'ignored',
        updatedAt: feedback.t
      });
    }
    const createdFeedback = feedback;
    const decision = evaluateDuplicateReminder(reminders, {
      title: finalTitle,
      schedule: finalSchedule
    });

    if (decision.kind === 'conflict') {
      setPendingDuplicate({
        existing: decision.existing,
        reason: decision.reason,
        incoming: {
          title: finalTitle,
          rawTitle: parsed?.rawTitle ?? cleanTitle,
          tag: finalTag,
          schedule: finalSchedule
        },
        category: draftCategory,
        sourceNote: draftSourceNote,
        feedback: createdFeedback
      });
      return;
    }

    if (decision.kind === 'auto-replace') {
      mergeDuplicateReminder(decision.existing.id, {
        schedule: decision.nextSchedule,
        tag: finalTag,
        category: draftCategory,
        sourceNote: draftSourceNote,
        categoryFeedback: createdFeedback
      });
      setAutoParseNotice(null);
      const schedText = formatScheduleSummary(decision.nextSchedule);
      if (decision.reason === 'same-schedule') {
        setDupNotice(`“${decision.existing.title}” is already in your list.`);
      } else if (decision.reason === 'newer-date') {
        setDupNotice(
          `Updated “${decision.existing.title}” from an older date to ${schedText}.`
        );
      } else if (decision.reason === 'more-info') {
        setDupNotice(
          `Updated existing “${decision.existing.title}” to ${schedText}.`
        );
      } else {
        setDupNotice(
          `Kept existing “${decision.existing.title}”${schedText ? ` (${schedText})` : ''}.`
        );
      }
      resetComposer();
      return;
    }

    setDupNotice(null);
    const createdId = addReminder(
      finalTitle,
      finalTag,
      finalSchedule,
      draftCategory,
      draftSourceNote,
      createdFeedback
    );
    if (createdId && parsed?.schedule && parsed.didStrip) {
      setAutoParseNotice({
        id: createdId,
        rawTitle: parsed.rawTitle,
        savedTitle: finalTitle,
        schedSummary: formatScheduleSummary(parsed.schedule)
      });
    } else {
      setAutoParseNotice(null);
    }
    resetComposer();
  };

  /** Leaves the chosen batch and shows every reminder again. */
  const leaveBatch = () => {
    setActiveFilter('all');
    setSelectedBatchId(null);
  };

  /** Continues in the focus timer with this task in it. */
  const openInTimer = (taskTitle: string) => {
    setPendingFocusTask(taskTitle);
    onLaunchPomodoro();
  };

  function renderCard(rem: ReminderItem, mode: CardMode) {
    const completed = mode === 'completed';
    return (
      <ReminderCard
        key={rem.id}
        reminder={rem}
        isHighlighted={highlightedReminderId === rem.id}
        onStopHighlight={clearHighlight}
        draggableEnabled={mode === 'active' && canDragReorder}
        onDragStartCard={mode === 'active' ? setDraggedId : undefined}
        onDropOnCard={mode === 'active' ? (targetId) => {
          if (draggedId && draggedId !== targetId) {
            reorderActiveReminders(draggedId, targetId);
          }
          setDraggedId(null);
        } : undefined}
        onEditPrimaryTitle={completed ? undefined : editReminderTitle}
        isSubComposerOpen={!completed && openSubComposerId === rem.id}
        isScheduleOpen={openCardScheduleId === rem.id}
        onTogglePrimary={toggleReminder}
        onDeletePrimary={setPendingDeleteId}
        onToggleSubComposer={(id) => {
          if (!completed) setOpenSubComposerId((cur) => (cur === id ? null : id));
        }}
        onCloseSubComposer={() => { if (!completed) setOpenSubComposerId(null); }}
        onToggleSchedule={(id) =>
          setOpenCardScheduleId((cur) => (cur === id ? null : id))
        }
        onCloseSchedule={() => setOpenCardScheduleId(null)}
        onUpdateSchedule={updateReminderSchedule}
        onClearCategory={(id) => {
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
          updateReminderCategory(id, null, feedback);
        }}
        onAdvanceRecurring={advanceRecurringReminder}
        onAddSub={addSubReminder}
        onEditSubTitle={completed ? undefined : editSubReminderTitle}
        onToggleSub={toggleSubReminder}
        onDeleteSub={deleteSubReminder}
        onOpenNote={onOpenNote}
        onStartIgnition={completed ? undefined : (rem) => setIgnitionReminderId(rem.id)}
        onFocusTask={completed ? undefined : openInTimer}
      />
    );
  }

  const hasDraft = Boolean(draftTitle.trim()) || draftHasSched;

  return (
    <m.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="page"
      aria-label="Reminder"
    >
      <AnimatePresence mode="wait">
        {binOpen ? (
          <RecycleBinPanel
            service="reminder"
            renderPreview={(item, deletedAt) => <ReminderTrashPreview item={item} deletedAt={deletedAt} />}
            key="bin"
            items={trashedReminders}
            pendingIds={pendingTrashIds}
            notice={trashNotice}
            onDismissNotice={dismissTrashNotice}
            onRestore={(id) => void restoreFromTrash(id)}
            onDeletePermanently={(id, forcePurge) => void deletePermanently(id, forcePurge)}
            onBack={() => {
              dismissTrashNotice();
              setBinOpen(false);
            }}
          />
        ) : (
          <m.div
            key="workspace"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="reminders"
          >
            <ScrollPlace name="list" />
            <PageHeader title="Reminders">
              {!alertsEnabled && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={toggleAlertsMuted}
                  aria-label="Turn alerts back on"
                  title="Alerts are muted. Turn them back on"
                >
                  <BellOff size={17} aria-hidden="true" />
                </button>
              )}
              <MoreMenu label="More">
                {(close) => (
                  <>
                    <AlertsControls
                      sampleReminder={activeReminders[0]}
                      helpOpen={desktopAlertsHelpOpen}
                      onToggleHelp={() => setDesktopAlertsHelpOpen((open) => !open)}
                    />
                    {desktopAlertsHelpOpen && (
                      <DesktopAlertsHelp onClose={() => setDesktopAlertsHelpOpen(false)} />
                    )}
                    <div className="menu-line" />
                    <button
                      type="button"
                      className="menu-item"
                      aria-pressed={mirrorOpen}
                      onClick={() => {
                        setMirrorOpen((open) => !open);
                        close();
                      }}
                    >
                      <Rows3 size={16} aria-hidden="true" />
                      <span>Weekly Mirror</span>
                    </button>
                    <div className="menu-line" />
                    <ExportChoices label="Download all reminders" scope="reminders" onDone={close} />
                  </>
                )}
              </MoreMenu>
            </PageHeader>

            <div className="rem-top">
              <form
                className="field-box reminder-composer"
                data-filled={hasDraft}
                onSubmit={(e) => {
                  e.preventDefault();
                  submitDraft();
                  // The Add button leaves with the words, so the keyboard goes on in the field. On a
                  // phone that would bring back the letters on the screen.
                  if (!window.matchMedia?.('(pointer: coarse)').matches) draftField.current?.focus();
                }}
              >
                <input
                  ref={draftField}
                  type="text"
                  maxLength={140}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder={
                    voice.listening ? 'Listening…' : 'Add a reminder, like “Call the dentist tomorrow 3pm”'
                  }
                  aria-label="New primary reminder"
                />

                <button
                  type="button"
                  onClick={() => voice.toggle()}
                  aria-pressed={voice.listening}
                  aria-label={voice.listening ? 'Stop voice dictation' : 'Dictate reminder by voice'}
                  title={
                    !voice.supported
                      ? 'On-device dictation unavailable in this browser'
                      : voice.listening
                        ? 'Stop listening'
                        : 'Dictate a reminder on this device'
                  }
                  className={`icon-btn voice-mic-icon-btn${voice.supported ? '' : ' is-unsupported'}`}
                >
                  {voice.listening ? <Square size={14} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
                </button>

                <button
                  type="button"
                  aria-expanded={composerSchedOpen}
                  aria-label="Schedule reminder date, time and repeat"
                  title="Date, time and repeat"
                  onClick={() => setComposerSchedOpen((v) => !v)}
                  className={`composer-sched-btn ${draftHasSched ? 'chip is-active' : 'icon-btn'}`}
                >
                  <CalendarClock size={draftHasSched ? 15 : 17} aria-hidden="true" />
                  {draftHasSched && <span className="truncate">{draftSchedSummary}</span>}
                </button>

                {/* How important it is, and the button to save: only once there is something to save. */}
                {hasDraft && (
                  <>
                    <TagDropdown value={draftTag} onChange={setDraftTag} />
                    <button type="submit" className="btn btn-primary">
                      Add
                    </button>
                  </>
                )}
              </form>

              {(draftCategory || draftSourceNote) && (
                <div className="rem-picked">
                  {draftCategory && (
                    <span className="chip chip-fill">
                      <span className="dot" data-kind={draftCategory} aria-hidden="true" />
                      {REMINDER_CATEGORY_LABELS[draftCategory]}
                      <button
                        type="button"
                        className="rem-picked-clear"
                        onClick={() => {
                          setDraftCategory(null);
                          draftFeedbackRef.current = null;
                        }}
                        aria-label="Clear selected category"
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                  {draftSourceNote && (
                    <span className="chip chip-fill">
                      <span className="truncate">Linked: {draftSourceNote.noteTitle}</span>
                      <button
                        type="button"
                        className="rem-picked-clear"
                        onClick={() => setDraftSourceNote(null)}
                        aria-label="Clear linked note"
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                </div>
              )}

              <AnimatePresence>
                {composerSchedOpen && (
                  <SchedulePicker
                    value={draftSchedule}
                    onChange={(next) => setDraftSchedule(next)}
                    onClear={() => setDraftSchedule(null)}
                    onClose={() => setComposerSchedOpen(false)}
                  />
                )}
              </AnimatePresence>

              <SmartScheduleChip
                title={draftTitle}
                currentSchedule={draftSchedule}
                currentCategory={draftCategory}
                getCategoryHint={(cat) => getCategoryAvoidanceHint(reminders, cat)?.message ?? null}
                onApply={(next) => {
                  if (next.schedule !== undefined) {
                    setDraftSchedule(next.schedule);
                    setComposerSchedOpen(false);
                  }
                  if (next.category !== undefined) {
                    setDraftCategory(next.category);
                    if (next.category) {
                      const nowMs = Date.now();
                      draftFeedbackRef.current = { s: 'applied', c: next.category, t: nowMs };
                      lastSuggestedCatRef.current = null;
                      void recordPersonalCategoryFeedback({
                        title: draftTitle,
                        category: next.category,
                        action: 'applied',
                        updatedAt: nowMs
                      });
                    }
                  }
                }}
                onDismissSuggestion={(category) => {
                  lastSuggestedCatRef.current = null;
                  if (category) {
                    void recordPersonalCategoryFeedback({
                      title: draftTitle,
                      category,
                      action: 'dismissed'
                    });
                  }
                }}
                onSuggestedCategoryChange={(category) => {
                  const cleanTitle = draftTitle.trim();
                  lastSuggestedCatRef.current =
                    category && cleanTitle ? { title: cleanTitle, category } : null;
                }}
              />
              <DejaVuStrip
                query={draftTitle}
                reminders={reminders}
                linkedNoteId={draftSourceNote?.noteId ?? null}
                onOpenNote={onOpenNote}
                onLinkNote={(note) => setDraftSourceNote(note)}
                onAddAsSubtask={(parentId, parentTitle) => {
                  const cleanTitle = draftTitle.trim();
                  if (!cleanTitle) return;
                  if (!reminders.some((r) => r.id === parentId && !r.completed)) return;
                  addSubReminder(parentId, cleanTitle);
                  resetComposer();
                  setSubtaskNotice({ childTitle: cleanTitle, parentTitle });
                }}
              />

              {dupNotice && (
                <Notice onClose={() => setDupNotice(null)} closeLabel="Dismiss duplicate notice">
                  {dupNotice}
                </Notice>
              )}
              {autoParseNotice && (
                <Notice
                  onClose={() => setAutoParseNotice(null)}
                  closeLabel="Dismiss schedule confirmation"
                  actions={
                    <>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          restoreOriginalReminder(autoParseNotice.id, autoParseNotice.rawTitle);
                          setAutoParseNotice(null);
                        }}
                      >
                        Keep original
                      </button>
                      {alertsEnabled && getDesktopAlertsState(permission, macBridgeConnected) === 'ask' && (
                        <button type="button" className="btn btn-ghost" onClick={() => void enableAlerts()}>
                          Enable desktop alerts
                        </button>
                      )}
                    </>
                  }
                >
                  Saved &ldquo;{autoParseNotice.savedTitle}&rdquo;
                  {autoParseNotice.schedSummary && ` for ${autoParseNotice.schedSummary}`}
                </Notice>
              )}
              {subtaskNotice && (
                <Notice onClose={() => setSubtaskNotice(null)} closeLabel="Dismiss sub-task confirmation">
                  Added &ldquo;{subtaskNotice.childTitle}&rdquo; as a sub-task under &ldquo;
                  {subtaskNotice.parentTitle}&rdquo;
                </Notice>
              )}
              {(voice.listening || voice.error) && (
                <Notice
                  error={Boolean(voice.error)}
                  onClose={voice.error ? voice.clearError : undefined}
                >
                  {voice.error ||
                    (voice.interimText
                      ? `Hearing: “${voice.interimText}”`
                      : 'Listening… say the task and when, like “Pay the bill tomorrow 7pm”')}
                </Notice>
              )}

              <OverdueTriageBar
                overdueCount={overdueReminders.length}
                onMoveAll={handleBulkMoveOverdue}
                onDoNow={() => setSprint(startSprint(overdueReminders.map((r) => r.id)))}
                undoNotice={triageUndo?.notice ?? null}
                onUndo={() => {
                  if (triageUndo) {
                    undoReschedule(triageUndo.snapshot);
                    setTriageUndo(null);
                  }
                }}
                onDismissUndo={() => setTriageUndo(null)}
              />

              {sweepNotice && (
                <Notice onClose={() => setSweepNotice(null)}>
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
                onStartIgnition={(rem) => setIgnitionReminderId(rem.id)}
                onShrink={(rem, stepTitle) => {
                  addSubReminder(rem.id, stepTitle);
                }}
                onLetGo={(id) => setPendingDeleteId(id)}
                onClose={() => setMirrorOpen(false)}
              />
            )}

            {isAuthenticated && reviewState.items.length > 0 && (
              <ImportReview
                items={reviewState.items}
                onEdit={(id, patch) => void updateCandidate(id, patch)}
                onAdd={(id) => void approveCandidate(id)}
                onAddAll={() => void approveAllCandidates()}
                onDismiss={(id) => void dismissCandidate(id)}
                onDismissAll={() => void clearReviewQueue()}
              />
            )}

            <div className="rem-toolbar">
              <div className="rem-filters" role="tablist" aria-label="Filter reminders">
                {FILTERS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeFilter === tab.id}
                    onClick={() => {
                      setActiveFilter(tab.id);
                      setSelectedBatchId(null);
                    }}
                    className={`chip${activeFilter === tab.id ? ' is-active' : ''}`}
                  >
                    {tab.label}
                  </button>
                ))}
                {energyMatches && energyMatches.matchedIds.size > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeFilter === 'energy'}
                    title={`Your ${energyMatches.windowLabel} sweet spot: ${energyMatches.topLabels.join(' & ')}`}
                    onClick={() => {
                      setActiveFilter('energy');
                      setSelectedBatchId(null);
                    }}
                    className={`chip${activeFilter === 'energy' ? ' is-active' : ''}`}
                  >
                    Match my energy
                  </button>
                )}
              </div>
              {(reminders.length > 0 || searchQuery.length > 0) && (
                <input
                  type="text"
                  role="searchbox"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search"
                  aria-label="Search reminders"
                  className="field rem-search"
                />
              )}

              <div className="seg" role="group" aria-label="Reminders layout">
                <button
                  type="button"
                  aria-pressed={displayMode === 'list'}
                  aria-label="List"
                  title="List"
                  onClick={() => setDisplayMode('list')}
                >
                  <List size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-pressed={displayMode === 'agenda'}
                  aria-label="Calendar"
                  title="Calendar"
                  onClick={() => setDisplayMode('agenda')}
                >
                  <CalendarDays size={16} aria-hidden="true" />
                </button>
              </div>

              {visibleBatchClusters.length > 0 && (
                <div className="rem-batches" role="region" aria-label="Batch mode suggestions">
                  <span>Do together</span>
                  {visibleBatchClusters.map((cluster) => {
                    const isActive = activeFilter === 'batch' && selectedBatchId === cluster.id;
                    return (
                      <button
                        key={cluster.id}
                        type="button"
                        className="chip"
                        aria-pressed={isActive}
                        title={BATCH_REASONS[cluster.kind] ?? 'Grouped by place or action'}
                        onClick={() => {
                          if (isActive) {
                            leaveBatch();
                          } else {
                            setSelectedBatchId(cluster.id);
                            setActiveFilter('batch');
                          }
                        }}
                      >
                        {cluster.count} {cluster.label}
                      </button>
                    );
                  })}
                  {activeFilter === 'batch' && filteredActive.length > 0 && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setSprint(startSprint(filteredActive.map((r) => r.id)))}
                    >
                      Do these now
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    title="Dismiss"
                    aria-label="Dismiss batch suggestions"
                    onClick={() => {
                      if (activeFilter === 'batch') leaveBatch();
                      setDismissedBatchIds((prev) => {
                        const next = new Set(prev);
                        for (const c of visibleBatchClusters) next.add(c.id);
                        return next;
                      });
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {activeFilter === 'energy' && energyMatches && (
              <Notice
                actions={
                  <button type="button" className="btn btn-ghost" onClick={() => setActiveFilter('all')}>
                    Show all
                  </button>
                }
              >
                Your {energyMatches.windowLabel} sweet spot: {energyMatches.topLabels.join(' & ')} (based on{' '}
                {energyMatches.sampleCount} completed tasks)
              </Notice>
            )}

            <ReminderResults
              displayMode={displayMode}
              weekOffset={weekOffset}
              onChangeWeekOffset={setWeekOffset}
              onSelectReminder={(id) => {
                setPendingHighlightTarget('reminder', id);
                setDisplayMode('list');
              }}
              filteredActive={filteredActive}
              filteredCompleted={filteredCompleted}
              hasActive={activeReminders.length > 0}
              showCompleted={showCompleted}
              onToggleCompleted={() => setShowCompleted((v) => !v)}
              renderCard={renderCard}
            />

            <button type="button" onClick={() => setBinOpen(true)} className="btn btn-ghost bin-open-btn">
              <Trash2 size={15} aria-hidden="true" />
              Recycle Bin
              {trashedReminders.length > 0 && <span className="count">{trashedReminders.length}</span>}
            </button>
          </m.div>
        )}
      </AnimatePresence>

      <Overlay>
        <AnimatePresence>
          {ignitionReminder && (
            <TwoMinuteIgnition
              reminder={ignitionReminder}
              onComplete={(id) => toggleReminder(id)}
              onKeepGoing={openInTimer}
              onClose={() => setIgnitionReminderId(null)}
            />
          )}
          {sprint && (
            <QuickSprint
              key="quick-sprint"
              sprint={sprint}
              reminders={activeReminders}
              onChange={setSprint}
              onDone={(id) => toggleReminder(id)}
              onMove={(id, target) => {
                rescheduleReminders([id], target);
              }}
              onKeepGoing={openInTimer}
              onClose={() => setSprint(null)}
            />
          )}
          {pendingDuplicate && (
            <DuplicateConflictModal
              conflict={pendingDuplicate}
              onKeepExisting={() => {
                setDupNotice(`Kept existing “${pendingDuplicate.existing.title}”.`);
                setPendingDuplicate(null);
                resetComposer();
              }}
              onUseIncoming={() => {
                mergeDuplicateReminder(pendingDuplicate.existing.id, {
                  schedule: pendingDuplicate.incoming.schedule,
                  tag: pendingDuplicate.incoming.tag,
                  category: pendingDuplicate.category,
                  sourceNote: pendingDuplicate.sourceNote,
                  categoryFeedback: pendingDuplicate.feedback
                });
                const schedText = formatScheduleSummary(pendingDuplicate.incoming.schedule);
                setDupNotice(
                  `Updated “${pendingDuplicate.existing.title}”${schedText ? ` to ${schedText}` : ''}.`
                );
                setPendingDuplicate(null);
                resetComposer();
              }}
              onKeepBoth={() => {
                addReminder(
                  pendingDuplicate.incoming.title,
                  pendingDuplicate.incoming.tag,
                  pendingDuplicate.incoming.schedule,
                  pendingDuplicate.category,
                  pendingDuplicate.sourceNote,
                  pendingDuplicate.feedback
                );
                setDupNotice(`Kept both reminders for “${pendingDuplicate.incoming.title}”.`);
                setPendingDuplicate(null);
                resetComposer();
              }}
              onCancel={() => setPendingDuplicate(null)}
            />
          )}
          {pendingDeleteReminder && (
            <DeleteConfirmModal
              kind="reminder"
              onCancel={() => setPendingDeleteId(null)}
              onConfirm={() => {
                if (openCardScheduleId === pendingDeleteReminder.id) {
                  setOpenCardScheduleId(null);
                }
                if (openSubComposerId === pendingDeleteReminder.id) {
                  setOpenSubComposerId(null);
                }
                moveReminderToTrash(pendingDeleteReminder.id);
                setPendingDeleteId(null);
              }}
            >
              <ReminderTrashPreview item={pendingDeleteReminder} />
            </DeleteConfirmModal>
          )}
        </AnimatePresence>
      </Overlay>
    </m.section>
  );
}
