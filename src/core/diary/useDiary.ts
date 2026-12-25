import { useEffect, useLayoutEffect, useRef } from 'react';
import { listFacts } from '../../domain/diary/facts';
import { getE2eeState, isVaultLockedForUser, subscribeE2eeState } from '../crypto/e2eeSession';
import { isAccountLoaded, subscribeAccountLoaded } from '../storage/accountStore';
import { isCloudSyncConfigured } from '../storage/cloudSyncAdapter';
import { getActiveUserScopeId } from '../storage/scope';
import type { AppView } from '../theme/ThemeContext';
import { finishOpenLines, record, safely } from './record';
import { tasksNow } from './tasks';
import { screenClock, secondsOnScreen, setHidden, where } from './where';

/**
 * Keeps the action diary going for the whole app: when it is opened and left, and which screen is up.
 * `history` is the list of screens they went through, and `commandOpen` the quick command window.
 */
export function useDiary(history: { stack: AppView[]; index: number }, commandOpen: boolean): void {
  const screen = history.stack[history.index] ?? 'home';
  const before = useRef({ history, screen, commandOpen, since: screenClock() });
  /** Whose tasks and notes are on the screen. Null for a guest, while they load, and while a vault is locked. */
  const openFor = useRef<string | null>(null);

  // Before the effects of the new screen, so that what happens there comes after going there.
  useLayoutEffect(safely(() => {
    const last = before.current;
    before.current = { history, screen, commandOpen, since: last.screen === screen ? last.since : screenClock() };
    where.command = commandOpen;
    if (!openFor.current) {
      where.screen = screen;
      return;
    }
    if (commandOpen && !last.commandOpen) record('command.open', null, { screen });
    if (last.screen === screen) return;
    finishOpenLines('leave');
    where.screen = screen;
    record('screen.open', null, {
      screen, before: last.screen, seconds: secondsOnScreen(last.since), ...listFacts(tasksNow(), new Date()),
      from: last.commandOpen ? 'command' : undefined,
      // The buttons for back and forward keep the list as it is. Everything else starts a new one.
      how: history.stack !== last.history.stack ? undefined : history.index < last.history.index ? 'back' : 'forward'
    });
  }), [history, screen, commandOpen]);

  useEffect(() => {
    if (!isCloudSyncConfigured()) return;
    where.screen = before.current.screen;
    const keeper = import('./keeper');
    keeper.then(({ startDiary }) => startDiary(), () => { /* No diary this time. The app works without it. */ });

    let { status } = getE2eeState();
    const opened = new Set<string>();
    // Their tasks and notes are there, so they can see and do something.
    const onAccount = safely(() => {
      const uid = getActiveUserScopeId();
      const ready = uid && isAccountLoaded() && !isVaultLockedForUser(uid) ? uid : null;
      const vaultIsNew = status === 'unencrypted' && getE2eeState().status === 'unlocked';
      status = getE2eeState().status;
      if (ready === openFor.current && !vaultIsNew) return;
      const comes = ready !== openFor.current;
      openFor.current = ready;
      if (!ready) return;
      if (comes) {
        before.current.since = screenClock();
        record('app.open', null, {
          screen: where.screen, ...listFacts(tasksNow(), new Date()), again: opened.has(ready) || undefined
        });
      }
      opened.add(ready);
      // With a new vault, this encrypts what was saved before it.
      keeper.then(({ openDiary }) => openDiary(ready)).catch(() => {});
    });

    // It can also be opened in a tab that they have not looked at yet.
    setHidden(document.visibilityState === 'hidden');
    let shownAt = screenClock();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        finishOpenLines('hide');
        setHidden(true);
        if (openFor.current) record('app.hide', null, { screen: where.screen, seconds: secondsOnScreen(shownAt) });
      } else {
        const away = setHidden(false);
        shownAt = screenClock();
        if (away && openFor.current) record('app.show', null, { screen: where.screen, away });
      }
    };
    const onPageHide = (event: PageTransitionEvent) => { if (!event.persisted) finishOpenLines('close'); };

    onAccount();
    const stops = [subscribeAccountLoaded(onAccount), subscribeE2eeState(onAccount)];
    window.addEventListener('playground:storage-scope-changed', onAccount);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      stops.forEach((stop) => stop());
      window.removeEventListener('playground:storage-scope-changed', onAccount);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);
}
