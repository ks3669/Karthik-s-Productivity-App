import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { homeLine, type HomeLine } from '../features/home';
import { holdNewVersion } from './newVersion';

const Line = createContext<HomeLine | undefined>(undefined);
export const useHomeLine = () => useContext(Line);

/**
 * Whoever looks something up on another page finds the half-typed sentence on Home again. It stands below
 * `VaultBoundary`, so the words are gone after signing out, for another person and when the vault locks.
 */
export function KeepsHomeLine({ children }: { children: ReactNode }) {
  const [line] = useState(homeLine);
  useEffect(() => {
    const stop = line.listen(() => holdNewVersion('words on Home', line.read().trim() !== ''));
    return () => {
      stop();
      holdNewVersion('words on Home', false);
    };
  }, [line]);
  return <Line.Provider value={line}>{children}</Line.Provider>;
}
