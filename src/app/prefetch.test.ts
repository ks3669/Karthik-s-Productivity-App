// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { prefetchFrom, prefetchService } from './prefetch';

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('../features/settings/AccountSettingsPage', () => {
  loads.count += 1;
  throw new Error('No network');
});

it('says nothing when a page cannot be loaded in advance, and tries again the next time', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  try {
    prefetchService('settings');
    prefetchService('settings');
    await vi.waitFor(() => expect(loads.count).toBe(1));
    await new Promise(done => setTimeout(done, 50));
    prefetchService('settings');
    await vi.waitFor(() => expect(loads.count).toBe(2));
    await new Promise(done => setTimeout(done, 50));
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off('unhandledRejection', unhandled);
  }
});

it('loads the page somebody came for, then its editor, and the other pages only after both', async () => {
  const order: string[] = [];
  let arrive = () => {};
  const page = (name: string) => () => { order.push(name); return {}; };
  vi.doMock('../features/pomodoro', page('timer'));
  vi.doMock('../features/reminders', page('reminders'));
  vi.doMock('../features/notes', () => ({
    loadEditor: () => {
      order.push('editor');
      return new Promise<void>((resolve) => { arrive = resolve; });
    }
  }));
  vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run));
  vi.stubGlobal('cancelIdleCallback', clearTimeout);
  try {
    const stop = prefetchFrom('notes');
    await vi.waitFor(() => expect(order).toEqual(['editor']));
    await new Promise((done) => setTimeout(done, 50));
    expect(order).toEqual(['editor']);
    arrive();
    await vi.waitFor(() => expect(order.sort()).toEqual(['editor', 'reminders', 'timer']));
    stop();
  } finally {
    vi.unstubAllGlobals();
  }
});
