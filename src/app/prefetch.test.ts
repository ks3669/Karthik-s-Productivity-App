// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { PAGES, prefetchFrom, prefetchService } from './prefetch';

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('../features/settings/AccountSettingsPage', () => {
  loads.count += 1;
  throw new Error('No network');
});

it('says nothing when a page cannot be loaded in advance, and tries again the next time', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  // Without a network nothing is asked for a second time by itself.
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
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
    vi.restoreAllMocks();
  }
});

it('gives everybody who needs a page the same one, so that nobody draws it before its styles', async () => {
  vi.doMock('../features/about/AboutPage', () => ({ AboutPage: () => null }));
  const first = PAGES.about();
  expect(PAGES.about()).toBe(first);
  await first;
  expect(PAGES.about()).toBe(first);
});

it('loads the page somebody came for, then its editor, and the other pages only after both', async () => {
  const order: string[] = [];
  let arrive = () => {};
  const page = (name: string) => () => { order.push(name); return {}; };
  // What opens on a page comes before the other pages. These files are small.
  for (const [file, name] of Object.entries({
    '../features/home/TodayPage': 'today', '../features/home/StartPage': 'start', './CommandPalette': 'search',
    '../features/reminders/OpenedReminder': 'one reminder', '../features/notes/OpenedNote': 'one note'
  })) vi.doMock(file, page(name));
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
    await vi.waitFor(() => expect(order).toHaveLength(8));
    expect(order.slice(1, 6).sort()).toEqual(['one note', 'one reminder', 'search', 'start', 'today']);
    expect(order.slice(6).sort()).toEqual(['reminders', 'timer']);
    stop();
  } finally {
    vi.unstubAllGlobals();
  }
});
