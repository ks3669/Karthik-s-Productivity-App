import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  CalendarClock,
  CalendarDays,
  Check,
  Layers,
  List,
  Mail,
  Mic,
  Pencil,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-react';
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
import { evaluateDuplicateReminder } from '../../domain/reminders/dedupe';
import { getEnergyMatches } from '../../domain/reminders/energyMatch';
import { buildWeeklyMirror } from '../../domain/reminders/weeklyMirror';
import {
  getOverdueReminders,
  type OverdueTarget,
  type RescheduleSnapshotEntry
} from '../../domain/reminders/overdue';
import { parseReminderDraft } from '../../domain/reminders/parseReminder';
import { formatScheduleSummary, hasActiveSchedule, toIsoDate } from '../../domain/reminders/schedule';
import { ExportMenu } from '../../core/export/ExportMenu';
import { ThemeToggle } from '../../core/theme/ThemeToggle';
import { BackButton } from '../../core/ui/BackButton';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { DeleteConfirmModal } from '../../core/ui/DeleteConfirmModal';
import {
  DuplicateConflictModal,
  type PendingDuplicateConflict
} from './components/DuplicateConflictModal';
import { OverdueTriageBar, type TriageUndoNotice } from './components/OverdueTriageBar';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { ReminderTrashPreview } from './components/ReminderTrashPreview';
import { useReminderAlerts } from './components/ReminderAlertsContext';
import { ReminderCard } from './components/ReminderCard';
import { SchedulePicker } from './components/SchedulePicker';
import { TwoMinuteIgnition } from './components/TwoMinuteIgnition';
import { WeeklyMirrorPanel } from './components/WeeklyMirrorPanel';
import { TagDropdown } from './components/TagDropdown';
import { WeekAgendaView } from './components/WeekAgendaView';
import { useReminders } from './hooks/useReminders';
import {
  REMINDER_CATEGORY_LABELS,
  type ReminderCategory,
  type ReminderItem,
  type ReminderSchedule,
  type ReminderTag
} from '../../domain/reminders/types';

type ReminderFilter = 'all' | 'today' | 'urgent' | 'scheduled' | 'energy' | 'batch';
type ReminderDisplayMode = 'list' | 'agenda';

export function RemindersPage({
  onBackHome,
  onLaunchPomodoro,
  onOpenNote
}: {
  onBackHome: () => void;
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

  const [editingCandidateId, setEditingCandidateId] = useState<string | null>(null);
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

  const {
    permission,
    alertsEnabled,
    macBridgeConnected,
    enableAlerts,
    toggleAlertsMuted,
    triggerTestAlert
  } = useReminderAlerts();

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
      target === 'today' ? 'Today' : target === 'tomorrow' ? 'Tomorrow' : 'This Weekend';
    setTriageUndo({
      notice: { count: snapshot.length, targetLabel },
      snapshot
    });
  };

  const filteredActive = useMemo(() => {
    return activeReminders.filter((rem) => {
      if (activeFilter === 'today' && rem.tag !== 'Today') return false;
      if (activeFilter === 'urgent' && rem.tag !== 'Urgent') return false;
      if (activeFilter === 'scheduled' && !hasActiveSchedule(rem.schedule)) return false;
      if (activeFilter === 'energy' && !energyMatches?.matchedIds.has(rem.id)) return false;
      if (activeFilter === 'batch' && !activeBatchCluster?.matchedIds.has(rem.id)) return false;
      if (matchedSearchIds && !matchedSearchIds.has(rem.id)) return false;
      return true;
    });
  }, [activeFilter, activeReminders, energyMatches, activeBatchCluster, matchedSearchIds]);

  const filteredCompleted = useMemo(() => {
    if (activeFilter === 'energy' || activeFilter === 'batch') return [];
    return completedReminders.filter((rem) => {
      if (activeFilter === 'today' && rem.tag !== 'Today') return false;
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

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="w-full flex flex-col items-center"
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
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: 0.13, ease: 'easeOut' }}
            className="w-full flex flex-col items-center"
          >
            <div className={`service-shell reminder-shell${displayMode === 'agenda' ? ' max-w-[960px]' : ' max-w-[740px]'}`}>
              <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
                <div className="flex items-center gap-3">
                  <BackButton label="Home" onClick={onBackHome} />
                  <h1 className="service-heading text-[1.45rem] font-bold text-white tracking-tight">
                    Reminders
                  </h1>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="service-stat-pill">
                    {activeReminders.length} active &middot; {completedReminders.length} done
                  </span>
                  {permission !== 'granted' && !macBridgeConnected ? (
                    <button
                      type="button"
                      onClick={() => void enableAlerts()}
                      title={
                        permission === 'denied'
                          ? 'Alerts blocked in browser'
                          : 'Enable desktop alerts'
                      }
                      className="alerts-pill-btn"
                    >
                      <Bell size={13} aria-hidden="true" />
                      <span>{permission === 'denied' ? 'Alerts Blocked' : 'Enable Alerts'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={toggleAlertsMuted}
                      aria-pressed={alertsEnabled}
                      title={
                        macBridgeConnected
                          ? 'Mac background alerts active'
                          : 'Toggle desktop alerts'
                      }
                      className={`alerts-pill-btn${alertsEnabled ? ' active' : ''}`}
                    >
                      {alertsEnabled ? (
                        <Bell size={13} aria-hidden="true" />
                      ) : (
                        <BellOff size={13} aria-hidden="true" />
                      )}
                      <span>
                        {alertsEnabled
                          ? macBridgeConnected
                            ? 'Mac Alerts On'
                            : 'Alerts On'
                          : 'Alerts Muted'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => triggerTestAlert(activeReminders[0])}
                    title="Preview alert"
                    className="alerts-test-btn"
                  >
                    Test Alert
                  </button>
                  <ExportMenu mode="reminders" themeScope="reminder" />
                  <ThemeToggle service="reminder" />
                </div>
              </div>

              <OverdueTriageBar
                overdueCount={overdueReminders.length}
                onMoveAll={handleBulkMoveOverdue}
                undoNotice={triageUndo?.notice ?? null}
                onUndo={() => {
                  if (triageUndo) {
                    undoReschedule(triageUndo.snapshot);
                    setTriageUndo(null);
                  }
                }}
                onDismissUndo={() => setTriageUndo(null)}
              />

              <form
                className="reminder-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleanTitle = draftTitle.trim();
                  if (!cleanTitle) return;
                  const parsed = !draftSchedule ? parseReminderDraft(cleanTitle) : null;
                  const finalTitle = parsed ? parsed.title : cleanTitle;
                  const finalSchedule = draftSchedule ?? parsed?.schedule ?? null;
                  const finalTag =
                    draftTag !== 'General' ? draftTag : (parsed?.tag ?? draftTag);
                  let feedback = draftFeedbackRef.current ?? null;
                  const lastSug = lastSuggestedCatRef.current;
                  // Record soft `ignored` signal when a pink category suggestion was visible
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
                  const resetComposer = () => {
                    draftFeedbackRef.current = null;
                    lastSuggestedCatRef.current = null;
                    setDraftTitle('');
                    setDraftCategory(null);
                    setDraftSourceNote(null);
                    setDraftSchedule(null);
                    setComposerSchedOpen(false);
                  };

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
                      setDupNotice(`Already in your list — merged “${decision.existing.title}”.`);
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
                }}
              >
                <input
                  type="text"
                  maxLength={140}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder={
                    voice.listening
                      ? 'Listening...'
                      : 'Try: "Call dentist tomorrow 3pm" or "Pay rent every month"'
                  }
                  aria-label="New primary reminder"
                  className="reminder-input"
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
                  className={`voice-mic-icon-btn${voice.listening ? ' is-listening' : ''}${!voice.supported ? ' is-unsupported' : ''}`}
                >
                  {voice.listening ? <Square size={14} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
                </button>

                <button
                  type="button"
                  aria-expanded={composerSchedOpen}
                  aria-label="Schedule reminder date, time and repeat"
                  onClick={() => setComposerSchedOpen((v) => !v)}
                  className={`composer-sched-btn${draftHasSched ? ' has-sched' : ''}${composerSchedOpen ? ' open' : ''}`}
                >
                  <CalendarClock size={15} aria-hidden="true" />
                  <span>{draftHasSched ? draftSchedSummary : 'Schedule'}</span>
                </button>

                <TagDropdown value={draftTag} onChange={setDraftTag} />

                <button type="submit" className="reminder-add-btn">
                  + Add
                </button>
              </form>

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
                  draftFeedbackRef.current = null;
                  lastSuggestedCatRef.current = null;
                  setDraftTitle('');
                  setDraftCategory(null);
                  setDraftSourceNote(null);
                  setDraftSchedule(null);
                  setComposerSchedOpen(false);
                  setSubtaskNotice({ childTitle: cleanTitle, parentTitle });
                }}
              />
              {dupNotice && (
                <div
                  className="mb-2 -mt-1 flex items-center justify-between gap-2 text-[0.76rem] opacity-90"
                  role="status"
                  aria-live="polite"
                >
                  <span>{dupNotice}</span>
                  <button
                    type="button"
                    onClick={() => setDupNotice(null)}
                    aria-label="Dismiss duplicate notice"
                    className="opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              )}
              {autoParseNotice && (
                <div
                  className="mb-2 -mt-1 flex items-center justify-between gap-2 flex-wrap text-[0.76rem] opacity-90"
                  role="status"
                  aria-live="polite"
                >
                  <span>
                    Saved <strong>&ldquo;{autoParseNotice.savedTitle}&rdquo;</strong>
                    {autoParseNotice.schedSummary ? (
                      <>
                        {' '}· Scheduled for <strong>{autoParseNotice.schedSummary}</strong>
                      </>
                    ) : null}
                  </span>
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        restoreOriginalReminder(autoParseNotice.id, autoParseNotice.rawTitle);
                        setAutoParseNotice(null);
                      }}
                      className="underline font-semibold cursor-pointer opacity-85 hover:opacity-100"
                    >
                      Keep original
                    </button>
                    {permission !== 'granted' && !macBridgeConnected && permission !== 'denied' && (
                      <button
                        type="button"
                        onClick={() => void enableAlerts()}
                        className="underline font-semibold cursor-pointer opacity-85 hover:opacity-100"
                      >
                        Enable Alerts
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setAutoParseNotice(null)}
                      aria-label="Dismiss schedule confirmation"
                      className="opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
              {subtaskNotice && (
                <div className="mb-2 -mt-1 flex items-center justify-between gap-2 text-[0.75rem] opacity-85" role="status" aria-live="polite">
                  <span>
                    Added <strong>{subtaskNotice.childTitle}</strong> as a sub-task under{' '}
                    <strong>{subtaskNotice.parentTitle}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubtaskNotice(null)}
                    aria-label="Dismiss sub-task confirmation"
                    className="opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              )}
              {(draftCategory || draftSourceNote) && (
                <div className="mb-2 -mt-1 flex items-center gap-2 flex-wrap text-[0.75rem]">
                  {draftCategory && (
                    <span className="inline-flex items-center gap-1">
                      <span className="rem-tag" data-category={draftCategory}>
                        {REMINDER_CATEGORY_LABELS[draftCategory]}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftCategory(null);
                          draftFeedbackRef.current = null;
                        }}
                        aria-label="Clear selected category"
                        className="opacity-60 hover:opacity-100 cursor-pointer"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                  {draftSourceNote && (
                    <span className="inline-flex items-center gap-1">
                      <span className="rem-note-link-pill">
                        Linked: {draftSourceNote.noteTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDraftSourceNote(null)}
                        aria-label="Clear linked note"
                        className="opacity-60 hover:opacity-100 cursor-pointer"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                </div>
              )}

              {(voice.listening || voice.error) && (
                <div
                  className={`voice-status-banner${voice.error ? ' is-error' : ''}`}
                  role="status"
                  aria-live="polite"
                >
                  <span>
                    {voice.error
                      ? voice.error
                      : voice.interimText
                        ? `Hearing: "${voice.interimText}"`
                        : 'Listening... say task + optional date/time (e.g. "Pay bill tomorrow 7pm")'}
                  </span>
                  {voice.error && (
                    <button
                      type="button"
                      onClick={voice.clearError}
                      className="voice-status-dismiss"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              )}

              <AnimatePresence>
                {composerSchedOpen && (
                  <div className="mb-5">
                    <SchedulePicker
                      value={draftSchedule}
                      onChange={(next) => setDraftSchedule(next)}
                      onClear={() => setDraftSchedule(null)}
                      onClose={() => setComposerSchedOpen(false)}
                    />
                  </div>
                )}
              </AnimatePresence>

              {/* Filter & Search Bar — fixed cleanly below suggestion capsules */}
              <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Filter reminders">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'today', label: 'Today' },
                      { id: 'urgent', label: 'Urgent' },
                      { id: 'scheduled', label: 'Scheduled' }
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={activeFilter === tab.id}
                      onClick={() => {
                        setActiveFilter(tab.id);
                        setSelectedBatchId(null);
                      }}
                      className={`rem-filter-pill${activeFilter === tab.id ? ' active' : ''}`}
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
                      className={`rem-filter-pill inline-flex items-center gap-1${activeFilter === 'energy' ? ' active' : ''}`}
                    >
                      <Sparkles size={11} aria-hidden="true" />
                      <span>Match My Energy</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-pressed={mirrorOpen}
                    onClick={() => setMirrorOpen((v) => !v)}
                    className={`rem-filter-pill inline-flex items-center gap-1${mirrorOpen ? ' active' : ''}`}
                  >
                    <Sparkles size={11} aria-hidden="true" />
                    <span>Mirror</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                  <div className="agenda-mode-toggle" role="group" aria-label="Reminders layout">
                    <button
                      type="button"
                      aria-pressed={displayMode === 'list'}
                      onClick={() => setDisplayMode('list')}
                      className={`rem-filter-pill inline-flex items-center gap-1${displayMode === 'list' ? ' active' : ''}`}
                    >
                      <List size={12} aria-hidden="true" />
                      <span>List</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={displayMode === 'agenda'}
                      onClick={() => setDisplayMode('agenda')}
                      className={`rem-filter-pill inline-flex items-center gap-1${displayMode === 'agenda' ? ' active' : ''}`}
                    >
                      <CalendarDays size={12} aria-hidden="true" />
                      <span>Calendar</span>
                    </button>
                  </div>

                  {(reminders.length > 0 || searchQuery.length > 0) && (
                    <input
                      type="text"
                      role="searchbox"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search reminders..."
                      aria-label="Search reminders"
                      className="rem-search-input"
                    />
                  )}
                </div>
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

              {/* Hide batch suggestions while actively typing a new reminder */}
              {visibleBatchClusters.length > 0 && draftTitle.trim().length < 3 && (
                <div className="rem-pink-capsule" role="region" aria-label="Batch mode suggestions">
                  <Layers size={13} className="rem-pink-capsule-icon" aria-hidden="true" />
                  <span>Batch ready:</span>
                  {visibleBatchClusters.map((cluster) => {
                    const isActive = activeFilter === 'batch' && selectedBatchId === cluster.id;
                    return (
                      <button
                        key={cluster.id}
                        type="button"
                        aria-pressed={isActive}
                        title={
                          cluster.kind === 'fuzzy'
                            ? 'Grouped by shared word or similar spelling'
                            : cluster.kind === 'semantic'
                              ? 'Grouped by on-device Déjà Vu similarity'
                              : cluster.kind === 'category'
                                ? 'Grouped by category'
                                : 'Grouped by place or action'
                        }
                        className={`overdue-triage-btn${isActive ? ' is-active-batch' : ''}`}
                        onClick={() => {
                          if (isActive) {
                            setActiveFilter('all');
                            setSelectedBatchId(null);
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
                  {activeFilter === 'batch' && (
                    <button
                      type="button"
                      className="overdue-triage-btn"
                      onClick={() => {
                        setActiveFilter('all');
                        setSelectedBatchId(null);
                      }}
                    >
                      Show all
                    </button>
                  )}
                  <button
                    type="button"
                    className="overdue-triage-dismiss"
                    onClick={() => {
                      if (activeFilter === 'batch') {
                        setActiveFilter('all');
                        setSelectedBatchId(null);
                      }
                      setDismissedBatchIds((prev) => {
                        const next = new Set(prev);
                        for (const c of visibleBatchClusters) next.add(c.id);
                        return next;
                      });
                    }}
                    aria-label="Dismiss batch suggestions"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              )}

              {sweepNotice && (
                <div className="energy-match-banner" role="status" aria-live="polite">
                  <span>
                    {sweepNotice.appliedCount > 0
                      ? `Sorted ${sweepNotice.appliedCount} reminder${sweepNotice.appliedCount === 1 ? '' : 's'}`
                      : 'Category sweep finished'}
                    {sweepNotice.unsureIds.length > 0
                      ? ` · ${sweepNotice.unsureIds.length} unsure`
                      : ''}
                  </span>
                  <div className="avoidance-radar-actions">
                    <button
                      type="button"
                      className="avoidance-radar-btn is-ghost"
                      onClick={() => setSweepNotice(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {/* Dedicated Gmail Review Queue (Signed-in only) */}
              {isAuthenticated &&
                reviewState.items.length > 0 && (
                  <section
                    className="rem-email-review-section"
                    aria-label="Extracted from Gmail for Review"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                      <div className="inline-flex items-center gap-2">
                        <Mail size={15} aria-hidden="true" />
                        <h2 className="text-[0.86rem] font-extrabold tracking-tight m-0">
                          Earlier imports · {reviewState.items.length} to review
                        </h2>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void approveAllCandidates()}
                          className="voice-status-action"
                        >
                          Approve All
                        </button>
                        <button
                          type="button"
                          onClick={() => void clearReviewQueue()}
                          className="voice-status-dismiss"
                        >
                          Dismiss All
                        </button>
                      </div>
                    </div>

                      <div className="flex flex-col gap-2">
                        {reviewState.items.map((item) => {
                          const isEditing = editingCandidateId === item.id;
                          const schedLabel = formatScheduleSummary({
                            date: item.date,
                            time: item.time,
                            repeat: 'none'
                          });
                          return (
                            <div key={item.id} className="rem-email-review-card">
                              {isEditing ? (
                                <div className="w-full flex flex-col gap-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <input
                                      type="text"
                                      maxLength={120}
                                      value={item.title}
                                      aria-label="Edit extracted reminder title"
                                      onChange={(e) =>
                                        void updateCandidate(item.id, { title: e.target.value })
                                      }
                                      className="reminder-input border border-[#c9dce6] rounded-lg px-2.5 py-1 text-[0.86rem]"
                                    />
                                    <select
                                      aria-label="Edit extracted reminder tag"
                                      value={item.tag}
                                      onChange={(e) =>
                                        void updateCandidate(item.id, {
                                          tag: e.target.value as ReminderTag
                                        })
                                      }
                                      className="settings-select"
                                    >
                                      <option value="General">General</option>
                                      <option value="Today">Today</option>
                                      <option value="Urgent">Urgent</option>
                                    </select>
                                  </div>

                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <input
                                        type="date"
                                        aria-label="Edit extracted reminder date"
                                        value={item.date || ''}
                                        onChange={(e) =>
                                          void updateCandidate(item.id, {
                                            date: e.target.value || null
                                          })
                                        }
                                        className="settings-select"
                                      />
                                      <input
                                        type="time"
                                        aria-label="Edit extracted reminder time"
                                        value={item.time || ''}
                                        onChange={(e) =>
                                          void updateCandidate(item.id, {
                                            time: e.target.value || null
                                          })
                                        }
                                        className="settings-select"
                                      />
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setEditingCandidateId(null)}
                                      className="voice-status-action"
                                    >
                                      Done
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span
                                        className={`rem-tag-pill tag-${item.tag.toLowerCase()}`}
                                      >
                                        {item.tag}
                                      </span>
                                      <span className="font-bold text-[0.88rem]">{item.title}</span>
                                    </div>
                                    <div className="text-[0.74rem] opacity-75 mt-1 flex items-center gap-2 flex-wrap">
                                      <span>{schedLabel || 'Unscheduled'}</span>
                                      {item.sourceSubject && (
                                        <span>· Email: &ldquo;{item.sourceSubject}&rdquo;</span>
                                      )}
                                      {item.reason && <span>({item.reason})</span>}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => setEditingCandidateId(item.id)}
                                      aria-label={`Edit extracted reminder: ${item.title}`}
                                      title="Edit title, date, time, or tag before adding"
                                      className="voice-status-dismiss inline-flex items-center gap-1"
                                    >
                                      <Pencil size={12} aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void approveCandidate(item.id)}
                                      aria-label={`Approve reminder: ${item.title}`}
                                      className="voice-status-action inline-flex items-center gap-1"
                                    >
                                      <Check size={12} aria-hidden="true" />
                                      <span>Add</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void dismissCandidate(item.id)}
                                      aria-label={`Dismiss extracted reminder: ${item.title}`}
                                      className="voice-status-dismiss inline-flex items-center"
                                    >
                                      <X size={13} aria-hidden="true" />
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                  </section>
                )}

              {activeFilter === 'energy' && energyMatches && (
                <div className="energy-match-banner" role="status">
                  <span>
                    Your <strong>{energyMatches.windowLabel}</strong> sweet spot:{' '}
                    <strong>{energyMatches.topLabels.join(' & ')}</strong> (based on{' '}
                    {energyMatches.sampleCount} completed tasks)
                  </span>
                  <button
                    type="button"
                    className="avoidance-radar-btn is-ghost"
                    onClick={() => setActiveFilter('all')}
                  >
                    Show all
                  </button>
                </div>
              )}

              {displayMode === 'agenda' ? (
                <WeekAgendaView
                  reminders={filteredActive}
                  weekOffset={weekOffset}
                  onChangeWeekOffset={setWeekOffset}
                  onSelectReminder={(id) => {
                    setPendingHighlightTarget('reminder', id);
                    setDisplayMode('list');
                  }}
                  renderReminderCard={(rem) => (
                    <ReminderCard
                      key={rem.id}
                      reminder={rem}
                      isHighlighted={highlightedReminderId === rem.id}
                      onStopHighlight={clearHighlight}
                      onEditPrimaryTitle={editReminderTitle}
                      isSubComposerOpen={openSubComposerId === rem.id}
                      isScheduleOpen={openCardScheduleId === rem.id}
                      onTogglePrimary={toggleReminder}
                      onDeletePrimary={(id) => setPendingDeleteId(id)}
                      onToggleSubComposer={(id) =>
                        setOpenSubComposerId((cur) => (cur === id ? null : id))
                      }
                      onCloseSubComposer={() => setOpenSubComposerId(null)}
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
                      onEditSubTitle={editSubReminderTitle}
                      onToggleSub={toggleSubReminder}
                      onDeleteSub={deleteSubReminder}
                      onOpenNote={onOpenNote}
                      onStartIgnition={(r) => setIgnitionReminderId(r.id)}
                      onFocusTask={(taskTitle) => {
                        setPendingFocusTask(taskTitle);
                        onLaunchPomodoro();
                      }}
                    />
                  )}
                />
              ) : (
                <>
                  <div className="reminder-section-label text-[0.78rem] font-bold tracking-[0.06em] uppercase text-[#b9dce8] mx-0.5 mt-1 mb-2.5 flex items-center justify-between">
                    <span>Active Reminders</span>
                    {canDragReorder && (
                      <span className="text-[0.68rem] opacity-70 font-semibold normal-case tracking-normal">
                        Drag &#8942;&#8942; to reorder
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col gap-3">
                    {filteredActive.length === 0 ? (
                      <div className="reminder-empty bg-white/5 border border-dashed border-[#b9dce8]/30 rounded-[14px] px-4 py-5 text-center text-[#b9dce8] text-[0.9rem]">
                        {activeReminders.length === 0
                          ? 'All caught up! Add a primary reminder above.'
                          : 'No reminders match this filter.'}
                      </div>
                    ) : (
                      <AnimatePresence initial={false}>
                        {filteredActive.map((rem) => (
                          <ReminderCard
                            key={rem.id}
                            reminder={rem}
                            isHighlighted={highlightedReminderId === rem.id}
                            onStopHighlight={clearHighlight}
                            draggableEnabled={canDragReorder}
                            onDragStartCard={(id) => setDraggedId(id)}
                            onDropOnCard={(targetId) => {
                              if (draggedId && draggedId !== targetId) {
                                reorderActiveReminders(draggedId, targetId);
                              }
                              setDraggedId(null);
                            }}
                            onEditPrimaryTitle={editReminderTitle}
                            isSubComposerOpen={openSubComposerId === rem.id}
                            isScheduleOpen={openCardScheduleId === rem.id}
                            onTogglePrimary={toggleReminder}
                            onDeletePrimary={(id) => setPendingDeleteId(id)}
                            onToggleSubComposer={(id) =>
                              setOpenSubComposerId((cur) => (cur === id ? null : id))
                            }
                            onCloseSubComposer={() => setOpenSubComposerId(null)}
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
                            onEditSubTitle={editSubReminderTitle}
                            onToggleSub={toggleSubReminder}
                            onDeleteSub={deleteSubReminder}
                            onOpenNote={onOpenNote}
                            onStartIgnition={(rem) => setIgnitionReminderId(rem.id)}
                            onFocusTask={(taskTitle) => {
                              setPendingFocusTask(taskTitle);
                              onLaunchPomodoro();
                            }}
                          />
                        ))}
                      </AnimatePresence>
                    )}
                  </div>
                </>
              )}

              {filteredCompleted.length > 0 && (
                <div className="completed-drawer mt-5.5 pt-3.5 border-t border-[#b9dce8]/20">
                  <button
                    type="button"
                    aria-expanded={showCompleted}
                    onClick={() => setShowCompleted((v) => !v)}
                    className="completed-toggle w-full bg-transparent border-none text-[#b9dce8] text-[0.8rem] font-bold tracking-[0.05em] uppercase flex items-center justify-between cursor-pointer pt-1 pb-2.5 px-0.5"
                  >
                    <span>
                      Completed ({filteredCompleted.length}) · click checkbox to restore
                    </span>
                    <span>{showCompleted ? 'Hide' : 'Show'}</span>
                  </button>

                  {showCompleted && (
                    <div className="flex flex-col gap-3">
                      <AnimatePresence initial={false}>
                        {filteredCompleted.map((rem) => (
                          <ReminderCard
                            key={rem.id}
                            reminder={rem}
                            isHighlighted={highlightedReminderId === rem.id}
                            onStopHighlight={clearHighlight}
                            isSubComposerOpen={false}
                            isScheduleOpen={openCardScheduleId === rem.id}
                            onTogglePrimary={toggleReminder}
                            onDeletePrimary={(id) => setPendingDeleteId(id)}
                            onToggleSubComposer={() => {}}
                            onCloseSubComposer={() => {}}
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
                            onToggleSub={toggleSubReminder}
                            onDeleteSub={deleteSubReminder}
                            onOpenNote={onOpenNote}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                  )}
                </div>
              )}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {!binOpen && (
        <div className="recycle-bottom-bar">
          <button
            type="button"
            onClick={() => setBinOpen(true)}
            className="recycle-red-btn"
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>
              Recycle Bin{trashedReminders.length > 0 ? ` (${trashedReminders.length})` : ''}
            </span>
          </button>
        </div>
      )}

      <AnimatePresence>
        {ignitionReminder && (
          <TwoMinuteIgnition
            reminder={ignitionReminder}
            onComplete={(id) => toggleReminder(id)}
            onKeepGoing={(taskTitle) => {
              setPendingFocusTask(taskTitle);
              onLaunchPomodoro();
            }}
            onClose={() => setIgnitionReminderId(null)}
          />
        )}
        {pendingDuplicate && (
          <DuplicateConflictModal
            conflict={pendingDuplicate}
            onKeepExisting={() => {
              setDupNotice(`Kept existing “${pendingDuplicate.existing.title}”.`);
              setPendingDuplicate(null);
              draftFeedbackRef.current = null;
              lastSuggestedCatRef.current = null;
              setDraftTitle('');
              setDraftCategory(null);
              setDraftSourceNote(null);
              setDraftSchedule(null);
              setComposerSchedOpen(false);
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
              draftFeedbackRef.current = null;
              lastSuggestedCatRef.current = null;
              setDraftTitle('');
              setDraftCategory(null);
              setDraftSourceNote(null);
              setDraftSchedule(null);
              setComposerSchedOpen(false);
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
              draftFeedbackRef.current = null;
              lastSuggestedCatRef.current = null;
              setDraftTitle('');
              setDraftCategory(null);
              setDraftSourceNote(null);
              setDraftSchedule(null);
              setComposerSchedOpen(false);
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
    </m.section>
  );
}
