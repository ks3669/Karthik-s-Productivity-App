import { useId, useMemo } from 'react';
import type { AppView } from '../../core/theme/ThemeContext';
import { Ai } from '../../core/ui/Ai';
import { keyOf, teach } from '../../domain/finance/find';
import { CATEGORIES, type Account, type Category, type Transaction } from '../../domain/finance/types';
import { changedRows, type Save } from './change';
import { RowLinks } from './links';
import { isGuessedKind, isGuessedName, knownCategory, nameOf, type Only } from './shown';
import { useDraft } from './useDraft';
import { accountWords, count, dollars, yearOf } from './words';

interface LineDetailsProps {
  row: Transaction;
  rows: readonly Transaction[];
  account?: Account;
  save: Save;
  /** Leads the list to all lines of this merchant. */
  onLead: (only: Only) => void;
  onShow: (view: AppView) => void;
}

/** In the menu Immigration stands beside what it is closest to, and not at the end as in `CATEGORIES`. */
const IN_MENU = CATEGORIES.filter((one) => one !== 'Immigration').flatMap((one) => (one === 'Government & Taxes' ? [one, 'Immigration' as const] : [one]));

/** The person says what a line is. It counts for all lines of this merchant, and the quiet line says for how many. */
function useTeach(row: Transaction, save: Save) {
  return (patch: { company?: string; category?: Category }): Promise<boolean> => {
    const what = patch.category ?? patch.company;
    const alone = what ? `Changed to ${what}` : 'Company taken out';
    return save(
      (now) => teach(now, row.id, patch, Date.now()),
      (before, after) => {
        const others = changedRows(before, after) - 1;
        return others > 0 ? `${what}, also for ${count(others, 'other line')}` : alone;
      }
    );
  };
}

/** What stands behind one line of a statement: the bank's own words, and all that can be changed. */
export function LineDetails({ row, rows, account, save, onLead, onShow }: LineDetailsProps) {
  const id = useId();
  const say = useTeach(row, save);
  const company = useDraft(row.company ?? '', (words) => say({ company: words }), { canBeEmpty: true });
  const note = useDraft(
    row.note ?? '',
    (words) =>
      save((now) => ({ ...now, rows: now.rows.map((one) => (one.id === row.id ? { ...one, note: words || undefined } : one)) })),
    { canBeEmpty: true }
  );

  const year = yearOf(row.date);
  const key = keyOf(row);
  const same = useMemo(() => rows.filter((one) => yearOf(one.date) === year && keyOf(one) === key), [rows, year, key]);
  const total = same.reduce((sum, { amount }) => sum + amount, 0);
  const byEnter = (event: { key: string; currentTarget: HTMLElement }) => event.key === 'Enter' && event.currentTarget.blur();

  return (
    <div className="finance-more">
      <dl>
        <dt>From the bank</dt>
        <dd>
          {row.description}
          {row.memo && row.memo !== row.description && <span className="finance-memo">{row.memo}</span>}
          {row.checkNumber && <span className="finance-memo">Check {row.checkNumber}</span>}
        </dd>
        {account && (
          <>
            <dt>Account</dt>
            <dd>{accountWords(account)}</dd>
          </>
        )}
        <dt>
          <label htmlFor={`${id}-company`}>{isGuessedName(row) ? <Ai>Company</Ai> : 'Company'}</label>
        </dt>
        <dd>
          <input
            id={`${id}-company`}
            className="field"
            autoComplete="off"
            maxLength={80}
            placeholder={nameOf(row)}
            value={company.value}
            onChange={(event) => company.change(event.target.value)}
            onBlur={company.done}
            onKeyDown={byEnter}
          />
        </dd>
        <dt>
          <label htmlFor={`${id}-category`}>{isGuessedKind(row) ? <Ai>Category</Ai> : 'Category'}</label>
        </dt>
        <dd>
          <select
            id={`${id}-category`}
            className="field"
            value={knownCategory(row) ?? ''}
            onChange={(event) => void say({ category: event.target.value as Category })}
          >
            {!knownCategory(row) && <option value="">Choose one</option>}
            {IN_MENU.map((one) => (
              <option key={one}>{one}</option>
            ))}
          </select>
        </dd>
        <dt>
          <label htmlFor={`${id}-note`}>Your note</label>
        </dt>
        <dd>
          <input
            id={`${id}-note`}
            className="field"
            autoComplete="off"
            maxLength={500}
            value={note.value}
            onChange={(event) => note.change(event.target.value)}
            onBlur={note.done}
            onKeyDown={byEnter}
          />
        </dd>
        <dt>In {year}</dt>
        <dd>
          {same.length > 1 ? (
            <button type="button" className="link-btn" onClick={() => onLead({ by: 'merchant', key, name: nameOf(row), year })}>
              {same.length} times, {dollars(Math.abs(total))} in all
            </button>
          ) : (
            'Only this once'
          )}
        </dd>
      </dl>
      <RowLinks row={row} onShow={onShow} />
    </div>
  );
}
