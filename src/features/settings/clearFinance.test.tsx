// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { EMPTY_FINANCE } from '../../domain/finance/types';
import { changeFinance, loadFinance } from '../finance/store';
import { ClearGuestWorkspace } from './DataGroup';

vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
// Statements lie in the large store of the browser or nowhere. Test pages do not have one.
vi.mock('../../core/storage/database', async () => {
  const { Large, pretendDatabase } = await import('../../core/storage/pretendDatabase');
  return pretendDatabase(new Large());
});
vi.mock('../../core/auth/AuthContext', () => ({ useAuth: () => ({ status: 'guest', user: null }) }));

it('leaves nothing of the statements of a guest, also not in a Finance page that still holds them', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const line = { id: 'one', accountId: 'a', importId: 'i', date: '2026-12-01', description: 'MAPLE COURT RENT', amount: -145000 };
  await changeFinance((now) => ({ ...now, rows: [line] }));
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => root.render(<ClearGuestWorkspace />));
  const press = (name: string) => act(async () => [...host.querySelectorAll('button')].find((one) => one.textContent === name)!.click());
  await press('Clear data');
  await press('Delete all of it');
  await vi.waitFor(async () => expect(await loadFinance()).toEqual(EMPTY_FINANCE));

  // The next change begins with nothing. Before, it would have saved the deleted lines again.
  await changeFinance((now) => ({ ...now, rules: [{ key: 'RENT', at: 1 }] }));
  expect((await localStore.get(STORAGE_KEYS.FINANCE, EMPTY_FINANCE)).rows).toEqual([]);
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
