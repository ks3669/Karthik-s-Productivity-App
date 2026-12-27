import { useState } from 'react';
import { SPLIT_KEY } from '../../../core/storage/keys';

const read = () => {
  try {
    return window.localStorage.getItem(SPLIT_KEY) === '1';
  } catch {
    return false;
  }
};

/** Whether the list stands on two pages side by side. This device remembers it, because it is about its window. */
export function useSplitScreen(): [boolean, (isSplit: boolean) => void] {
  const [isSplit, setSplit] = useState(read);
  return [
    isSplit,
    (next) => {
      setSplit(next);
      try {
        if (next) window.localStorage.setItem(SPLIT_KEY, '1');
        else window.localStorage.removeItem(SPLIT_KEY);
      } catch {
        // Then it only lasts until the page is left.
      }
    }
  ];
}
