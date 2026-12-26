// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { prefetchService } from './prefetch';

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
