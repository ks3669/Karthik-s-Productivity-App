// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runExport } from '../export/runExport';
import { chooseServerSearch } from '../search/serverSearch';
import { setActiveUserScopeId } from '../storage/scope';
import { setDiaryKeeper } from './record';

vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => 'test-only' }));
vi.mock('../export/collectExportData', () => ({ collectExportBundle: async () => ({ reminders: [], notes: [] }) }));

let lines: unknown[];
beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  setActiveUserScopeId('ann');
  lines = [];
  setDiaryKeeper({ take: (_uid, { action, item, details }) => { lines.push([action, item, details]); }, settle: async () => {} });
});
afterEach(() => {
  setDiaryKeeper(null);
  setActiveUserScopeId(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('says what they took out of the app, and never the name of the file', async () => {
  URL.createObjectURL ??= () => '';
  URL.revokeObjectURL ??= () => {};
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made-up');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await runExport('all', 'json');
  await runExport('note-single', 'md', { singleNoteId: 'trip1', singleNoteTitle: 'Trip to Rome' });
  expect(lines).toEqual([
    ['export.run', undefined, { scope: 'all', format: 'json' }],
    ['export.run', 'trip1', { scope: 'note-single', format: 'md' }]
  ]);
});

it('writes down the answer to Smart Search, also when it could not be saved', async () => {
  const network = vi.fn<() => Promise<Response>>();
  vi.stubGlobal('fetch', network);
  network.mockResolvedValueOnce(Response.json('on')).mockResolvedValueOnce(new Response('', { status: 500 }));
  await chooseServerSearch('ann', true);
  await chooseServerSearch('ann', false);
  expect(lines).toEqual([
    ['tip.take', undefined, { tip: 'smart_search' }], ['tip.refuse', undefined, { tip: 'smart_search' }]
  ]);
  expect(network).toHaveBeenCalledTimes(2);
});
