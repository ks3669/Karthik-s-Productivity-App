// @vitest-environment jsdom
import { createRoot } from 'react-dom/client';
import { Suspense, act, use } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePendingHighlightTarget, setPendingHighlightTarget } from '../bridge/playgroundBridge';
import { useScrollAndHighlight } from './useScrollAndHighlight';

function Harness({ targetId }: { targetId?: string }) {
  const { highlightedId, clearHighlight } = useScrollAndHighlight(
    'reminder',
    (id) => (id ? `[data-reminder-id="${id}"]` : '.reminder-card'),
    1
  );
  return (
    <div
      data-highlighted={highlightedId ?? ''}
      onClick={() => clearHighlight()}
    >
      {targetId ?? ''}
    </div>
  );
}

describe('useScrollAndHighlight', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('waits until a delayed target mounts and then runs the 3s rainbow highlight reliably', () => {
    setPendingHighlightTarget('reminder', 'rem-late');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    act(() => {
      root.render(<Harness targetId="rem-late" />);
    });

    // Simulate AnimatePresence / lazy transition taking 300ms before DOM element appears.
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(host.querySelector('[data-highlighted]')?.getAttribute('data-highlighted')).toBe('');

    const card = document.createElement('div');
    card.setAttribute('data-reminder-id', 'rem-late');
    card.getBoundingClientRect = () =>
      ({ top: 120, bottom: 220, left: 40, right: 440, width: 400, height: 100 }) as DOMRect;
    document.body.appendChild(card);

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(host.querySelector('[data-highlighted]')?.getAttribute('data-highlighted')).toBe('rem-late');

    // Ends automatically after 3s window.
    act(() => {
      vi.advanceTimersByTime(3100);
    });
    expect(host.querySelector('[data-highlighted]')?.getAttribute('data-highlighted')).toBe('');

    act(() => {
      root.unmount();
    });
  });

  /** A row that is on the page and in view. */
  const addRow = (id: string) => {
    const row = document.createElement('div');
    row.setAttribute('data-reminder-id', id);
    row.getBoundingClientRect = () =>
      ({ top: 120, bottom: 220, left: 40, right: 440, width: 400, height: 100 }) as DOMRect;
    document.body.appendChild(row);
  };
  const lit = (host: HTMLElement) => host.querySelector('[data-highlighted]')?.getAttribute('data-highlighted');

  it('still finds the target when React throws the first drawing of the page away', async () => {
    let letIn = () => {};
    const gate = new Promise<void>((done) => { letIn = done; });
    function SlowPage() {
      const { highlightedId } = useScrollAndHighlight('reminder', (id) => `[data-reminder-id="${id}"]`, 1);
      use(gate);
      return <div data-highlighted={highlightedId ?? ''} />;
    }
    addRow('rem-1');
    setPendingHighlightTarget('reminder', 'rem-1');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<Suspense fallback={null}><SlowPage /></Suspense>));
    await act(async () => letIn());
    act(() => { vi.advanceTimersByTime(200); });
    expect(lit(host)).toBe('rem-1');
    act(() => root.unmount());
  });

  it.each([[false, 'smooth', ''], [true, undefined, 'rem-far']])(
    'glides to a target that is out of sight, and is there at once with less motion: %s',
    (isStill, behavior, litAtOnce) => {
      vi.stubGlobal('matchMedia', () => ({ matches: isStill }));
      addRow('rem-far');
      const row = document.querySelector<HTMLElement>('[data-reminder-id="rem-far"]')!;
      row.getBoundingClientRect = () => ({ top: 5000, bottom: 5040, left: 40, right: 440, width: 400, height: 40 }) as DOMRect;
      row.scrollIntoView = vi.fn();
      setPendingHighlightTarget('reminder', 'rem-far');
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = createRoot(host);
      act(() => root.render(<Harness />));
      act(() => { vi.advanceTimersByTime(200); });
      expect(row.scrollIntoView).toHaveBeenCalledExactlyOnceWith(behavior ? { behavior, block: 'center' } : { block: 'center' });
      expect(lit(host)).toBe(litAtOnce);
      act(() => { vi.advanceTimersByTime(700); });
      expect(lit(host)).toBe('rem-far');
      act(() => root.unmount());
    }
  );

  it('lights up a target that is asked for while the page is open, and only that one', () => {
    addRow('rem-1');
    addRow('rem-2');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(<Harness />));
    act(() => { vi.advanceTimersByTime(200); });
    expect(lit(host)).toBe('');

    act(() => setPendingHighlightTarget('reminder', 'rem-1'));
    act(() => { vi.advanceTimersByTime(200); });
    expect(lit(host)).toBe('rem-1');
    act(() => setPendingHighlightTarget('reminder', 'rem-2'));
    act(() => { vi.advanceTimersByTime(200); });
    expect(lit(host)).toBe('rem-2');

    // One for another page is left for that page.
    act(() => setPendingHighlightTarget('notes', 'note-1'));
    expect(consumePendingHighlightTarget('notes')).toEqual({ id: 'note-1' });
    act(() => root.unmount());
  });
});
