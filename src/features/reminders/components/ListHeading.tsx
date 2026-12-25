import type { ReminderFilters } from '../hooks/useReminderFilters';

/** The words above a list that the app put together: what goes together, or what fits this hour. */
export function ListHeading({
  filters,
  onDoTogether
}: {
  filters: ReminderFilters;
  /** Starts a quick sprint through these reminders. */
  onDoTogether: (ids: string[]) => void;
}) {
  const { active, batches, energyMatches, selectedBatchId } = filters;
  const batch = batches.find(({ id }) => id === selectedBatchId);
  if (batch) {
    return (
      <>
        <h2>{batch.label}</h2>
        {active.length > 0 && (
          <button type="button" className="btn plain is-strong" onClick={() => onDoTogether(active.map(({ id }) => id))}>
            Do these now
          </button>
        )}
      </>
    );
  }
  if (!energyMatches) return null;
  return (
    <>
      <h2>Match my energy</h2>
      <span role="status">
        Your {energyMatches.windowLabel} sweet spot: {energyMatches.topLabels.join(' & ')} (based on{' '}
        {energyMatches.sampleCount} completed tasks)
      </span>
    </>
  );
}
