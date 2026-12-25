// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ExportChoices } from './ExportChoices';

const runExport = vi.hoisted(() => vi.fn<(...what: unknown[]) => Promise<{ name: string; missing: string[] }>>());
vi.mock('./runExport', () => ({ runExport }));

it('says that it makes the file, closes the menu when it is there, and says when it did not work', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const onDone = vi.fn();
  await act(async () =>
    root.render(<ExportChoices label="Download this note" scope="note-single" note={{ id: 'plan', title: 'Garden plan' }} onDone={onDone} />)
  );
  const says = () => host.querySelector('[role="status"]')!.textContent;
  const chips = () => [...host.querySelectorAll('button')];
  const press = (name: string) => act(async () => chips().find((one) => one.textContent === name)!.click());
  expect(host.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Download this note');
  expect(chips().map((one) => one.textContent)).toEqual(['PDF', 'Word', 'CSV', 'Markdown']);

  let fail = (_reason: Error) => {};
  runExport.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  await press('PDF');
  expect(runExport).toHaveBeenCalledExactlyOnceWith('note-single', 'pdf', { singleNoteId: 'plan', singleNoteTitle: 'Garden plan' });
  expect(says()).toBe('Making the file…');
  expect(chips().every((one) => one.disabled)).toBe(true);
  await act(async () => fail(new Error('no connection')));
  expect(says()).toBe('That did not work. Try again.');
  expect(onDone).not.toHaveBeenCalled();

  // A PDF that is not complete: the menu stays and says so, with the other kinds right there.
  runExport.mockResolvedValueOnce({ name: 'note-garden-plan-2026-12-24.pdf', missing: ['த', '🥛'] });
  await press('PDF');
  expect(says()).toBe('Downloaded, but a PDF has no signs like “த” or “🥛”. Word and Markdown have it all.');
  expect(onDone).not.toHaveBeenCalled();

  runExport.mockResolvedValueOnce({ name: 'note-garden-plan-2026-12-24.docx', missing: [] });
  await press('Word');
  expect(onDone).toHaveBeenCalledOnce();
  expect(says()).toBe('Download this note');
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
