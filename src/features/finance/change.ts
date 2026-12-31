import { useCallback } from 'react';
import type { SayOptions } from '../../core/ui/useSay';
import type { FinanceData } from '../../domain/finance/types';
import { changeFinance } from './store';

export const COULD_NOT_SAVE = 'Could not be saved on this device. Nothing was changed.';

type Say = (words: string, options?: SayOptions) => void;
type Fields = Record<string, unknown>;

/** Takes back only what one change did to a thing. What came later, like a note, stays. */
function fieldsBack<T extends object>(now: T, before: T, after: T): T {
  const [was, became, back] = [before as Fields, after as Fields, { ...now } as Fields];
  for (const field of new Set([...Object.keys(was), ...Object.keys(became)])) {
    if (was[field] === became[field]) continue;
    if (was[field] === undefined) delete back[field];
    else back[field] = was[field];
  }
  return back as T;
}

function listBack<T extends object>(now: T[], before: T[], after: T[], nameOf: (one: T) => string): T[] {
  if (before === after) return now;
  const byName = (list: T[]) => new Map(list.map((one) => [nameOf(one), one]));
  const [is, was, became] = [byName(now), byName(before), byName(after)];
  const back = before.flatMap((one) => {
    const [current, turned] = [is.get(nameOf(one)), became.get(nameOf(one))];
    // It was there before and the change took it away.
    if (!turned) return [current ?? one];
    if (!current) return [];
    return [turned === one ? current : fieldsBack(current, one, turned)];
  });
  // What the change has added goes again. What came after it stays.
  return [...back, ...now.filter((one) => !was.has(nameOf(one)) && !became.has(nameOf(one)))];
}

/** The newest data without what one change did: `before` and `after` are the data around that change. */
export function takeBack(now: FinanceData, before: FinanceData, after: FinanceData): FinanceData {
  return {
    ...now,
    accounts: listBack(now.accounts, before.accounts, after.accounts, ({ id }) => id),
    imports: listBack(now.imports, before.imports, after.imports, ({ id }) => id),
    rows: listBack(now.rows, before.rows, after.rows, ({ id }) => id),
    rules: listBack(now.rules, before.rules, after.rules, ({ key }) => key),
    series: listBack(now.series, before.series, after.series, ({ key }) => key)
  };
}

/** How many lines are different after a change. */
export function changedRows(before: FinanceData, after: FinanceData): number {
  const was = new Map(before.rows.map((row) => [row.id, row]));
  return after.rows.filter((row) => {
    const old = was.get(row.id);
    return !old || old.category !== row.category || old.company !== row.company;
  }).length;
}

/** Whatever goes wrong while it is saved, the answer is no. Without one the page would wait for ever and say nothing. */
export const saved = (change: (now: FinanceData) => FinanceData): Promise<boolean> => changeFinance(change).catch(() => false);

/**
 * Saves a change and says what happened in the quiet line, with Undo. Gives false when nothing was saved, and says that
 * too, unless `isToldThere`: a window that stays open says it itself, for as long as it is so.
 */
export type Save = (
  change: (now: FinanceData) => FinanceData,
  words?: string | ((before: FinanceData, after: FinanceData) => string),
  isToldThere?: boolean
) => Promise<boolean>;

export function useSave(say: Say): Save {
  return useCallback(async (change, words, isToldThere = false) => {
    const around: { before?: FinanceData; after?: FinanceData } = {};
    const isSaved = await saved((now) => {
      around.before = now;
      around.after = change(now);
      return around.after;
    });
    const { before, after } = around;
    if (!isSaved || !before || !after) {
      if (!isToldThere) say(COULD_NOT_SAVE);
      return false;
    }
    if (words && before !== after) {
      say(typeof words === 'string' ? words : words(before, after), {
        undo: () => {
          void saved((now) => takeBack(now, before, after)).then((isBack) => {
            if (!isBack) say(COULD_NOT_SAVE);
          });
        }
      });
    }
    return true;
  }, [say]);
}
