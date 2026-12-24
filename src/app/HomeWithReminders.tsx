import { Component, useMemo, useSyncExternalStore, type ComponentProps } from 'react';
import { STORAGE_KEYS } from '../core/storage/keys';
import { getActiveUserScopeId, getLocalStorageJson } from '../core/storage/scope';
import { isOpenReminder } from '../domain/reminders/dayPlan';
import { HomePage } from '../features/home';
import { useHomeNow } from '../features/reminders/useHomeNow';
import { useHomeReminders } from '../features/reminders/useHomeReminders';

type HomeProps = Omit<ComponentProps<typeof HomePage>, 'reminders'>;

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
  return <WithOrWithout key={account ?? 'guest'} {...props} />;
}

const With = (props: HomeProps) => <HomePage {...props} reminders={useHomeReminders()} />;

const nothing = () => {};
const ONLY_TO_LOOK_AT = {
  isRead: true, canChange: false, order: {},
  tick: nothing, move: nothing, finish: nothing, add: async () => false
};

/** The good ones of a damaged list. They can be opened, but not changed here. */
function Without(props: HomeProps) {
  const now = useHomeNow();
  // Read again with every minute, because nobody tells this page about a change.
  const all = useMemo(() => {
    const saved = now && getLocalStorageJson<unknown>(STORAGE_KEYS.REMINDERS, null);
    return Array.isArray(saved) ? saved.filter(isOpenReminder) : [];
  }, [now]);
  return <HomePage {...props} reminders={{ ...ONLY_TO_LOOK_AT, now, all }} />;
}

/**
 * `useReminders` cannot read a saved list with an empty entry in it. The first page must not go away
 * with it. Once `useReminders` skips such an entry, this class and `Without` can go.
 */
class WithOrWithout extends Component<HomeProps, { isUnreadable: boolean }> {
  state = { isUnreadable: false };
  static getDerivedStateFromError() {
    return { isUnreadable: true };
  }
  render() {
    return this.state.isUnreadable ? <Without {...this.props} /> : <With {...this.props} />;
  }
}
