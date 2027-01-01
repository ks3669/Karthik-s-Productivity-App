import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The place beside the name of the chart. Null until it is drawn, and undefined where there is no card. */
export const HeadPlace = createContext<HTMLElement | null | undefined>(undefined);

/** What belongs to one chart and stands beside its name, for example what its line follows. */
export function InHead({ children }: { children: ReactNode }) {
  const place = useContext(HeadPlace);
  if (place === undefined) return children;
  return place && createPortal(children, place);
}
