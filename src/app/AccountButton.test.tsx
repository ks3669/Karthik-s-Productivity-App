// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { saveAvatar } from '../core/avatar/Avatar';
import { setActiveUserScopeId } from '../core/storage/scope';
import { AccountButton } from './AccountButton';

const photo = 'data:image/jpeg;base64,AAA=';
const alice = { accountId: 'alice', label: 'Account settings' };
let host: HTMLElement;
let root: Root;
const onOpen = vi.fn();

async function show(props: Partial<Parameters<typeof AccountButton>[0]> = {}) {
  await act(async () => root.render(<AccountButton label="Guest settings" onOpen={onOpen} {...props} />));
  return host.querySelector('button')!;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  onOpen.mockClear();
  setActiveUserScopeId(null);
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('gives guests a neutral icon that opens settings', async () => {
  const button = await show();
  expect(button.getAttribute('aria-label')).toBe('Guest settings');
  expect(button.querySelector('.lucide')).not.toBeNull();
  await act(async () => button.click());
  expect(onOpen).toHaveBeenCalledOnce();
});

it('shows the account picture, follows changes and drops it on sign-out', async () => {
  setActiveUserScopeId('alice');
  const button = await show(alice);
  expect(button.getAttribute('aria-label')).toBe('Account settings');
  expect(button.querySelector('svg:not(.lucide)')).not.toBeNull();
  await act(async () => saveAvatar('alice', photo));
  expect(button.querySelector('img')?.getAttribute('src')).toBe(photo);
  await act(async () => setActiveUserScopeId(null));
  expect((await show()).querySelector('img')).toBeNull();
});

it('flags a failed sync only while it lasts', async () => {
  let button = await show({ ...alice, syncIssue: true });
  expect(button.getAttribute('aria-label')).toBe('Account settings, sync issue');
  expect(host.querySelectorAll('.ws-alert-dot')).toHaveLength(1);
  button = await show(alice);
  expect(button.getAttribute('aria-label')).toBe('Account settings');
  expect(host.querySelector('.ws-alert-dot')).toBeNull();
});
