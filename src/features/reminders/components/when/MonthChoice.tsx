import { MONTH_NAMES, SHORT_MONTH_NAMES, toIsoDate } from '../../../../domain/reminders/schedule';

interface MonthChoiceProps {
  year: number;
  /** The month that is open, as YYYY-MM. */
  shown: string;
  now: Date;
  onChoose: (month: string) => void;
}

/** The twelve months of a year, in the place of the days. */
export function MonthChoice({ year, shown, now, onChoose }: MonthChoiceProps) {
  const thisMonth = toIsoDate(now).slice(0, 7);
  return (
    <div className="when-months" role="group" aria-label={`Months of ${year}`}>
      <b>{year}</b>
      <div>
        {MONTH_NAMES.map((name, index) => {
          const month = `${year}-${String(index + 1).padStart(2, '0')}`;
          return (
            <button
              key={name}
              type="button"
              className={`word${month < thisMonth ? ' is-over' : ''}`}
              aria-label={`${name} ${year}`}
              aria-pressed={month === shown}
              onClick={() => onChoose(month)}
            >
              {SHORT_MONTH_NAMES[index]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
