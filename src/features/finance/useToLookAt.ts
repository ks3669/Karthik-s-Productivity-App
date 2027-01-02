import { useMemo } from 'react';
import { findDoubles, findFees, findHigh, findNewCharges, findPrices, linesFor } from '../../domain/finance/find';
import type { FinanceData, Series, Stretch, Transaction } from '../../domain/finance/types';
import { itemsOf, type Item } from './lookItems';

interface Looked {
  /** All accounts and all lines. */
  data: FinanceData;
  /** The lines as they count for the account the page is about, or for all. */
  rows: Transaction[];
  /** What comes back in those lines. */
  series: Series[];
  stretch: Stretch;
  today: string;
}

/**
 * What somebody should look at, as rows. Whatever stands on the page belongs to the time that is shown. So a new price stands where it
 * came for the first time, and a new charge and the fees stand where the last one of them is.
 */
export function useToLookAt({ data, rows, series, stretch, today }: Looked): Item[] {
  const found = useMemo(() => {
    const everywhere = linesFor(data);
    return {
      doubles: findDoubles(rows), highs: findHigh(rows), prices: findPrices(rows, series, today, everywhere),
      charges: findNewCharges(rows, series, today, everywhere), fees: findFees(rows)
    };
  }, [data, rows, series, today]);
  return useMemo(() => {
    const isHere = (day = '') => day >= stretch.from && day <= stretch.to;
    const here = new Set(rows.filter(({ date }) => isHere(date)).map(({ id }) => id));
    return itemsOf({
      doubles: found.doubles.filter(({ rowIds }) => rowIds.some((id) => here.has(id))), highs: found.highs.filter(({ rowId }) => here.has(rowId)),
      prices: found.prices.filter(({ since }) => isHere(since)), charges: found.charges.filter(({ last }) => isHere(last)),
      fees: isHere(found.fees?.last) ? found.fees : undefined
    }, rows, today);
  }, [found, rows, stretch, today]);
}
