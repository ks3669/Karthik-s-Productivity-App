// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import { recordLook } from './look';
import { setDiaryKeeper } from './record';

const lines: unknown[] = [];
beforeEach(() => {
  setActiveUserScopeId('ann');
  setDiaryKeeper({ take: (_uid, { action, details }) => { lines.push([action, details]); }, settle: async () => {} });
});
afterEach(() => {
  setDiaryKeeper(null);
  setActiveUserScopeId(null);
});

it('says what they changed about the look, and nothing for other settings', () => {
  recordLook({ palette: 'velvet' });
  recordLook({ homeMode: 'dark' });
  recordLook({ snowEffect: false });
  recordLook({ snowIntensity: 'light' } as object);
  recordLook(undefined as never);
  expect(lines).toEqual([
    ['app.look', { look: 'colors' }], ['app.look', { look: 'dark' }], ['app.look', { look: 'snow', to: 'off' }]
  ]);
});
