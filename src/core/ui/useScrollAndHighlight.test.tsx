// @vitest-environment jsdom
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPendingHighlightTarget } from '../bridge/playgroundBridge';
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
});
