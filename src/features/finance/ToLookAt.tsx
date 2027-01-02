import { useRef, useState, type RefObject } from 'react';
import type { Save } from './change';
import type { Item } from './lookItems';
import type { Only } from './shown';
import { useGoesOn } from './useGoesOn';

interface ToLookAtProps {
  items: Item[];
  save: Save;
  onLead: (only: Only) => void;
  /** Where the keyboard goes on when nothing is left to look at. */
  after: RefObject<HTMLElement | null>;
}

const AT_FIRST = 3;

/** What was found in the lines: by counting and not by a model, so there are no stars. `itemsOf` gives the rows and their order. */
export function ToLookAt({ items, save, onLead, after }: ToLookAtProps) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();
  const rowAt = (at: number) => [...(list.current?.children ?? [])].at(at);
  const fine = async (item: Item, at: number) => {
    if (!(await save(item.fine, item.said))) return;
    goesOn(() => (rowAt(at) ?? rowAt(-1))?.querySelector<HTMLElement>('.btn') ?? after.current);
  };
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
