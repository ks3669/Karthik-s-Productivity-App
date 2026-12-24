// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { SmartSearchSetting } from './SmartSearchSetting';

const server = vi.hoisted(() => ({ value: { state: 'none', choose: vi.fn(), retry: vi.fn() } }));
vi.mock('../../core/search/useServerSearch', () => ({ useServerSearch: () => server.value }));

it('shows where smart search stands, and turns it on and off', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const { choose, retry } = server.value;
  const host = document.createElement('div');
  const root = createRoot(host);
  const show = async (state: string) => {
    server.value = { ...server.value, state };
    await act(async () => root.render(<SmartSearchSetting />));
    return host.querySelector('button');
  };
  // Nothing to choose for guests, for accounts with a vault, or while the main switch is off.
  expect(await show('none')).toBeNull();
  expect(await show('checking')).toBeNull();
  for (const [state, on] of [['ask', false], ['off', false], ['on', true], ['resting', true]] as const) {
    const button = (await show(state))!;
    expect(button.getAttribute('role')).toBe('switch');
    expect(button.getAttribute('aria-checked')).toBe(String(on));
    button.click();
    expect(choose).toHaveBeenLastCalledWith(!on);
  }
  const button = (await show('failed'))!;
  expect(button.textContent).toBe('Try again');
  button.click();
  expect(retry).toHaveBeenCalledOnce();
  expect(choose).toHaveBeenCalledTimes(4);
  act(() => root.unmount());
});
