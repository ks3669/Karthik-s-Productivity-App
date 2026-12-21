// @vitest-environment jsdom
import { Editor } from '@tiptap/react';
import { afterEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { createNoteTipTapExtensions } from './tiptapConfig';
import { prepareTidy } from './tidyDraft';
import { prettifyNoteWithCache } from './noteImporter';

vi.mock('../../../core/storage/cloudSyncAdapter', () => ({ isCloudSyncConfigured: () => false }));

let editor: Editor;
function setup(content: string) {
  setActiveUserScopeId('one');
  editor = new Editor({ extensions: createNoteTipTapExtensions(), content });
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ ok: true, available: true, result: { markdown: '## Reviewed', reminders: [] } })
  );
}

afterEach(() => {
  editor.destroy();
  setActiveUserScopeId(null);
  vi.restoreAllMocks();
});

it('previews without writing and restores exact rich text on undo', async () => {
  setup('<p><strong>Important</strong> date</p>');
  const original = editor.getJSON();
  const draft = await prepareTidy(editor, 'Title');
  expect(editor.getJSON()).toEqual(original);
  const undo = draft.apply();
  expect(editor.getHTML()).toContain('<h2>Reviewed</h2>');
  expect(undo?.()).toBe(true);
  expect(editor.getJSON()).toEqual(original);
});

it('keeps content beyond 6000 characters and sends only the selected text', async () => {
  const tail = 'A'.repeat(6500) + ' END';
  const send = setup('<p>Start</p><p><strong>' + tail + '</strong></p>');
  await expect(prepareTidy(editor, '')).rejects.toThrow('6,000');
  expect(send).not.toHaveBeenCalled();
  editor.commands.setTextSelection({ from: 1, to: 6 });
  const draft = await prepareTidy(editor, '');
  expect(JSON.parse(String(send.mock.calls[0][1]?.body)).text).toBe('Start');
  expect(draft.apply()).toBeTruthy();
  expect(editor.getHTML()).toContain('<strong>' + tail + '</strong>');
});

it('leaves text on both sides of a partial selection intact', async () => {
  setup('<p><strong>Before</strong> middle <em>after</em></p>');
  editor.commands.setTextSelection({ from: 8, to: 14 });
  const draft = await prepareTidy(editor, '');
  expect(draft.original).toBe('middle');
  expect(draft.apply()).toBeTruthy();
  expect(editor.getHTML()).toContain('<strong>Before</strong>');
  expect(editor.getHTML()).toContain('<em>after</em>');
});

it('rejects edits during generation, changes during review and undo after typing', async () => {
  setup('<p>Original</p>');
  const pending = prepareTidy(editor, '');
  editor.commands.insertContent('NEW');
  expect((await pending).apply()).toBeNull();
  const draft = await prepareTidy(editor, '');
  editor.commands.insertContent('More');
  expect(draft.apply()).toBeNull();
  expect(editor.getText()).toContain('NEW');
  const undo = (await prepareTidy(editor, '')).apply();
  editor.commands.insertContent('Later');
  expect(undo?.()).toBe(false);
  expect(editor.getText()).toContain('Later');
});

it('isolates account caches and rejects stale account previews', async () => {
  const send = setup('<p>Same text</p>');
  const draft = await prepareTidy(editor, '');
  expect((await prepareTidy(editor, '')).result.cached).toBe(true);
  setActiveUserScopeId('two');
  expect(draft.apply()).toBeNull();
  await prepareTidy(editor, '');
  expect(send).toHaveBeenCalledTimes(2);
});

it('retries after an offline fallback and refuses empty suggestions', async () => {
  const send = setup('<p>Draft</p>');
  send.mockRejectedValueOnce(new Error('offline'));
  expect((await prettifyNoteWithCache('', 'Draft')).source).toBe('local');
  expect((await prettifyNoteWithCache('', 'Draft')).source).toBe('gemini');
  send.mockResolvedValueOnce(Response.json({ok:true, available:true, result:{markdown:'   '}}));
  expect((await prettifyNoteWithCache('', 'Other')).source).toBe('local');
  expect(editor.getText()).toBe('Draft');
});
