import type { Day, Stretch, Transaction } from '../../../../domain/finance/types';
import type { Only, Shown } from '../../shown';

/** What every chart of the card gets. It asks `src/domain/finance/find` for its numbers and only draws them. */
export interface ChartProps {
  rows: readonly Transaction[];
  /** The time the page shows. */
  stretch: Stretch;
  today: Day;
  /** When only credit cards are shown: what they are called. Nothing comes in on them, and nobody knows what was earned. */
  card?: string;
  /** What the list of lines shows right now, so a chart can mark the part that was chosen. */
  shown: Shown;
  /** Leads down to the lines of one part. Null brings all lines back. */
  onLead: (only: Only | null) => void;
  /** Opens one day in the calendar. */
  onDay: (day: Day) => void;
}
