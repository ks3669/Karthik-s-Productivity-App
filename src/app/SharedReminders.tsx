import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { getActiveUserScopeId } from '../core/storage/scope';
import { useStartCard, type StartCard } from '../features/home';
import { useHomeReminders, type SharedReminders } from '../features/reminders/useHomeReminders';

const Shared = createContext<{ reminders: SharedReminders; card: StartCard } | null>(null);

const onAccount = (tell: () => void) => {
  window.addEventListener('playground:storage-scope-changed', tell);
  return () => window.removeEventListener('playground:storage-scope-changed', tell);
};

/**
 * Home and what opens on a page show and change the same reminders. Features may not use each other, so the app hands
 * them over. They stand above all of that, so an "Undo" still works after the part it was pressed in has closed.
 *
 * Every account gets its own, so nothing of the one before can stay for a moment.
 */
export function SharesReminders({ children }: { children: ReactNode }) {
  const account = useSyncExternalStore(onAccount, getActiveUserScopeId);
  return <Holds key={account ?? 'guest'}>{children}</Holds>;
}

function Holds({ children }: { children: ReactNode }) {
  const reminders = useHomeReminders();
  const card = useStartCard(reminders);
  return <Shared.Provider value={{ reminders, card }}>{children}</Shared.Provider>;
}

export function useSharedReminders() {
  const shared = useContext(Shared);
  if (!shared) throw new Error('Home and what opens on a page stand inside of SharesReminders');
  return shared;
}
