// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../../core/storage/scope';
import { localStore } from '../../core/storage/localStore';
import { useEmailReview } from './useEmailReview';
import { parseAndFilterGmailExport } from './utils/gmailParser';

vi.mock('./utils/gmailParser', () => ({ parseAndFilterGmailExport: vi.fn() }));

afterEach(() => {
  setActiveUserScopeId(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['cancel', 'switch'])('discards delayed mail after %s without calling AI or saving', async mode => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setActiveUserScopeId('first');
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected request'));
  vi.spyOn(localStore, 'get').mockResolvedValue(null);
  const save = vi.spyOn(localStore, 'set').mockResolvedValue(undefined);
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const parse = vi.mocked(parseAndFilterGmailExport);
  parse.mockClear().mockImplementationOnce(async () => {
    await gate;
    return { scannedTotal: 1, recentCount: 1, filtered: [
      { id: 'sample', subject: 'Review', from: 'Example', snippet: 'Private', sentIso: '2026-01-01', score: 1 }
    ] };
  });

  let review!: ReturnType<typeof useEmailReview>;
  function Review() {
    review = useEmailReview();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(<Review />));
    await act(async () => {
      const pending = review.runGmailFileImport(new File([], 'demo.zip'));
      if (mode === 'switch') setActiveUserScopeId('second');
      else review.cancelScan();
      finish();
      await pending;
    });
    expect(parse.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(network).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(review.reviewState.status).toBe('idle');
  } finally {
    act(() => root.unmount());
  }
});
