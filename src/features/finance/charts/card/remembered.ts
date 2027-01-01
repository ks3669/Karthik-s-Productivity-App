import { useState } from 'react';

function read<T extends string>(key: string, known: readonly T[], first: T): T {
  try {
    const kept = window.localStorage.getItem(key) as T;
    return known.includes(kept) ? kept : first;
  } catch {
    return first;
  }
}

/**
 * A choice that this device remembers, as the calendar does with weeks and months. It says how somebody likes to look at
 * the page and nothing about them, so it is not saved to the account.
 */
export function useRemembered<T extends string>(key: string, known: readonly T[], first: T): [T, (next: T) => void] {
  const [chosen, setChosen] = useState(() => read(key, known, first));
  const choose = (next: T) => {
    setChosen(next);
    try {
      if (next === first) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, next);
    } catch {
      // Then it only lasts until the page is left.
    }
  };
  return [chosen, choose];
}
