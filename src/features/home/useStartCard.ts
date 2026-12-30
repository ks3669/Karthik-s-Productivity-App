import { useMemo, useState } from 'react';
import { getActiveUserScopeId } from '../../core/storage/scope';
import { useSay } from '../../core/ui/useSay';
import { toIsoDate } from '../../domain/reminders/schedule';
import { advanceSprint, startSprint, type SprintOutcome } from '../../domain/reminders/sprint';
import { notTodayFor, rememberNotToday, type OneDay } from './components/notToday';
import { calmOffers, easierOffers, type Offer } from './offers';
import type { HomeReminders } from './reminders';
import { nextRun, runSummary, useStartRun, type StartRun } from './startRun';

const sameDay = (a: OneDay | null, b: OneDay) => a !== null && a.day === b.day && a.scope === b.scope;

/**
 * What "Start now" begins with: the best offer, or the one whose two minutes run. Home and the page to start with
 * share one of these, so that both always mean the same and an "Undo" still works after the page has closed.
 */
export function useStartCard({ all, now, finish }: Pick<HomeReminders, 'all' | 'now' | 'finish'>) {
  const say = useSay();
  const today: OneDay = { scope: getActiveUserScopeId(), day: toIsoDate(now) };
  const offers = useMemo(() => calmOffers(all, now), [all, now]);
  const [hiddenFor, setHiddenFor] = useState<OneDay | null>(notTodayFor);
  const [picked, setPicked] = useState<(OneDay & { offer: Offer }) | null>(null);
  /** What somebody asked something easier for. It does not come back until everything else was up once, also several
   *  in a row, which are something else than each of them alone. */
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set());
  const [run, keepRun] = useStartRun();

  const find = (id: string | undefined) => all.find((one) => one.id === id && !one.completed) ?? null;
  const running = run && find(run.id);
  // What was chosen instead stays for the day, as long as it is still open. Otherwise the most pressing one comes.
  const chosen = sameDay(picked, today) && picked?.offer.ids.every(find) ? picked.offer : offers[0] ?? null;
  const isHidden = sameDay(hiddenFor, today);
  const easier = useMemo(() => (run ? easierOffers(all, now, run.sprint.ids) : []), [run, all, now]);

  // One that was ticked or deleted somewhere else is passed over, before anybody sees that nothing is up. Else the page
  // to start with would close, although the next of several is there.
  if (run && !running && all.length > 0) keepRun(nextRun(run.sprint, all, now));

  const start = (ids: string[]) => keepRun(nextRun(startSprint(ids), all, new Date()));
  const hide = (when: OneDay | null) => {
    rememberNotToday(when);
    setHiddenFor(when);
  };

  return {
    /** What it would begin with, unless two minutes run. */
    offer: running || isHidden ? null : chosen,
    isHidden,
    run: running ? run : null,
    /** The one reminder that is up. */
    reminder: running,
    start,
    /** For somebody who cannot get going with what is up. Undefined when there is nothing else. */
    takeEasier: easier.length === 0 ? undefined : () => {
      const up = String(run?.sprint.ids);
      const nowPassed = new Set([...passed, up]);
      const fresh = easier.find((offer) => !nowPassed.has(String(offer.ids)));
      const next = fresh ?? easier[0]!;
      setPassed(fresh ? nowPassed : new Set([up]));
      setPicked({ ...today, offer: next });
      start(next.ids);
    },
    hideForToday() {
      keepRun(null);
      hide(today);
      say('Hidden until tomorrow', { undo: () => hide(null) });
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
  };
}

export type StartCard = ReturnType<typeof useStartCard>;
