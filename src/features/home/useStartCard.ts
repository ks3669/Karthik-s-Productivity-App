import { useLayoutEffect, useState } from 'react';
import { getActiveUserScopeId } from '../../core/storage/scope';
import { useSay } from '../../core/ui/useSay';
import { advanceSprint, startSprint, type SprintOutcome } from '../../domain/reminders/sprint';
import { notTodayFor, rememberNotToday, type OneDay } from './components/notToday';
import { useCardDiary } from './diary/useCardDiary';
import type { Offer } from './offers';
import type { HomeReminders } from './reminders';
import { nextRun, runSummary, useStartRun, type StartRun } from './startRun';

const sameDay = (a: OneDay | null, b: OneDay) => a !== null && a.day === b.day && a.scope === b.scope;

/**
 * What stands on the start card: one of the offers, or the one whose two minutes run. All of Home asks
 * here, because what is on the card is not listed below it again.
 *
 * `offers` come with the most pressing one first, and are empty when nothing is worth offering. `day` is
 * today as YYYY-MM-DD: "Hide until tomorrow" and "Pick another" hold until it changes.
 */
export function useStartCard(
  offers: readonly Offer[],
  { all, finish }: Pick<HomeReminders, 'all' | 'finish'>,
  day: string
) {
  const say = useSay();
  const today: OneDay = { scope: getActiveUserScopeId(), day };
  const [hiddenFor, setHiddenFor] = useState<OneDay | null>(notTodayFor);
  /** The day the card was hidden on while it was up: a line then says where it went. */
  const [goneFor, setGoneFor] = useState<OneDay | null>(null);
  const [picked, setPicked] = useState<(OneDay & { key: string }) | null>(null);
  const [run, keepRun] = useStartRun();

  const find = (id: string) => all.find((one) => one.id === id && !one.completed) ?? null;
  const running = run && find(run.id);
  // What "Pick another" chose stays up for the day while it is still on offer. Otherwise the most
  // pressing one is shown.
  const pickedKey = sameDay(picked, today) ? picked?.key : undefined;
  const chosen = offers.find((one) => one.key === pickedKey) ?? offers[0] ?? null;
  const offer = running || sameDay(hiddenFor, today) ? null : chosen;

  // One that was ticked or deleted somewhere else is passed over.
  useLayoutEffect(() => {
    if (run && !running && all.length > 0) keepRun(nextRun(run.sprint, all, new Date()));
  }, [run, running, all, keepRun]);

  const hide = (when: OneDay | null) => {
    rememberNotToday(when);
    setHiddenFor(when);
    setGoneFor(when);
  };

  return useCardDiary({
    /** What is offered, unless two minutes run. */
    offer,
    hasOthers: offers.length > 1,
    run: running ? run : null,
    /** The one reminder that is on the card. A group of several is not one, all of it stays listed. */
    reminder: running ?? (offer && offer.kind !== 'batch' ? find(offer.ids[0]) : null),
    wasHidden: !running && !offer && sameDay(goneFor, today),

    pickAnother() {
      const at = offers.findIndex((one) => one.key === offer?.key);
      setPicked({ ...today, key: offers[(at + 1) % offers.length].key });
    },
    hideForToday() {
      hide(today);
      say('Hidden until tomorrow', { undo: () => hide(null) });
    },
    start(ids: string[]) {
      keepRun(nextRun(startSprint(ids), all, new Date()));
    },
    keepRun,
    /** Says what happened to the one that is up, and goes on with the next of the run. */
    goOn(at: StartRun, outcome: SprintOutcome, change?: () => void) {
      const sprint = advanceSprint(at.sprint, at.id, outcome);
      const next = nextRun(sprint, all, new Date());
      const isDone = (id: string) =>
        id === at.id ? outcome === 'done' : all.some((one) => one.id === id && one.completed);
      finish(next ? '' : runSummary(sprint, isDone), change);
      keepRun(next);
    }
  });
}

export type StartCard = ReturnType<typeof useStartCard>;
