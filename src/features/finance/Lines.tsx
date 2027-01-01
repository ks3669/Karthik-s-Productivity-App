import { useMemo, useRef, useState, type RefObject } from 'react';
import type { AppView } from '../../core/theme/ThemeContext';
import { FindBox } from '../../core/ui/FindBox';
import type { Account, Category, Stretch, Transaction } from '../../domain/finance/types';
import type { Save } from './change';
import { LineRow } from './LineRow';
import { ALL, isAll, isGuessedKind, isGuessedName, knownCategory, NO_CATEGORY, pick, shownWords, type Only, type Shown } from './shown';
import { useGoesOn } from './useGoesOn';
import { accountWords, count, dayAndYear, monthOf, sumWords, weekdayWords, yearOf } from './words';

interface LinesProps {
  rows: readonly Transaction[];
  accounts: readonly Account[];
  /** The time the page shows. */
  stretch: Stretch;
  shown: Shown;
  onShown: (shown: Shown) => void;
  onLead: (only: Only) => void;
  save: Save;
  onShow: (view: AppView) => void;
  heading: RefObject<HTMLHeadingElement | null>;
  /** What a model guesses can still come. The place for its sentence is kept free. */
  isHeld: boolean;
}

/** So many lines are drawn at first, and then the rest of their day. */
const AT_FIRST = 25;
/** Nobody has so many payments on one day, but a file can. */
const MOST_OF_A_DAY = 100;

/** Lines side by side that are from the same day. */
function byDay(lines: readonly Transaction[]): Array<[string, Transaction[]]> {
  const days = new Map<string, Transaction[]>();
  for (const line of lines) {
    const day = days.get(line.date);
    if (day) day.push(line);
    else days.set(line.date, [line]);
  }
  return [...days];
}

/** The first days that have enough lines between them. */
function firstDays(days: Array<[string, Transaction[]]>): Array<[string, Transaction[]]> {
  let many = 0;
  const end = days.findIndex(([, lines]) => (many += lines.length) >= AT_FIRST);
  return end < 0 ? days : days.slice(0, end + 1).map(([day, lines]) => [day, lines.slice(0, MOST_OF_A_DAY)]);
}

/** The lines of the time that is shown, or of what a chart led to, grouped by day. Nothing stands below them. */
export function Lines({ rows, accounts, stretch, shown, onShown, onLead, save, onShow, heading, isHeld }: LinesProps) {
  // "Show all" counts for what is shown right now. Another time or filter begins short again.
  const [allFor, setAllFor] = useState('');
  const whole = useRef<HTMLElement>(null);
  const goesOn = useGoesOn();
  const what = `${stretch.from} ${stretch.to} ${JSON.stringify(shown)}`;
  const picked = useMemo(() => pick(rows, stretch, shown), [rows, stretch, shown]);
  const categories = useMemo(() => {
    const here = new Set(rows.filter(({ date }) => stretch.months.includes(monthOf(date))).map((row) => knownCategory(row) ?? NO_CATEGORY));
    if (shown.category) here.add(shown.category);
    return [...here].sort((a, b) => (a === NO_CATEGORY ? 1 : b === NO_CATEGORY ? -1 : a.localeCompare(b)));
  }, [rows, stretch, shown.category]);

  const days = byDay(picked);
  const drawn = allFor === what ? days : firstDays(days);
  const left = picked.length - drawn.reduce((sum, [, lines]) => sum + lines.length, 0);
  const everything = isAll(shown);
  const spansYears = yearOf(stretch.from) !== yearOf(stretch.to) || shown.only?.by === 'merchant' || shown.only?.by === 'rows';

  return (
    <section ref={whole} className="finance-part" aria-labelledby="finance-lines">
      <div className="finance-head">
        <h2 id="finance-lines" ref={heading} tabIndex={-1}>{shownWords(shown, accounts)}</h2>
        <span className="finance-count" role="status">
          {everything ? picked.length.toLocaleString('en-US') : count(picked.length, 'line')}
          {!everything && picked.length > 0 && `, ${sumWords(picked.map(({ amount }) => amount))}`}
        </span>
        {!everything && (
          <button
            type="button"
            className="btn plain is-strong"
            onClick={() => {
              onShown(ALL);
              goesOn(() => heading.current);
            }}
          >
            Show all lines
          </button>
        )}
      </div>
      <div className="finance-tools">
        <FindBox value={shown.find} onChange={(find) => onShown({ ...shown, find })} label="Find a line" />
        <select
          className="finance-choice"
          aria-label="Category"
          value={shown.category}
          onChange={(event) => onShown({ ...shown, only: null, category: event.target.value as Category })}
        >
          <option value="">All categories</option>
          {categories.map((one) => (
            <option key={one} value={one}>{one === NO_CATEGORY ? 'No category' : one}</option>
          ))}
        </select>
        {accounts.length > 1 && (
          <select
            className="finance-choice"
            aria-label="Account"
            value={shown.account}
            onChange={(event) => onShown({ ...shown, account: event.target.value })}
          >
            <option value="">All accounts</option>
            {accounts.map((one) => (
              <option key={one.id} value={one.id}>{accountWords(one)}</option>
            ))}
          </select>
        )}
      </div>
      {picked.length === 0 && <p className="finance-quiet">No line fits.</p>}
      {/* Once for the whole list. Most lines have stars, so the rows themselves stay quiet. */}
      {(isHeld || picked.some((row) => isGuessedName(row) || isGuessedKind(row))) && (
        <p className="finance-quiet finance-guessed">The stars mark what our model guessed. Open a line to change it.</p>
      )}
      {drawn.map(([day, lines]) => (
        <div key={day} className="finance-day">
          <h3>{spansYears ? dayAndYear(day) : weekdayWords(day)}</h3>
          <div className="rows" role="list">
            {lines.map((row) => (
              <LineRow
                key={row.id}
                row={row}
                rows={rows}
                account={accounts.find(({ id }) => id === row.accountId)}
                startsOpen={shown.only?.by === 'rows' && picked.length === 1}
                save={save}
                onLead={onLead}
                onShow={onShow}
              />
            ))}
          </div>
        </div>
      ))}
      {left > 0 && (
        <button
          type="button"
          className="btn finance-rest"
          onClick={() => {
            setAllFor(what);
            // On to the first line that was not there before.
            goesOn(() => whole.current?.querySelectorAll<HTMLElement>('.finance-line')[picked.length - left]);
          }}
        >
          Show all {picked.length.toLocaleString('en-US')} lines
        </button>
      )}
    </section>
  );
}
