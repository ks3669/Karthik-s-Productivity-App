import { useSyncExternalStore } from 'react';

/** The width below which the page has one narrow column, as in the styles. */
const NARROW = '(max-width: 700px)';

const listen = (changed: () => void) => {
  const media = window.matchMedia?.(NARROW);
  media?.addEventListener('change', changed);
  return () => media?.removeEventListener('change', changed);
};

/** True on phones and in narrow windows, for words that need a shorter form there. */
export const useNarrow = () => useSyncExternalStore(listen, () => window.matchMedia?.(NARROW).matches ?? false);
