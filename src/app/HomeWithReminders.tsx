import { useSyncExternalStore, type ComponentProps } from 'react';
import { getActiveUserScopeId } from '../core/storage/scope';
import { HomePage } from '../features/home';
import { useHomeReminders } from '../features/reminders/useHomeReminders';
import { useHomeLine } from './KeepsHomeLine';

type HomeProps = Omit<ComponentProps<typeof HomePage>, 'reminders' | 'typed'>;

const onAccount = (tell: () => void) => {
  window.addEventListener('playground:storage-scope-changed', tell);
  return () => window.removeEventListener('playground:storage-scope-changed', tell);
};

/**
 * Home shows and changes the reminders. Features may not use each other, so the app hands them over.
 * Every account gets a page of its own, so nothing of the one before can stay on it for a moment.
 */
export function HomeWithReminders(props: HomeProps) {
  const account = useSyncExternalStore(onAccount, getActiveUserScopeId);
  return <With key={account ?? 'guest'} {...props} />;
}

const With = (props: HomeProps) => <HomePage {...props} reminders={useHomeReminders()} typed={useHomeLine()} />;
