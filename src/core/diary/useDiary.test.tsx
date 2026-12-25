// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppView } from '../theme/ThemeContext';

/** The part that saves lines. It has its own tests. */
const keeper = vi.hoisted(() => ({ startDiary: vi.fn(), openDiary: vi.fn(async () => undefined) }));
vi.mock('./keeper', () => keeper);

let lines: [string, Record<string, unknown> | undefined][];
let app: { scope: typeof import('../storage/scope'); store: typeof import('../storage/accountStore'); record: typeof import('./record') };
let root: ReturnType<typeof createRoot>;
let draw: (history: { stack: AppView[]; index: number }, commandOpen?: boolean) => Promise<void>;
const pass = (seconds: number) => act(async () => { await vi.advanceTimersByTimeAsync(seconds * 1000); });
const at = (...stack: AppView[]) => ({ stack, index: stack.length - 1 });
const newLines = () => lines.splice(0);
function look(state: 'visible' | 'hidden') {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 5) });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  localStorage.clear();
  app = { scope: await import('../storage/scope'), store: await import('../storage/accountStore'), record: await import('./record') };
  const { useDiary } = await import('./useDiary');
  function App({ history, commandOpen }: { history: { stack: AppView[]; index: number }; commandOpen: boolean }) {
    useDiary(history, commandOpen);
    return null;
  }
  root = createRoot(document.createElement('div'));
  draw = (history, commandOpen = false) => act(async () => root.render(<App history={history} commandOpen={commandOpen} />));
  lines = [];
  app.record.setDiaryKeeper({ take: (_uid, { action, details }) => { lines.push([action, details]); }, settle: async () => {} });
});
afterEach(async () => {
  await act(async () => root.unmount());
  app.scope.setActiveUserScopeId(null);
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const signIn = (uid: string) => act(async () => { app.scope.setActiveUserScopeId(uid); app.store.markAccountLoaded(); });

it('begins once the account and its tasks are there, and once for each stay', async () => {
  await draw(at('home'));
  expect(keeper.startDiary).toHaveBeenCalledOnce();
  await act(async () => { app.scope.setActiveUserScopeId('ann'); });
  expect(newLines()).toEqual([]);
  await act(async () => app.store.markAccountLoaded());
  expect(newLines()).toEqual([['app.open', { screen: 'home', open: 0 }]]);
  expect(keeper.openDiary).toHaveBeenCalledExactlyOnceWith('ann');
  await act(async () => app.store.markAccountLoaded());
  expect(newLines()).toEqual([]);

  await signIn('bob');
  await signIn('ann');
  expect(newLines()).toEqual([['app.open', { screen: 'home', open: 0 }], ['app.open', { screen: 'home', open: 0, again: true }]]);
  expect(keeper.openDiary.mock.calls).toEqual([['ann'], ['bob'], ['ann']]);
});

it('leaves out what happens before the tasks are there, such as the way back from signing in with Google', async () => {
  await draw(at('home'));
  await act(async () => { app.scope.setActiveUserScopeId('ann'); });
  await pass(3);
  await draw(at('home', 'settings'));
  look('hidden');
  await pass(3);
  look('visible');
  await act(async () => app.store.markAccountLoaded());
  await pass(4);
  await draw(at('home', 'settings', 'notes'));
  expect(newLines()).toEqual([
    ['app.open', { screen: 'settings', open: 0 }],
    ['screen.open', { screen: 'notes', before: 'settings', seconds: 4, open: 0 }]
  ]);
});

it('looks at the diary again when a vault is turned on, because it has to be encrypted then', async () => {
  const session = await import('../crypto/e2eeSession');
  session.markUserUnencrypted('ann');
  await draw(at('home'));
  await signIn('ann');
  expect(keeper.openDiary).toHaveBeenCalledOnce();
  const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await act(async () => { await session.storeUnlockedDek('ann', { __e2ee_keyring: 1, kid: 'k1' } as never, dek); });
  expect(keeper.openDiary).toHaveBeenCalledTimes(2);
  await act(async () => { await session.lockVaultForUser('ann'); });
  expect(keeper.openDiary).toHaveBeenCalledTimes(2);
  // Locking takes the tasks away. After unlocking they are read again.
  await act(async () => { await session.storeUnlockedDek('ann', { __e2ee_keyring: 1, kid: 'k1' } as never, dek); app.store.markAccountLoaded(); });
  expect(keeper.openDiary).toHaveBeenCalledTimes(3);
  expect(newLines()).toEqual([['app.open', { screen: 'home', open: 0 }], ['app.open', { screen: 'home', open: 0, again: true }]]);
});

it('follows the way through the app, with how long each screen was really seen', async () => {
  await draw(at('home'));
  await signIn('ann');
  newLines();
  await pass(10);
  const first = at('home', 'reminder');
  await draw(first);
  await pass(5);
  await draw(first, true);
  await pass(1);
  const second = at('home', 'reminder', 'notes');
  await draw(second);
  await draw({ stack: second.stack, index: 1 });
  await draw(second);
  expect(newLines()).toEqual([
    ['screen.open', { screen: 'reminder', before: 'home', seconds: 10, open: 0 }],
    ['command.open', { screen: 'reminder' }],
    ['screen.open', { screen: 'notes', before: 'reminder', seconds: 6, open: 0, from: 'command' }],
    ['screen.open', { screen: 'reminder', before: 'notes', seconds: 0, open: 0, how: 'back' }],
    ['screen.open', { screen: 'notes', before: 'reminder', seconds: 0, open: 0, how: 'forward' }]
  ]);
});

it('stops the clocks while the app is hidden, and finishes everything when it is left', async () => {
  const finish = vi.fn();
  app.record.onDiaryBreak(finish);
  await draw(at('home'));
  await signIn('ann');
  newLines();
  await pass(20);
  look('hidden');
  await pass(300);
  look('visible');
  await pass(7);
  await draw(at('home', 'notes'));
  expect(newLines()).toEqual([
    ['app.hide', { screen: 'home', seconds: 20 }], ['app.show', { screen: 'home', away: 300 }],
    ['screen.open', { screen: 'notes', before: 'home', seconds: 27, open: 0 }]
  ]);
  window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true })); // It may come back as it was.
  expect(finish.mock.calls).toEqual([['hide'], ['leave']]);
  window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }));
  expect(finish).toHaveBeenLastCalledWith('close');
});

it('writes nothing for guests, and nothing at all without a cloud', async () => {
  await draw(at('home'));
  await draw(at('home', 'notes'));
  look('hidden');
  look('visible');
  expect(lines).toEqual([]);
  await act(async () => root.unmount());
  keeper.startDiary.mockClear();
  vi.stubEnv('VITE_SUPABASE_URL', '');
  root = createRoot(document.createElement('div'));
  await draw(at('home'));
  await signIn('ann');
  expect(keeper.startDiary).not.toHaveBeenCalled();
  expect(lines).toEqual([]);
});
