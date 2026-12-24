// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DejaVuStrip } from './DejaVuStrip';
import { useDejaVuMatches } from './useDejaVuMatches';
import type { DejaVuMatch } from '../../../core/search/similarity';

vi.mock('./useDejaVuMatches', () => ({
  useDejaVuMatches: vi.fn()
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('offers Add as sub-task only for active matching reminders and invokes handler', () => {
  const matches: DejaVuMatch[] = [
    { kind: 'reminder', itemId: 'r-open', title: 'File taxes', score: 0.86, snippet: '', meta: { completed: false, postponeCount: 0 } },
    { kind: 'reminder', itemId: 'r-done', title: 'Old tax return', score: 0.8, snippet: '', meta: { completed: true, postponeCount: 0 } },
    { kind: 'note', itemId: 'n-tax', title: 'Tax checklist', score: 0.78, snippet: '' }
  ];
  vi.mocked(useDejaVuMatches).mockReturnValue(matches);
  const onAddAsSubtask = vi.fn();

  act(() => {
    root.render(
      <DejaVuStrip
        query="Download 1099 form"
        reminders={[]}
        onAddAsSubtask={onAddAsSubtask}
      />
    );
  });

  // The model on this device found all three, so each says so.
  expect([...host.querySelectorAll('.ai')].map((one) => one.textContent)).toEqual(['Similar task:', 'Done before:', 'Related note:']);
  expect(host.querySelector('.notice-text')?.textContent).toBe('Similar task: File taxes');

  const subButtons = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).filter((b) =>
    b.textContent?.includes('Add as sub-task')
  );
  expect(subButtons).toHaveLength(1);
  act(() => subButtons[0].click());
  expect(onAddAsSubtask).toHaveBeenCalledWith('r-open', 'File taxes');
});

it('hides Add as sub-task when handler is omitted or query is blank', () => {
  vi.mocked(useDejaVuMatches).mockReturnValue([
    { kind: 'reminder', itemId: 'r-open', title: 'File taxes', score: 0.86, snippet: '', meta: { completed: false } }
  ]);

  act(() => {
    root.render(<DejaVuStrip query="   " reminders={[]} onAddAsSubtask={vi.fn()} />);
  });
  expect(host.textContent).not.toContain('Add as sub-task');

  act(() => {
    root.render(<DejaVuStrip query="Download 1099" reminders={[]} />);
  });
  expect(host.textContent).not.toContain('Add as sub-task');
});
