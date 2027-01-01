import type { RefObject } from 'react';
import type { Slice } from '../../../domain/finance/types';
import type { Shown } from '../shown';
import { dollars } from '../words';
import { Bar } from './Bar';

interface WhereItWentProps {
  slices: Slice[];
  shown: Shown;
  /** Null when the chosen bar is pressed again: then all lines come back. */
  onLead: (to: Partial<Shown> | null) => void;
  heading: RefObject<HTMLHeadingElement | null>;
}

const REST = 'Everything else';

/** Where the lines of a bar are. Most bars are one category. Some lines have none, and the last bar has all that are left. */
function leadsTo({ category, label }: Slice, slices: readonly Slice[]): Partial<Shown> {
  // Money to people is a transfer that counts as spent. The category alone would also show moves between own accounts.
  if (category && category !== 'Transfer' && category !== 'Unclear') return { category };
  if (label !== REST) return { only: { by: 'bar', name: label, categories: [category ?? 'Unclear'] } };
  const others = slices.filter((slice) => slice.label !== REST).map((slice) => slice.category ?? 'Unclear');
  return { only: { by: 'bar', name: label, categories: others, but: true } };
}

const isChosen = (label: string, shown: Shown) => shown.category === label || (shown.only?.by === 'bar' && shown.only.name === label);

/** Chart 2: the spending of the month by category, the biggest first. The words say which is which, so one colour is enough. */
export function WhereItWent({ slices, shown, onLead, heading }: WhereItWentProps) {
  if (!slices.length) return null;
  const most = Math.max(...slices.map(({ amount }) => amount), 1);
  return (
    <section className="finance-part" aria-labelledby="finance-where">
      <div className="finance-head">
        <h2 id="finance-where" ref={heading} tabIndex={-1}>Where it went</h2>
      </div>
      <ul className="finance-bars">
        {slices.map((slice) => {
          const to = leadsTo(slice, slices);
          const chosen = isChosen(slice.label, shown);
          return (
            <li key={slice.label}>
              <button
                type="button"
                className="finance-bar-row"
                aria-pressed={chosen}
                data-tooltip={`${Math.round(slice.share * 100)}% of what went out`}
                onClick={() => onLead(chosen ? null : to)}
              >
                <span>{slice.label}</span>
                <Bar part={slice.amount / most} />{' '}
                <span className="finance-number">{dollars(slice.amount)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
