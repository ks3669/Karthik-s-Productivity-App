// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import * as scope from '../../core/storage/scope';
import { localStore } from '../../core/storage/localStore';
import { EMPTY_EMAIL_REVIEW_STATE } from './types';
import { useEmailReview } from './useEmailReview';

const { setActiveUserScopeId } = scope;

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

it('shows the finds without a blink, also when something else is saved meanwhile', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setActiveUserScopeId('first');
  const saved = { ...EMPTY_EMAIL_REVIEW_STATE, status: 'ready' as const, items: [{ id: 'one', title: 'Pending' }] };
  vi.spyOn(scope, 'getLocalStorageJson').mockReturnValue(saved);
  vi.spyOn(localStore, 'get').mockImplementation(async () => structuredClone(saved));
  const shown: number[] = [];
  function Review() {
    shown.push(useEmailReview().reviewState.items.length);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(<Review />));
    await act(async () => scope.announceWorkspace('first'));
    expect(new Set(shown)).toEqual(new Set([1]));
    // What the next person has is not known yet, and nobody else's finds stay until then.
    vi.spyOn(localStore, 'get').mockReturnValue(new Promise(() => {}));
    await act(async () => setActiveUserScopeId('second'));
    expect(shown.at(-1)).toBe(0);
  } finally {
    act(() => root.unmount());
  }
});
