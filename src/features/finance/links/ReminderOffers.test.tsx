// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { removeReminder } from '../../../core/bridge/savedReminder';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { theWord } from '../../../core/ui/useSay';
import { findSeries } from '../../../domain/finance/find';
import { EMPTY_FINANCE, type FinanceData, type Series, type Transaction } from '../../../domain/finance/types';
import type { ReminderItem } from '../../../domain/reminders/types';
import { forgetFinance, useFinance } from '../store';
import { ReminderOffers } from './ReminderOffers';
import { SeriesReminder } from './SeriesReminder';
import { useHasOffers } from './useOffers';

const app = vi.hoisted(() => ({ openLeaf: vi.fn(), canSave: true }));
vi.mock('../../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
// Statements lie in the large store of the browser or nowhere. Test pages do not have one.
vi.mock('../../../core/storage/database', async () => {
  const { Large, pretendDatabase } = await import('../../../core/storage/pretendDatabase');
  return pretendDatabase(new Large());
});
vi.mock('../../../core/ui/leaves', () => ({ openLeaf: app.openLeaf, leafKey: (kind: string, id: string) => `${kind}:${id}` }));
vi.mock('../../../core/storage/onlyHere', () => ({ canSaveHere: () => app.canSave }));

const TODAY = '2026-12-31';
const charge = (name: string, more: Partial<Series> = {}): Series => ({
  key: name.toUpperCase(), name, rhythm: 'monthly', amount: -1549, varies: false, rowIds: ['1', '2', '3'],
  last: '2026-12-12', next: '2027-01-12', sure: true, ...more
});

let host: HTMLElement;
let root: Root;
let hasOffers = false;
function Page({ series }: { series: Series[] }) {
  const { data } = useFinance();
  hasOffers = useHasOffers(series, data.series, TODAY);
  return (
    <>
      <ReminderOffers series={series} marks={data.series} today={TODAY} />
      <footer>{series.map(({ key, name }) => <SeriesReminder key={key} seriesKey={key} name={name} marks={data.series} />)}</footer>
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
const show = async (...series: Series[]) => {
  await act(async () => root.render(<Page series={series} />));
  await rest();
};
const rows = () => [...host.querySelectorAll('.finance-offer')].map((one) => one.querySelector('.finance-offer-words')!.textContent);
const button = (name: string, within: ParentNode = host) =>
  [...within.querySelectorAll('button')].find((one) => (one.getAttribute('aria-label') ?? one.textContent) === name);
const press = async (name: string) => {
  await act(async () => {
    button(name)!.focus();
    button(name)!.click();
  });
  await rest();
};
const undo = async () => {
  await act(async () => theWord.now()!.undo!());
  await rest();
};
const reminders = () => localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
/** All that is in them, without the id and the times. Those are random digits, and an amount can be among them by chance. */
const allOf = (made: unknown) => JSON.stringify(made, (key, value: unknown) => (['id', 'createdAt', 'updatedAt'].includes(key) ? undefined : value));
const marks = async () => (await localStore.get<FinanceData>(STORAGE_KEYS.FINANCE, EMPTY_FINANCE)).series;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  setActiveUserScopeId(null);
  await localStore.set(STORAGE_KEYS.REMINDERS, []);
  await localStore.remove(STORAGE_KEYS.FINANCE);
  forgetFinance();
  app.canSave = true;
  app.openLeaf.mockReset();
  theWord.clear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('offers only what is sure, goes out and has no answer yet, without the stars of a model', async () => {
  await show(
    charge('Netflix'), charge('Salary', { amount: 214836 }), charge('Gym', { sure: false }),
    charge('Phone', { rhythm: 'every blue moon' as Series['rhythm'] })
  );
  expect(rows()).toEqual(['Netflix about $15.49, monthly, next on Jan 12']);
  expect(host.querySelector('.ai, .ai-stars')).toBeNull();
  expect(hasOffers).toBe(true);
  await show(charge('Salary', { amount: 214836 }));
  expect(host.querySelector('.finance-offers')).toBeNull();
  expect(hasOffers).toBe(false);
});

it('makes the whole reminder, keeps which one it is, and leads to it', async () => {
  await show(charge('Netflix'), charge('Water', { rhythm: 'every three months', next: '2027-02-05', last: '2026-11-05' }));
  await press('Add reminder: Water');
  const [made] = await reminders();
  expect(made).toMatchObject({
    title: 'Water payment', category: 'finance', completed: false,
    schedule: { date: '2027-02-05', time: null, repeat: 'custom', customEvery: 3, customUnit: 'months' }
  });
  // Neither the amount nor anything else of the statement is in it, because reminders can go to an account.
  expect(allOf(made)).not.toMatch(/15\.49|1549|WATER/);
  expect(await marks()).toEqual([{ key: 'WATER', reminderId: made!.id }]);
  expect(theWord.now()!.words).toBe('Reminder added');
  // It stays where it was, and the keyboard with it.
  expect(rows()).toHaveLength(2);
  expect(document.activeElement).toBe(button('Reminder set: Water'));
  await press('Reminder set: Water');
  expect(app.openLeaf).toHaveBeenCalledExactlyOnceWith('reminder', made!.id, expect.any(HTMLElement));
  expect(button('Reminder set: Water', host.querySelector('footer')!)).toBeDefined();
});

it('takes no number of the bank and no name of a person into the reminder, and says what it is called', async () => {
  const months = ['2026-09-14', '2026-10-14', '2026-11-16', '2026-12-14'];
  const found = ['ACME UTIL ACCT 12345678 AUTOPAY', 'Zelle payment to Katherine Walker 1TE0XYZ'].flatMap((description, which) => findSeries(
    months.map((date, at): Transaction => ({ id: `${which}${at}`, accountId: 'a', importId: 'i', date, description, amount: -2499 - which })), TODAY
  ));
  expect(found.map(({ sure }) => sure)).toEqual([true, true]);
  await show(...found);
  // Finance itself may show the words of the bank. They are on this device only.
  for (const { name } of found) await press(`Add reminder: ${name}`);
  expect(theWord.now()!.words).toMatch(/^Reminder added as "(Acme Util payment|Payment)"$/);
  const made = await reminders();
  expect(made.map(({ title }) => title).sort()).toEqual(['Acme Util payment', 'Payment']);
  expect(allOf(made)).toContain('Acme Util payment');
  expect(allOf(made)).not.toMatch(/12345678|1TE0XYZ|Katherine|Walker|Zelle|24\.99|2499/i);
});

it('takes the reminder and the mark back with Undo', async () => {
  await show(charge('Netflix'));
  await press('Add reminder: Netflix');
  expect(hasOffers).toBe(true);
  await undo();
  expect([await reminders(), await marks()]).toEqual([[], []]);
  expect(button('Add reminder: Netflix')).toBeDefined();
});

it('offers again when the reminder was deleted, and not while it is still there', async () => {
  await show(charge('Netflix'));
  await press('Add reminder: Netflix');
  await act(async () => root.render(null));
  await show(charge('Netflix'));
  expect(host.querySelector('.finance-offers')).toBeNull();
  await act(async () => void (await removeReminder((await reminders())[0]!.id)));
  await rest();
  expect(button('Add reminder: Netflix')).toBeDefined();
  expect(host.querySelector('footer')!.textContent).toBe('');
});

it('never asks again about one that is not wanted, unless that is undone', async () => {
  await show(charge('Netflix'), charge('Water'));
  await press('Not this one: Netflix');
  expect(rows()).toEqual(['Water about $15.49, monthly, next on Jan 12']);
  expect(await marks()).toEqual([{ key: 'NETFLIX', quiet: true }]);
  expect(await reminders()).toEqual([]);
  expect(document.activeElement).toBe(button('Add reminder: Water'));
  await undo();
  expect(rows()).toHaveLength(2);
  expect(await marks()).toEqual([]);
});

it('shows three, and the others when somebody asks', async () => {
  await show(...['A', 'B', 'C', 'D', 'E'].map((name) => charge(name)));
  expect(rows()).toHaveLength(3);
  await press('Show all 5');
  expect(rows()).toHaveLength(5);
  expect(button('Show all 5')).toBeUndefined();
});

it('leaves no reminder behind when Finance cannot save, and says so', async () => {
  await show(charge('Netflix'));
  app.canSave = false;
  await press('Add reminder: Netflix');
  expect(await reminders()).toEqual([]);
  expect(theWord.now()).toMatchObject({ words: 'That was not saved. Try again' });
  expect(button('Add reminder: Netflix')).toBeDefined();
});

it('makes one reminder of a double press', async () => {
  await show(charge('Netflix'));
  await act(async () => {
    button('Add reminder: Netflix')!.click();
    button('Add reminder: Netflix')!.click();
  });
  await rest();
  expect(await reminders()).toHaveLength(1);
});

it('says to a signed-in person where a reminder is saved, and to a guest nothing', async () => {
  await show(charge('Netflix'));
  expect(host.textContent).not.toContain('account');
  await act(async () => root.render(null));
  setActiveUserScopeId('ann');
  await show(charge('Netflix'));
  expect(host.querySelector('.hint')!.textContent).toBe('A reminder is saved in your account with its name and day. Statements stay on this device.');
  setActiveUserScopeId(null);
});
