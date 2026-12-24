import { CalendarDays, List, X } from 'lucide-react';
import { Notice } from '../../../core/ui/Notice';
import type { ReminderFilters } from '../hooks/useReminderFilters';
import type { ReminderDisplayMode } from './ReminderResults';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'urgent', label: 'Urgent' },
  { id: 'scheduled', label: 'Scheduled' }
] as const;

const LAYOUTS = [
  { id: 'list', label: 'List', Icon: List },
  { id: 'agenda', label: 'Calendar', Icon: CalendarDays }
] as const;

const BATCH_REASONS: Record<string, string> = {
  fuzzy: 'Grouped by shared word or similar spelling',
  semantic: 'Grouped by meaning, on this device',
  category: 'Grouped by category'
};

/** The line above the list: what to look at, the search, list or calendar, and what goes together. */
export function FilterLine({
  filters,
  displayMode,
  onDisplayMode,
  onDoTogether
}: {
  filters: ReminderFilters;
  displayMode: ReminderDisplayMode;
  onDisplayMode: (mode: ReminderDisplayMode) => void;
  /** Starts a quick sprint through these reminders. */
  onDoTogether: (ids: string[]) => void;
}) {
  const { filter, energyMatches, batches, selectedBatchId, active } = filters;

  return (
    <>
      <div className="rem-toolbar">
        <div className="rem-filters" role="tablist" aria-label="Filter reminders">
          {FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => filters.showFilter(tab.id)}
              className={`chip${filter === tab.id ? ' is-active' : ''}`}
            >
              {tab.label}
            </button>
          ))}
          {energyMatches && energyMatches.matchedIds.size > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'energy'}
              title={`Your ${energyMatches.windowLabel} sweet spot: ${energyMatches.topLabels.join(' & ')}`}
              onClick={() => filters.showFilter('energy')}
              className={`chip${filter === 'energy' ? ' is-active' : ''}`}
            >
              Match my energy
            </button>
          )}
        </div>
        {filters.canSearch && (
          <input
            type="text"
            role="searchbox"
            value={filters.searchQuery}
            onChange={(e) => filters.setSearchQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search reminders"
            className="field rem-search"
          />
        )}

        <div className="seg" role="group" aria-label="Reminders layout">
          {LAYOUTS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={displayMode === id}
              aria-label={label}
              title={label}
              onClick={() => onDisplayMode(id)}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          ))}
        </div>

        {batches.length > 0 && (
          <div className="rem-batches" role="region" aria-label="Batch mode suggestions">
            <span>Do together</span>
            {batches.map((cluster) => {
              const isActive = selectedBatchId === cluster.id;
              return (
                <button
                  key={cluster.id}
                  type="button"
                  className="chip"
                  aria-pressed={isActive}
                  title={BATCH_REASONS[cluster.kind] ?? 'Grouped by place or action'}
                  onClick={() => (isActive ? filters.showFilter('all') : filters.showBatch(cluster.id))}
                >
                  {cluster.count} {cluster.label}
                </button>
              );
            })}
            {filter === 'batch' && active.length > 0 && (
              <button type="button" className="btn" onClick={() => onDoTogether(active.map((r) => r.id))}>
                Do these now
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              title="Dismiss"
              aria-label="Dismiss batch suggestions"
              onClick={filters.dismissBatches}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {filter === 'energy' && energyMatches && (
        <Notice
          actions={
            <button type="button" className="btn btn-ghost" onClick={() => filters.showFilter('all')}>
              Show all
            </button>
          }
        >
          Your {energyMatches.windowLabel} sweet spot: {energyMatches.topLabels.join(' & ')} (based on{' '}
          {energyMatches.sampleCount} completed tasks)
        </Notice>
      )}
    </>
  );
}
