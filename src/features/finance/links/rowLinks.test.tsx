// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { consumeAskedDay, consumeNoteToOpen } from '../../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { theWord } from '../../../core/ui/useSay';
import { EMPTY_FINANCE, type Transaction } from '../../../domain/finance/types';
import { changeFinance, forgetFinance, useFinance } from '../store';
import { FinanceMenu } from './FinanceMenu';
import { RowLinks } from './RowLinks';

const app = vi.hoisted(() => ({ openLeaf: vi.fn(), saveFile: vi.fn<(blob: Blob, name: string) => void>() }));
vi.mock('../../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
// Statements lie in the large store of the browser or nowhere. Test pages do not have one.
vi.mock('../../../core/storage/database', async () => {
  const { Large, pretendDatabase } = await import('../../../core/storage/pretendDatabase');
  return pretendDatabase(new Large());
});
vi.mock('../../../core/ui/leaves', () => ({ openLeaf: app.openLeaf, leafKey: (kind: string, id: string) => `${kind}:${id}` }));
vi.mock('../../../core/storage/onlyHere', () => ({ canSaveHere: () => true }));
vi.mock('../../../core/export/saveFile', () => ({ saveFile: app.saveFile }));

const row = (id: string, more: Partial<Transaction> = {}): Transaction =>
  ({ id, accountId: 'a', importId: 'i', date: '2026-12-12', description: 'NETFLIX.COM', company: 'Netflix', amount: -1549, ...more });
const DATA = {
  ...EMPTY_FINANCE, accounts: [{ id: 'a', name: 'Checking', kind: 'checking' as const }], rows: [row('one'), row('two', { date: '2026-11-12' })],
  rules: [{ key: 'NETFLIX', category: 'Subscriptions' as const, at: 1 }], series: [{ key: 'NETFLIX', quiet: true }]
};
let host: HTMLElement;
let root: Root;
const onShow = vi.fn();
const close = vi.fn();
function Page({ shown }: { shown: number }) {
  const { data } = useFinance();
  return (
    <>
      {data.rows[0] && <RowLinks row={data.rows[0]} onShow={onShow} />}
      <nav><FinanceMenu data={data} shown={data.rows.slice(0, shown)} close={close} /></nav>
    </>
  );
}
/**
 * Waits in turns of the browser, not in milliseconds: saving takes a fixed number of steps, and each step gets its turn
 * however busy the machine is. Forty turns are never shorter than the 20 ms this waited before.
 */
const rest = () => act(async () => {
  for (let turn = 0; turn < 40; turn += 1) await new Promise((resolve) => { setTimeout(resolve); });
});
const show = async (shown = 2) => {
  await act(async () => root.render(<Page shown={shown} />));
  await rest();
};
const names = () => [...host.querySelectorAll('nav .menu-item')].map((one) => one.textContent);
const press = async (name: string) => {
  await act(async () => [...host.querySelectorAll('button')].find((one) => one.textContent === name)!.click());
  await rest();
};
const notes = () => localStore.get<Array<{ id: string; title: string; html: string }>>(STORAGE_KEYS.NOTES, []);

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  setActiveUserScopeId(null);
  await localStore.set(STORAGE_KEYS.NOTES, []);
  await localStore.remove(STORAGE_KEYS.FINANCE);
  forgetFinance();
  await changeFinance(() => DATA);
  for (const one of [onShow, close, app.openLeaf, app.saveFile]) one.mockReset();
  theWord.clear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('leads to the day of the payment in the calendar', async () => {
  await show();
  await press('Open this day in the calendar');
  expect(consumeAskedDay()).toBe('2026-12-12');
  expect(onShow).toHaveBeenCalledExactlyOnceWith('calendar');
});

it('writes one note about a payment, keeps it with that payment only, and opens it from then on', async () => {
  await show();
  await press('Write a note about it');
  const [note] = await notes();
  // What it cost is not in it, because notes can go to an account.
  expect(note).toMatchObject({ title: 'Netflix, December 12, 2026', html: '' });
  expect(consumeNoteToOpen(() => true)).toEqual({ id: note!.id, isWriting: true });
  expect(onShow).toHaveBeenCalledExactlyOnceWith('notes');
  const { rows } = await localStore.get(STORAGE_KEYS.FINANCE, EMPTY_FINANCE);
  expect(rows.map(({ noteId }) => noteId)).toEqual([note!.id, undefined]);
  await press('Open note');
  expect(app.openLeaf).toHaveBeenCalledExactlyOnceWith('note', note!.id, expect.any(HTMLElement));

  // The note was deleted. So the next press writes a new one, instead of opening nothing.
  await localStore.set(STORAGE_KEYS.NOTES, []);
  await act(async () => void window.dispatchEvent(new Event('playground:notes-updated')));
  await rest();
  await press('Write a note about it');
  expect(await notes()).toHaveLength(1);
});

it.each([
  ['ACME UTIL ACCT 12345678 AUTOPAY', 'Acme Util, December 12, 2026'],
  ['000123456789', 'Payment, December 12, 2026'],
  ['CHECK 1043', 'Payment, December 12, 2026'],
  ['Zelle payment to Katherine Walker 1TE0XYZ', 'Payment, December 12, 2026']
])('takes neither a number nor a person from "%s" into the note', async (description, title) => {
  await changeFinance((now) => ({ ...now, rows: [row('one', { description, company: undefined })] }));
  await show(1);
  await press('Write a note about it');
  const made = await notes();
  expect(made).toMatchObject([{ title, html: '' }]);
  // The day is the only number in it.
  expect(JSON.stringify(made.map(({ title: words, html }) => [words, html])).replace('12, 2026', '')).not.toMatch(/\d|Katherine/);
});

it('exports what is shown, or all of it, and the whole as a backup', async () => {
  await show(1);
  expect(names()).toEqual(['Export the 1 line shown (CSV)', 'Export all 2 lines (CSV)', 'Download a backup (JSON)', 'Delete all finance data']);
  await press('Export the 1 line shown (CSV)');
  expect(app.saveFile.mock.calls[0]![1]).toMatch(/^finance-\d{4}-\d\d-\d\d\.csv$/);
  expect(theWord.now()!.words).toBe(`Downloaded ${app.saveFile.mock.calls[0]![1]}`);
  expect(close).toHaveBeenCalledOnce();
  app.saveFile.mockImplementationOnce(() => { throw new Error('no room'); });
  await press('Download a backup (JSON)');
  expect(theWord.now()!.words).toBe('The file could not be made. Try again');
  await show(2);
  expect(names()).toEqual(['Export all 2 lines (CSV)', 'Download a backup (JSON)', 'Delete all finance data']);
  await act(async () => void (await changeFinance((now) => ({ ...now, rows: Array.from({ length: 5007 }, (_, at) => row(String(at))) }))));
  await show(0);
  expect(names()[0]).toBe('Export all 5,007 lines (CSV)');
});

it('deletes everything, but only after the question', async () => {
  await show();
  await press('Delete all finance data');
  await press('Keep it');
  expect((await localStore.get(STORAGE_KEYS.FINANCE, EMPTY_FINANCE)).rows).toHaveLength(2);
  await press('Delete all finance data');
  await press('Delete everything');
  // Not even an empty list stays behind.
  expect(await localStore.get(STORAGE_KEYS.FINANCE, null)).toBeNull();
  expect(theWord.now()!.words).toBe('All finance data is deleted');
  // Nothing is left to export or delete.
  expect(host.querySelector('nav')!.children).toHaveLength(0);
});

it('tells somebody with an account how long statements stay, and a guest nothing about it', async () => {
  const hint = 'They are removed when you have not used your account here for 30 days.';
  await show();
  expect(host.textContent).not.toContain(hint);
  await act(async () => {
    setActiveUserScopeId('aaaaaaaa-0000-4000-8000-000000000001');
    await changeFinance(() => DATA);
  });
  await show();
  expect(host.textContent).toContain(hint);
});

it('says when nothing could be deleted', async () => {
  await show();
  vi.spyOn(localStore, 'remove').mockRejectedValueOnce(new Error('the storage does not answer'));
  await press('Delete all finance data');
  await press('Delete everything');
  expect((await localStore.get(STORAGE_KEYS.FINANCE, EMPTY_FINANCE)).rows).toHaveLength(2);
  expect(theWord.now()!.words).toBe('That did not work. Nothing was deleted');
});
