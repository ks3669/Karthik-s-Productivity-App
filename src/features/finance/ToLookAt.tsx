import { useRef, useState, type RefObject } from 'react';
import { markFine } from '../../domain/finance/find';
import type { DoubleCharge, HighPayment, Transaction } from '../../domain/finance/types';
import type { Save } from './change';
import { nameOf, type Only } from './shown';
import { useGoesOn } from './useGoesOn';
import { dayWords, dollars } from './words';

interface ToLookAtProps {
  doubles: DoubleCharge[];
  highs: HighPayment[];
  rows: readonly Transaction[];
  save: Save;
  onLead: (only: Only) => void;
  /** Where the keyboard goes on when nothing is left to look at. */
  after: RefObject<HTMLElement | null>;
}

interface Item {
  key: string;
  ids: string[];
  what: 'duplicate' | 'unusual';
  title: string;
  why: string;
  name: string;
}

const AT_FIRST = 3;

/** Both kinds as rows. A payment whose line is gone meanwhile is left out. */
function itemsOf(doubles: DoubleCharge[], highs: HighPayment[], rows: readonly Transaction[]): Item[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const twice = doubles.flatMap(({ rowIds, why }): Item[] => {
    const row = byId.get(rowIds[0] ?? '');
    if (!row) return [];
    const name = nameOf(row);
    const times = rowIds.length > 2 ? `${rowIds.length} times` : 'twice';
    return [{ key: `twice ${rowIds.join()}`, ids: rowIds, what: 'duplicate', name, title: `${name}, ${times} ${dollars(Math.abs(row.amount))}`, why }];
  });
  const high = highs.flatMap(({ rowId, usual }): Item[] => {
    const row = byId.get(rowId);
    if (!row) return [];
    const name = nameOf(row);
    return [{
      key: `high ${rowId}`, ids: [rowId], what: 'unusual', name, title: `${name}, ${dollars(Math.abs(row.amount))}`,
      why: `Usually about ${dollars(Math.abs(usual))}, ${dayWords(row.date)}`
    }];
  });
  return [...twice, ...high];
}

/** Payments that look taken twice, or much higher than usual. They were found by counting, so there are no stars. */
export function ToLookAt({ doubles, highs, rows, save, onLead, after }: ToLookAtProps) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();
  const rowAt = (at: number) => [...(list.current?.children ?? [])].at(at);
  const fine = async ({ ids, what, name }: Item, at: number) => {
    if (!(await save((now) => markFine(now, ids, what), `${name} is fine`))) return;
    goesOn(() => (rowAt(at) ?? rowAt(-1))?.querySelector<HTMLElement>('.btn') ?? after.current);
  };
  const items = itemsOf(doubles, highs, rows);
  if (!items.length) return null;

  return (
    <>
      <div ref={list} className="rows" role="list" aria-label="Payments to look at">
        {items.slice(0, all ? undefined : AT_FIRST).map((item, at) => (
          <div key={item.key} className="row finance-check" role="listitem">
            <button
              type="button"
              className="row-line hover-row finance-line"
              onClick={() => onLead({ by: 'rows', ids: item.ids, name: item.name })}
            >
              <span className="row-words">
                <span className="row-title">{item.title}</span> <span className="row-info">{item.why}</span>
              </span>
            </button>
            <button type="button" className="btn plain is-strong" aria-label={`This is fine: ${item.title}`} onClick={() => void fine(item, at)}>
              This is fine
            </button>
          </div>
        ))}
      </div>
      {!all && items.length > AT_FIRST && (
        <button
          type="button"
          className="btn finance-rest"
          onClick={() => {
            setAll(true);
            goesOn(() => rowAt(AT_FIRST)?.querySelector('button'));
          }}
        >
          Show all {items.length}
        </button>
      )}
    </>
  );
}
