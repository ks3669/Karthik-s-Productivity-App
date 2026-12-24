import { Component, useSyncExternalStore, type ComponentProps } from 'react';
import { getActiveUserScopeId } from '../core/storage/scope';
import { HomePage } from '../features/home';
import { useNow } from '../features/reminders/hooks/useNow';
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
const Without = (props: HomeProps) => (
  <HomePage
    {...props}
    reminders={{ now: useNow(), all: [], tick: nothing, move: nothing, finish: nothing, add: async () => false }}
  />
);

/**
 * `useReminders` cannot read a saved list with an empty entry in it. The rest of the first page must
 * not go away with it. Once `useReminders` skips such an entry, this class and `Without` can go.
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
