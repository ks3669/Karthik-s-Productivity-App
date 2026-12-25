import { useEffect, useMemo, useState } from 'react';
import { listDejaVuVectors } from '../../../core/search/dejaVuStore';
import { createRemindersSearchIndex } from '../../../core/search/searchEngine';
import { getBatchClusters } from '../../../domain/reminders/batchMode';
import { planDay } from '../../../domain/reminders/dayPlan';
import { getEnergyMatches } from '../../../domain/reminders/energyMatch';
import { categoryOf } from '../../../domain/reminders/listGroups';
import { occursOnDate } from '../../../domain/reminders/occurrence';
import { hasActiveSchedule } from '../../../domain/reminders/schedule';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';
import { recordedFilters } from '../diary/recordedParts';

export type ReminderFilter = 'all' | 'today' | 'urgent' | 'scheduled' | 'energy' | 'batch' | 'category';
/** How the whole list is put into groups. */
export type ReminderSort = 'day' | 'category';

export type ReminderFilters = ReturnType<typeof useReminderFilters>;

/** Which reminders the page shows: the chosen filter or group, together with the search. */
export function useReminderFilters({
  reminders,
  activeReminders,
  completedReminders,
  now,
  scopeId,
  modelReadyTick
}: {
  reminders: ReminderItem[];
  activeReminders: ReminderItem[];
  completedReminders: ReminderItem[];
  now: Date;
  scopeId: string;
  modelReadyTick: number;
}) {
  const [filter, setFilter] = useState<ReminderFilter>('all');
  const [category, setCategory] = useState<ReminderCategory | null>(null);
  const [sort, setSort] = useState<ReminderSort>('day');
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
    const plan = planDay(activeReminders, now);
    return new Set([...plan.earlier, ...plan.today].map((task) => task.reminder.id));
  }, [activeReminders, now]);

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
      if (filter === 'category' && categoryOf(rem) !== category) return false;
      if (matchedSearchIds && !matchedSearchIds.has(rem.id)) return false;
      return true;
    });
  }, [filter, category, activeReminders, todayIds, energyMatches, activeBatchCluster, matchedSearchIds]);

  const completed = useMemo(() => {
    if (filter === 'energy' || filter === 'batch') return [];
    return completedReminders.filter((rem) => {
      if (filter === 'today' && rem.tag !== 'Today' && !occursOnDate(rem.schedule, now)) return false;
      if (filter === 'urgent' && rem.tag !== 'Urgent') return false;
      if (filter === 'scheduled' && !hasActiveSchedule(rem.schedule)) return false;
      if (filter === 'category' && categoryOf(rem) !== category) return false;
      if (matchedSearchIds && !matchedSearchIds.has(rem.id)) return false;
      return true;
    });
  }, [filter, category, completedReminders, matchedSearchIds, now]);
  /** The search finds something, but only outside of what the filter lets through. */
  const isElsewhere = Boolean(matchedSearchIds?.size) && active.length + completed.length === 0;

  /** How many open ones each category has. Null counts the ones without. */
  const categoryCounts = useMemo(() => {
    const counts = new Map<ReminderCategory | null, number>();
    for (const rem of activeReminders) counts.set(categoryOf(rem), (counts.get(categoryOf(rem)) ?? 0) + 1);
    return counts;
  }, [activeReminders]);

  /** Shows what one filter lets through. A chosen batch is left behind. */
  const showFilter = (next: Exclude<ReminderFilter, 'batch' | 'category'>) => {
    setFilter(next);
    setSelectedBatchId(null);
  };

  const showBatch = (id: string) => {
    setSelectedBatchId(id);
    setFilter('batch');
  };

  /** One category alone, also from a search for something else. */
  const showCategory = (next: ReminderCategory | null) => {
    setSelectedBatchId(null);
    setSearchQuery('');
    setCategory(next);
    setFilter('category');
  };

  const sortBy = (next: ReminderSort) => {
    showFilter('all');
    setSort(next);
  };

  const dismissBatches = () => {
    if (filter === 'batch') showFilter('all');
    setDismissedBatchIds((prev) => {
      const next = new Set(prev);
      for (const c of visibleBatchClusters) next.add(c.id);
      return next;
    });
  };

  return recordedFilters({
    filter,
    showFilter,
    /** Only means something while the filter is `category`. */
    category,
    showCategory,
    categoryCounts,
    sort,
    sortBy,
    openCount: activeReminders.length,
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
    isElsewhere,
    /** Only where the list stands in groups. A search and the other filters show one long list by the clock. */
    canMove: ['all', 'today', 'scheduled', 'category'].includes(filter) && !searchQuery.trim()
  });
}
