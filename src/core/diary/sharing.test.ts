// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rpc } from '../contributions/api';
import { setActiveUserScopeId } from '../storage/scope';
import { finishOpenLines, setDiaryKeeper } from './record';
import { recordedNews } from './sharing';

vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => 'test-only' }));

const SHARE = '3f1c2a10-0000-4000-8000-000000000001';
let lines: [string, string | undefined, unknown][];
const answers = (answer: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => Response.json(answer, { status })));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  setActiveUserScopeId('ann');
  lines = [];
  setDiaryKeeper({ take: (_uid, { action, item, details }) => { lines.push([action, item, details]); }, settle: async () => {} });
});
afterEach(() => {
  setDiaryKeeper(null);
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('writes down what was done with a shared note, and never with whom', async () => {
  answers(SHARE);
  await rpc('ann', 'invite', { recipient: 'user-77', handle: 'bob77', title: 'Trip', lines: ['Rome'], source: 'note-1', access: 'write' });
  answers({});
  for (const action of ['accept', 'decline', 'revoke', 'leave', 'delete', 'delete_all']) await rpc('ann', action, { id: SHARE });
  await rpc('ann', 'permission', { id: SHARE, access: 'read' });
  await rpc('ann', 'combine', { id: SHARE, others: { 'share-2': 4, 'share-3': 1 }, lines: ['Rome'] });
  expect(lines).toEqual([
    ['share.invite', SHARE, { note: 'note-1', access: 'write' }],
    ['share.accept', SHARE, undefined], ['share.refuse', SHARE, undefined], ['share.stop', SHARE, undefined],
    ['share.leave', SHARE, undefined], ['share.tidy', SHARE, undefined], ['share.erase', SHARE, undefined],
    ['share.access', SHARE, { access: 'read' }], ['share.join', SHARE, { count: 3 }]
  ]);
  expect(JSON.stringify(lines)).not.toMatch(/user-77|bob77|Trip|Rome/);
});

it('says that they looked at the news, and how much of it was new', () => {
  recordedNews(2, () => {})();
  expect(lines).toEqual([['share.news', undefined, { count: 2 }]]);
});

it('writes nothing that did not happen, and nothing that the app asks by itself', async () => {
  answers({ message: 'unavailable' }, 400);
  await expect(rpc('ann', 'leave', { id: SHARE })).rejects.toThrow();
  answers({ items: [] });
  for (const action of ['inbox', 'open', 'library', 'seen', 'names', 'search', 'previous']) await rpc('ann', action, { id: SHARE });
  expect(lines).toEqual([]);
});

it('makes one line of all saves in a sitting', async () => {
  answers({ saved: true });
  for (let i = 0; i < 5; i++) {
    await rpc('ann', 'document', { id: SHARE, revision: i, lines: ['Rome'] });
    vi.advanceTimersByTime(10_000);
  }
  expect(lines).toEqual([]);
  finishOpenLines('leave');
  await rpc('ann', 'document', { id: SHARE, revision: 6, lines: ['Rome'] });
  vi.advanceTimersByTime(120_000);
  expect(lines).toEqual([['share.edit', SHARE, { seconds: 40 }], ['share.edit', SHARE, { seconds: 0 }]]);
});
