// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../../core/storage/scope';
import { localStore } from '../../core/storage/localStore';
import { EMPTY_EMAIL_REVIEW_STATE } from './types';
import { useEmailReview } from './useEmailReview';

afterEach(() => {
  setActiveUserScopeId(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('preserves pending reviews, isolates account switches and never resumes an import', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setActiveUserScopeId('first');
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected request'));
  vi.spyOn(localStore, 'get').mockResolvedValueOnce({
    ...EMPTY_EMAIL_REVIEW_STATE, status: 'scanning', items: [{ id: 'old', title: 'Pending' }]
  }).mockResolvedValue(EMPTY_EMAIL_REVIEW_STATE);
  const save = vi.spyOn(localStore, 'set').mockResolvedValue(undefined);
  let review!: ReturnType<typeof useEmailReview>;
  function Review() {
    review = useEmailReview();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(<Review />));
    expect(review.reviewState.items[0].title).toBe('Pending');
    expect(review.reviewState.status).toBe('idle');
    expect(review).not.toHaveProperty('runGmailFileImport');
    await act(async () => setActiveUserScopeId('second'));
    expect(review.reviewState.items).toHaveLength(0);
    expect(network).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});
