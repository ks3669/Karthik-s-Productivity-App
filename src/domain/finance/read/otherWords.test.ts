import { describe, expect, it } from 'vitest';
import { EMPTY_FINANCE, type FinanceData, type StatementFile, type StatementLine } from '../types';
import { addStatement, removeImport } from './index';

const EMPTY: FinanceData = { ...EMPTY_FINANCE, accounts: [{ id: 'a', name: 'Everyday', kind: 'checking' }] };
const line = (date: string, description: string, amount: number): StatementLine => ({ date, description, amount });
const take = (data: FinanceData, fileName: string, lines: StatementLine[]) =>
  addStatement(data, { format: fileName.endsWith('.pdf') ? 'PDF' : 'CSV', account: {}, lines, skipped: [] }, 'a', fileName, data.imports.length + 1);

/** The same month, once as the paper writes it and once as the download does. */
const PAPER = [
  line('2026-10-03', 'Card Purchase 10/02 Greenleaf Market Austin TX Card 4417', -4510),
  line('2026-10-05', 'Card Purchase 10/05 Corner Cup', -450),
  line('2026-10-05', 'Card Purchase 10/05 Corner Cup', -450),
  line('2026-10-15', 'Brightwater Logistics Payroll PPD ID: 9000112233', 214_836),
  line('2026-10-30', 'Recurring Card Purchase 10/30 Lumen Video', -1549)
];
const DOWNLOAD = [
  line('2026-10-03', 'GREENLEAF MARKET 04', -4510),
  line('2026-10-05', 'SQ *CORNER CUP', -450),
  line('2026-10-06', 'SQ *CORNER CUP', -450),
  line('2026-10-15', 'BRIGHTWATER LOGISTICS DIR DEP', 214_836),
  line('2026-11-01', 'LUMEN VIDEO 866-555-0134', -1549)
];

describe('a PDF and a download of the same time', () => {
  it('counts each payment once, whichever comes first', () => {
    for (const [first, second] of [[['paper.pdf', PAPER], ['download.csv', DOWNLOAD]], [['download.csv', DOWNLOAD], ['PAPER.PDF', PAPER]]] as const) {
      const both = take(take(EMPTY, first[0], first[1]).data, second[0], second[1]);
      expect([both.added, both.already, both.data.rows.length]).toEqual([0, 5, 5]);
    }
  });

  it('knows a PDF again whose name does not say that it is one', () => {
    const check = { fits: true as const, start: 0, end: 0 };
    const paper = (data: FinanceData) => addStatement(data, { format: 'PDF', account: {}, lines: PAPER, skipped: [], check } as StatementFile, 'a', 'statement', data.imports.length + 1);
    const paperFirst = take(paper(EMPTY).data, 'download.csv', DOWNLOAD);
    expect([paperFirst.added, paperFirst.data.rows.length]).toEqual([0, 5]);
    const paperLast = paper(take(EMPTY, 'download.csv', DOWNLOAD).data);
    expect([paperLast.added, paperLast.data.rows.length]).toEqual([0, 5]);
    expect(paperLast.data.imports.map(({ fileName }) => fileName)).toEqual(['download.csv', 'statement.pdf']);
  });

  it('keeps a payment that only one of them has', () => {
    const more = [...DOWNLOAD, line('2026-10-05', 'SQ *CORNER CUP', -450), line('2026-10-20', 'HARBOR OUTFITTERS', -4510), line('2026-10-28', 'LUMEN VIDEO 866-555-0134', -1549)];
    const { added, data } = take(take(EMPTY, 'paper.pdf', PAPER).data, 'download.csv', more);
    expect(added).toBe(3);
    expect(data.rows.filter(({ amount }) => amount === -450)).toHaveLength(3);
  });

  it('does not take another shop, another sign or a far day for the same payment', () => {
    const { added } = take(take(EMPTY, 'paper.pdf', PAPER).data, 'download.csv', [
      line('2026-10-03', 'PINE STREET BIKES', -4510), line('2026-10-03', 'GREENLEAF MARKET 04', 4510), line('2026-10-10', 'GREENLEAF MARKET 04', -4510)
    ]);
    expect(added).toBe(3);
  });

  it('leaves two months alone that only touch', () => {
    const rent = (date: string) => line(date, 'Maple Court Apts', -135_000);
    const { added } = take(take(EMPTY, 'october.pdf', [rent('2026-10-01'), line('2026-10-30', 'Corner Cup', -450)]).data, 'november.csv',
      [line('2026-11-01', 'CORNER CUP', -450), rent('2026-11-02')]);
    expect(added).toBe(2);
  });

  it('does not change how two downloads, or two PDFs, are compared', () => {
    const shifted = [line('2026-10-04', 'GREENLEAF MARKET 04', -4510)];
    expect(take(take(EMPTY, 'one.csv', DOWNLOAD).data, 'two.csv', shifted).added).toBe(1);
    expect(take(take(EMPTY, 'one.pdf', DOWNLOAD).data, 'two.pdf', shifted).added).toBe(1);
  });

  it('keeps the payments when one of the two files is taken out again', () => {
    const both = take(take(EMPTY, 'paper.pdf', PAPER).data, 'download.csv', DOWNLOAD);
    for (const { id } of both.data.imports) expect(removeImport(both.data, id).rows).toHaveLength(5);
  });
});
