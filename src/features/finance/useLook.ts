import { useMemo, useState } from 'react';
import { linesFor, type OneAccount } from '../../domain/finance/find';
import type { FinanceData } from '../../domain/finance/types';
import { withKinds } from './accountNames';

/** What the page looks at: one account or all of them, and the lines as they count for that. */
export function useLook(saved: FinanceData) {
  const data = useMemo(() => withKinds(saved), [saved]);
  const [chosen, lookAt] = useState<OneAccount>();
  // The chosen one can go, when its import is removed. With a single account there is nothing to choose.
  const isThere = data.accounts.length > 1 && data.accounts.some(({ id }) => id === chosen);
  const only = isThere ? chosen : undefined;
  const rows = useMemo(() => linesFor(data, only), [data, only]);
  return { data, only, rows, lookAt };
}
