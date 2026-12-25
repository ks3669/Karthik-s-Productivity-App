// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DeleteAccount } from './DeleteAccount';

const auth = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('./AuthContext', () => ({ useAuth: () => auth.current }));
vi.mock('../export/runExport', () => ({ runExport: vi.fn() }));
vi.mock('./accountDeletion', async (original) => ({
  ...(await original<typeof import('./accountDeletion')>()),
  getIdentityMethods: () => ['password']
}));

it('says that nothing was deleted only while that is certain', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView = vi.fn();
  const lost = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  const signedIn = {
    user: { id: 'ann', username: 'ann', email: 'ann@example.invalid', provider: 'supabase' },
    identityConfirmed: false, confirmIdentity: lost, confirmIdentityWith: lost, cancelDeletion: vi.fn(), deleteAccount: lost
  };
  auth.current = signedIn;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const show = () => act(async () => root.render(<DeleteAccount />));
  const press = (name: string) => act(async () => [...host.querySelectorAll('button')].find((one) => one.textContent === name)!.click());
  const type = (value: string) => act(async () => {
    const field = host.querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const answer = () => host.querySelector('[role="alert"]')!.textContent;

  await show();
  await press('Delete my account…');
  await press('Continue');
  await type('made up');
  await press('Confirm it is me');
  expect(answer()).toBe('Could not reach your account. Nothing was deleted. Check your connection and try again.');

  // In the last step the request may have arrived, so nobody may promise that.
  auth.current = { ...signedIn, identityConfirmed: true };
  await show();
  await type('ann');
  await press('Delete forever');
  expect(lost).toHaveBeenCalledTimes(2);
  expect(answer()).not.toContain('Nothing was deleted');

  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
