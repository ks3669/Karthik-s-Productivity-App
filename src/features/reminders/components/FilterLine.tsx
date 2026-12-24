import { X } from 'lucide-react';
import { Ai } from '../../../core/ui/Ai';
import type { ReminderFilters } from '../hooks/useReminderFilters';
import { SortMenu, categoryLabel } from './SortMenu';
import '../filters.css';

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

/** The quiet line above the list: what to look at, what goes together, and how it is sorted. */
export function FilterLine({ filters }: { filters: ReminderFilters }) {
  const { filter, category, energyMatches, batches, selectedBatchId } = filters;

  return (
    <div className="rem-picks-line">
      <div className="rem-picks">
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
          {filter === 'category' && (
            <button
              type="button"
              role="tab"
              aria-selected="true"
              title="Show everything again"
              onClick={() => filters.showFilter('all')}
              className="chip is-active"
            >
              {category && <i className="dot" data-kind={category} aria-hidden="true" />}
              {categoryLabel(category)}
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>

        {batches.length > 0 && filter !== 'category' && (
          <div className="rem-together" role="region" aria-label="Batch mode suggestions">
            <Ai>Do together</Ai>
            {batches.map((cluster) => {
              const isActive = selectedBatchId === cluster.id;
              return (
                <button
                  key={cluster.id}
                  type="button"
                  className={`chip${isActive ? ' is-active' : ''}`}
                  aria-pressed={isActive}
                  title={BATCH_REASONS[cluster.kind] ?? 'Grouped by place or action'}
                  onClick={() => (isActive ? filters.showFilter('all') : filters.showBatch(cluster.id))}
                >
                  {cluster.count} {cluster.label}
                </button>
              );
            })}
            <button
              type="button"
              className="icon-btn"
              title="Not now"
              aria-label="Dismiss batch suggestions"
              onClick={filters.dismissBatches}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <SortMenu filters={filters} />
    </div>
  );
}
