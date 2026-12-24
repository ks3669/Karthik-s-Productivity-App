import { useEffect, useMemo, useState } from 'react';
import { listDejaVuVectors } from '../../../core/search/dejaVuStore';
import { createRemindersSearchIndex } from '../../../core/search/searchEngine';
import { getBatchClusters } from '../../../domain/reminders/batchMode';
import { planDay } from '../../../domain/reminders/dayPlan';
import { getEnergyMatches } from '../../../domain/reminders/energyMatch';
import { occursOnDate } from '../../../domain/reminders/occurrence';
import { hasActiveSchedule } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';

export type ReminderFilter = 'all' | 'today' | 'urgent' | 'scheduled' | 'energy' | 'batch';

export type ReminderFilters = ReturnType<typeof useReminderFilters>;

/** Which reminders the page shows: the chosen filter or group, together with the search. */
export function useReminderFilters({
  reminders,
  activeReminders,
  completedReminders,
  scopeId,
  modelReadyTick
}: {
  reminders: ReminderItem[];
  activeReminders: ReminderItem[];
  completedReminders: ReminderItem[];
  scopeId: string;
  modelReadyTick: number;
}) {
  const [filter, setFilter] = useState<ReminderFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [dismissedBatchIds, setDismissedBatchIds] = useState<Set<string>>(() => new Set());
  const [semanticVectors, setSemanticVectors] = useState<Map<string, Float32Array>>(() => new Map());

  const searchIndex = useMemo(() => createRemindersSearchIndex(reminders), [reminders]);
  const matchedSearchIds = useMemo(
    () => (searchQuery.trim() ? searchIndex.searchIds(searchQuery) : null),
    [searchIndex, searchQuery]
  );

  // "Today" means the same here as on Home: late, due today, or marked Today.
  const todayIds = useMemo(() => {
    const plan = planDay(activeReminders, new Date());
    return new Set([...plan.earlier, ...plan.today].map((task) => task.reminder.id));
  }, [activeReminders]);

  const energyMatches = useMemo(() => getEnergyMatches(reminders), [reminders]);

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
  }, [scopeId, modelReadyTick, activeReminders.length]);

  const batchClusters = useMemo(
    () => getBatchClusters(activeReminders, { semanticVectors }),
    [activeReminders, semanticVectors]
  );

  const visibleBatchClusters = useMemo(
    () => batchClusters.filter((c) => !dismissedBatchIds.has(c.id)),
    [batchClusters, dismissedBatchIds]
  );

  const activeBatchCluster = useMemo(() => {
    if (filter !== 'batch' || !selectedBatchId) return null;
    return batchClusters.find((c) => c.id === selectedBatchId) ?? null;
  }, [filter, batchClusters, selectedBatchId]);

  // What was chosen can stop being there, for example when its last reminder is done.
  useEffect(() => {
    if (filter === 'energy' && (!energyMatches || energyMatches.matchedIds.size === 0)) {
      setFilter('all');
    }
    if (
      filter === 'batch' &&
      (!selectedBatchId || !batchClusters.some((c) => c.id === selectedBatchId))
    ) {
      setFilter('all');
      setSelectedBatchId(null);
    }
  }, [filter, energyMatches, batchClusters, selectedBatchId]);

  const active = useMemo(() => {
    return activeReminders.filter((rem) => {
      if (filter === 'today' && rem.tag !== 'Today' && !todayIds.has(rem.id)) return false;
      if (filter === 'urgent' && rem.tag !== 'Urgent') return false;
      if (filter === 'scheduled' && !hasActiveSchedule(rem.schedule)) return false;
      if (filter === 'energy' && !energyMatches?.matchedIds.has(rem.id)) return false;
      if (filter === 'batch' && !activeBatchCluster?.matchedIds.has(rem.id)) return false;
      if (matchedSearchIds && !matchedSearchIds.has(rem.id)) return false;
      return true;
    });
  }, [filter, activeReminders, todayIds, energyMatches, activeBatchCluster, matchedSearchIds]);

  const completed = useMemo(() => {
    if (filter === 'energy' || filter === 'batch') return [];
    const today = new Date();
    return completedReminders.filter((rem) => {
      if (filter === 'today' && rem.tag !== 'Today' && !occursOnDate(rem.schedule, today)) return false;
      if (filter === 'urgent' && rem.tag !== 'Urgent') return false;
      if (filter === 'scheduled' && !hasActiveSchedule(rem.schedule)) return false;
      if (matchedSearchIds && !matchedSearchIds.has(rem.id)) return false;
      return true;
    });
  }, [filter, completedReminders, matchedSearchIds]);

  /** Shows what one filter lets through. A chosen batch is left behind. */
  const showFilter = (next: Exclude<ReminderFilter, 'batch'>) => {
    setFilter(next);
    setSelectedBatchId(null);
  };

  const showBatch = (id: string) => {
    setSelectedBatchId(id);
    setFilter('batch');
  };

  const dismissBatches = () => {
    if (filter === 'batch') showFilter('all');
    setDismissedBatchIds((prev) => {
      const next = new Set(prev);
      for (const c of visibleBatchClusters) next.add(c.id);
      return next;
    });
  };

  return {
    filter,
    showFilter,
    searchQuery,
    setSearchQuery,
    canSearch: reminders.length > 0 || searchQuery.length > 0,
    energyMatches,
    batches: visibleBatchClusters,
    selectedBatchId: filter === 'batch' ? selectedBatchId : null,
    showBatch,
    dismissBatches,
    active,
    completed,
    /** The order can only be changed while every reminder is there to be seen. */
    canReorder: filter === 'all' && !searchQuery.trim() && active.length > 1
  };
}
