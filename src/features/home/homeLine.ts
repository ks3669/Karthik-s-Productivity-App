import { getActiveUserScopeId } from '../../core/storage/scope';

/** The words in the line on Home, until they are used. */
export interface HomeLine {
  read: () => string;
  write: (words: string) => void;
  listen: (tell: () => void) => () => void;
}

/** Only in memory, and only for whoever typed them. */
export function homeLine(): HomeLine {
  let words = '';
  let by: string | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => (by === getActiveUserScopeId() ? words : ''),
    write: (next) => {
      words = next;
      by = getActiveUserScopeId();
      listeners.forEach((tell) => tell());
    },
    listen: (tell) => {
      listeners.add(tell);
      return () => void listeners.delete(tell);
    }
  };
}
