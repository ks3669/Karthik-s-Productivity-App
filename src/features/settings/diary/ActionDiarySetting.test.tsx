// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DiaryState } from '../../../core/diary/server';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { theWord } from '../../../core/ui/useSay';
import { ActionDiarySetting } from './ActionDiarySetting';

const diary = vi.hoisted(() => ({
  state: 'on', heard: () => {},
  chooseDiary: vi.fn(), forgetDiary: vi.fn(), send: vi.fn(), exportDiary: vi.fn(async () => '{"visits":[]}'), triggerDownload: vi.fn()
}));
vi.mock('../../../core/diary/keeper', () => ({
  chooseDiary: diary.chooseDiary, forgetDiary: diary.forgetDiary, send: diary.send, diaryStateNow: () => diary.state,
  subscribeDiary: (heard: () => void) => { diary.heard = heard; return () => {}; }
}));
vi.mock('../../../core/diary/book', () => ({ exportDiary: diary.exportDiary }));
vi.mock('../../../core/export/runExport', () => ({ triggerDownload: diary.triggerDownload }));

const host = document.createElement('div');
document.body.append(host);
let root: ReturnType<typeof createRoot>;
const become = (state: DiaryState) => act(async () => { diary.state = state; diary.heard(); });
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((one) => (one.getAttribute('aria-label') ?? one.textContent) === label);
const click = (label: string) => act(async () => button(label)!.click());
const said = () => theWord.now()?.words;
const isOn = () => host.querySelector('[role=switch]')?.getAttribute('aria-checked');

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setActiveUserScopeId('ann');
  diary.state = 'on';
  diary.chooseDiary.mockImplementation(async (_uid: string, allow: boolean) => { diary.state = allow ? 'on' : 'off'; diary.heard(); });
  root = createRoot(host);
  await act(async () => root.render(<ActionDiarySetting />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  theWord.clear();
  setActiveUserScopeId(null);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('is not there for guests, or while the database has no diary', async () => {
  await become('none');
  expect(host.innerHTML).toBe('');
  await become('checking');
  expect(host.innerHTML).toBe('');
});

it('turns the diary off and on again', async () => {
  expect(isOn()).toBe('true');
  await click('Action Diary');
  expect(diary.chooseDiary).toHaveBeenLastCalledWith('ann', false);
  expect(isOn()).toBe('false');
  expect(host.textContent).toContain('What it already holds stays until you delete it.');
  await click('Action Diary');
  expect(diary.chooseDiary).toHaveBeenLastCalledWith('ann', true);
  diary.chooseDiary.mockRejectedValueOnce(new Error('offline'));
  await click('Action Diary');
  expect(said()).toBe('We could not reach the server. Please try again.');
  expect(isOn()).toBe('true');
});

it('gives them a copy, with the last lines in it', async () => {
  await click('Download');
  expect(diary.send).toHaveBeenCalledExactlyOnceWith('ann');
  expect(diary.send.mock.invocationCallOrder[0]).toBeLessThan(diary.exportDiary.mock.invocationCallOrder[0]);
  const [file, name] = diary.triggerDownload.mock.lastCall as [Blob, string];
  expect(name).toMatch(/^action-diary-\d{4}-\d\d-\d\d\.json$/);
  expect([file.type, file.size]).toEqual(['application/json', 13]);
  expect(said()).toBe(`Downloaded ${name}`);
  diary.exportDiary.mockRejectedValueOnce(new Error('offline'));
  await click('Download');
  expect(host.textContent).toContain('We could not reach the server.');
  expect(diary.triggerDownload).toHaveBeenCalledOnce();
});

it('deletes only after asking', async () => {
  await click('Delete');
  expect(diary.forgetDiary).not.toHaveBeenCalled();
  await click('Keep it');
  expect(diary.forgetDiary).not.toHaveBeenCalled();
  await click('Delete');
  await click('Delete the diary');
  expect(diary.forgetDiary).toHaveBeenCalledExactlyOnceWith('ann');
  expect(said()).toBe('Your diary is deleted');
});

it('can still be read and deleted when nothing more is written', async () => {
  for (const [state, text] of [['closed', 'paused for everyone'], ['full', 'no room for more']] as const) {
    await become(state);
    expect(host.textContent).toContain(text);
    expect(isOn()).toBeUndefined();
    expect([button('Download'), button('Delete')].every(Boolean)).toBe(true);
  }
});
