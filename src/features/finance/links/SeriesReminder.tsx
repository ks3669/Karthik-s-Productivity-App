import { leafKey, openLeaf } from '../../../core/ui/leaves';
import type { SeriesMark } from '../../../domain/finance/types';
import { useSeriesReminder } from './useOffers';

interface SeriesReminderProps {
  seriesKey: string;
  name: string;
  /** What the person decided before: `data.series`. */
  marks: readonly SeriesMark[];
}

/** For a row about one charge that comes back: leads to its reminder. Nothing when it has none. */
export function SeriesReminder({ seriesKey, name, marks }: SeriesReminderProps) {
  const id = useSeriesReminder()(marks.find(({ key }) => key === seriesKey));
  if (!id) return null;
  return (
    <button
      type="button"
      className="btn btn-ghost"
      data-opens={leafKey('reminder', id)}
      aria-label={`Reminder set: ${name}`}
      onClick={({ currentTarget }) => openLeaf('reminder', id, currentTarget)}
    >
      Reminder set
    </button>
  );
}
