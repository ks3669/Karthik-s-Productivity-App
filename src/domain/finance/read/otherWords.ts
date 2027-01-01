import type { ImportRecord, StatementLine, Transaction } from '../types';
import { namesIn, namesOther } from './shop';
import { daysBetween, span } from './span';

/** Whether an import came from a PDF. */
export const isPrinted = (fileName: string): boolean => /\.pdf$/i.test(fileName);

/** A PDF often has the day somebody paid, and a download the day the bank booked it. */
const DAYS_APART = 4;

interface New {
  fresh: StatementLine[];
  known: ReadonlySet<StatementLine>;
}

/**
 * A PDF and a download of the same time hold the same payments, but the bank writes them in other words and sometimes some
 * days apart. Without this, somebody who takes in both would have every payment twice. Two lines are the same here when
 * the amount is, when they can name the same shop, and when one of the two files covers the day of the other line: then
 * the payment has to be in that file as well. Nearest days first, and each line only once.
 */
export function inOtherWords(
  lines: readonly StatementLine[], { fresh, known }: New, rows: readonly Transaction[], imports: readonly ImportRecord[], isPdf: boolean
): New {
  const others = new Map(imports.filter(({ fileName }) => isPrinted(fileName) !== isPdf).map((one) => [one.id, one]));
  const waiting = new Map<number, Array<{ row: Transaction; from: string; to: string }>>();
  for (const row of rows) {
    const record = [row.importId, ...(row.alsoIn ?? [])].map((id) => others.get(id)).find(Boolean);
    if (!record || known.has(row)) continue;
    const list = waiting.get(row.amount) ?? [];
    list.push({ row, from: record.from, to: record.to });
    waiting.set(row.amount, list);
  }
  if (!waiting.size) return { fresh, known };
  const again = new Set(known);
  const time = span(lines);
  let rest = fresh;
  for (let days = 0; days <= DAYS_APART; days += 1) {
    rest = rest.filter((line) => {
      const same = waiting.get(line.amount)?.find(({ row, from, to }) =>
        !again.has(row) && Math.round(daysBetween(row.date, line.date)) === days
        && ((line.date >= from && line.date <= to) || (row.date >= time.from && row.date <= time.to))
        // on another day, both have to say who was paid
        && !namesOther(row, line) && (days === 0 || (namesIn(row.description).length > 0 && namesIn(line.description).length > 0)));
      if (same) again.add(same.row);
      return !same;
    });
  }
  return { fresh: rest, known: again };
}
