import { useEffect, useId, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { setPendingFocusTask } from '../../../core/bridge/playgroundBridge';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import type { ServiceKey } from '../../../core/theme/ThemeContext';
import { Ai } from '../../../core/ui/Ai';
import { useSay } from '../../../core/ui/useSay';
import { suggestStarterStep } from '../../../domain/reminders/avoidance';
import { daysToOffer } from '../../../domain/reminders/choosing';
import { dayName, whenInFull } from '../../../domain/reminders/inWords';
import { groupByDay, inOneList } from '../../../domain/reminders/listGroups';
import { advanceSprint, startSprint, type SprintOutcome } from '../../../domain/reminders/sprint';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { Offer } from '../offers';
import { nextRun, restOrGoOn, runSummary, secondsLeft, useStartRun, TWO_MINUTES, type StartRun } from '../startRun';
import type { HomeReminders } from '../useHomeReminders';
import { notTodayFor, rememberNotToday, type OneDay } from './notToday';
import { SoftSwap } from './SoftSwap';
import { useSettled } from './useSettled';

const sameDay = (a: OneDay | null, b: OneDay) => a !== null && a.day === b.day && a.scope === b.scope;

interface DoNowCardProps {
  /** What to offer, the most pressing first. Empty when nothing is worth offering. */
  offers: readonly Offer[];
  home: Pick<HomeReminders, 'now' | 'reminders' | 'changes' | 'finish' | 'move'>;
  /** Today as YYYY-MM-DD. "Hide until tomorrow" and "Pick another" hold until this changes. */
  day: string;
  /**
   * The part of the page that moves when the card comes or goes: all of Home. Presses there are held
   * back for a moment after a change. The bars around the page do not move and stay in reach.
   */
  pageArea?: HTMLElement | null;
  prefetchService: (service: ServiceKey) => void;
  onOpenService: (service: ServiceKey) => void;
}

/**
 * One good thing to begin with, on Home: a late one first, then the best batch, then the next one of
 * today, and if there is none of them, one that has no day. Two minutes of it run right in the card,
 * and it empties slowly. One whose time has passed is never started: it is done, or it moves.
 */
export function DoNowCard({ offers, home, day, pageArea, prefetchService, onOpenService }: DoNowCardProps) {
  const { now, reminders, changes, finish, move } = home;
  const say = useSay();
  const today: OneDay = { scope: getActiveUserScopeId(), day };
  const [hiddenFor, setHiddenFor] = useState<OneDay | null>(notTodayFor);
  /** The day the card was hidden on while it was up: a line then says where it went. */
  const [goneFor, setGoneFor] = useState<OneDay | null>(null);
  const [picked, setPicked] = useState<(OneDay & { key: string }) | null>(null);
  const [run, keepRun] = useStartRun();
  const titleId = useId();

  const find = (id: string) => reminders.find((one) => one.id === id && !one.completed);
  const running = run && find(run.id);
  // What "Pick another" chose stays up for the day while it is still on offer. Otherwise the most
  // pressing one is shown.
  const pickedKey = sameDay(picked, today) ? picked?.key : undefined;
  const offer = sameDay(hiddenFor, today) ? null : offers.find((one) => one.key === pickedKey) ?? offers[0] ?? null;
  const view = running ? `run:${run.id}` : offer?.key ?? null;
  const goneNoteUp = !view && sameDay(goneFor, today);
  const { settled, cover } = useSettled(view, pageArea);
  const press = (what: () => void) => () => {
    if (settled()) what();
  };

  // One that was ticked or deleted somewhere else is passed over.
  useLayoutEffect(() => {
    if (run && !running && reminders.length > 0) keepRun(nextRun(run.sprint, reminders, new Date()));
  }, [run, running, reminders, keepRun]);

  const pickAnother = () => {
    const at = offers.findIndex((one) => one.key === offer?.key);
    setPicked({ ...today, key: offers[(at + 1) % offers.length].key });
  };

  const hide = (when: OneDay | null) => {
    rememberNotToday(when);
    setHiddenFor(when);
    setGoneFor(when);
  };
  const hideForToday = () => {
    hide(today);
    say('Hidden until tomorrow', { undo: () => hide(null) });
  };

  /** Says what happened to the one that is up, and goes on with the next of the run. */
  const goOn = (at: StartRun, outcome: SprintOutcome, change?: () => void) => {
    const sprint = advanceSprint(at.sprint, at.id, outcome);
    const next = nextRun(sprint, reminders, new Date());
    const isDone = (id: string) => (id === at.id ? outcome === 'done' : reminders.some((one) => one.id === id && one.completed));
    finish(next ? '' : runSummary(sprint, isDone), change);
    keepRun(next);
  };

  let card: ReactNode = null;
  if (run && running) {
    card = (
      <RunningCard
        key="card"
        run={run}
        reminder={running}
        now={now}
        titleId={titleId}
        press={press}
        onDone={() => goOn(run, 'done', () => changes.tick(running))}
        onMove={(to) => goOn(run, 'moved', () => move(running, to))}
        onSkip={() => goOn(run, 'skipped')}
        onRest={() => keepRun(restOrGoOn(run, Date.now()))}
        onStop={() => keepRun(null)}
        onKeepGoing={() => {
          setPendingFocusTask(running.title);
          keepRun(null);
          onOpenService('pomodoro');
        }}
        onNearTimer={() => prefetchService('pomodoro')}
      />
    );
  } else if (offer) {
    const one = offer.kind === 'batch' ? undefined : find(offer.ids[0]);
    const done = one && (() => changes.tick(one));
    card = (
      <StartCard
        key="card"
        titleId={titleId}
        title={offer.title}
        detail={offer.detail}
        isLate={offer.kind === 'late'}
        isQuestion={offer.missed}
        top={
          <>
            <Ai>A good place to start</Ai>
            {offers.length > 1 && (
              <button key="another" type="button" className="btn plain" onClick={press(pickAnother)}>
                Pick another
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="Hide until tomorrow"
              title="Hide until tomorrow"
              onClick={press(hideForToday)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </>
        }
      >
        <button
          key="main"
          type="button"
          className="btn btn-primary do-now-btn is-main"
          data-first
          aria-describedby={titleId}
          onClick={press(offer.missed && done ? done : () => keepRun(nextRun(startSprint(offer.ids), reminders, new Date())))}
        >
          {offer.missed ? 'Done' : 'Start 2 minutes'}
        </button>
        {done && !offer.missed && (
          <button type="button" className="btn plain is-strong" aria-describedby={titleId} onClick={press(done)}>
            Already done
          </button>
        )}
        {one && offer.kind === 'late' && (
          <MoveTo reminder={one} now={now} titleId={titleId} onMove={(to) => press(() => move(one, to))()} />
        )}
      </StartCard>
    );
  }

  return (
    <>
      {cover}
      <SoftSwap view={view ?? ''}>
        {goneNoteUp && (
          <p tabIndex={-1} data-first className="sr-only">
            “A good place to start” is hidden until tomorrow.
          </p>
        )}
        {card}
      </SoftSwap>
    </>
  );
}

interface StartCardProps {
  titleId: string;
  title: string;
  detail: string;
  isLate?: boolean;
  /** Its time has passed: it is done, or it moves to another day. */
  isQuestion?: boolean;
  isRun?: boolean;
  top: ReactNode;
  /** What lies behind the words. */
  light?: ReactNode;
  children: ReactNode;
}

function StartCard({ titleId, title, detail, isLate, isQuestion, isRun, top, light, children }: StartCardProps) {
  return (
    <section
      className={`start do-now-card${isQuestion ? ' is-question' : ''}`}
      aria-label="A good place to start"
      // Enter held down would press the button of the next one, and the next.
      onKeyDown={(event) => event.repeat && event.key === 'Enter' && event.preventDefault()}
    >
      {light}
      <div className="start-in">
        <div className="start-top">{top}</div>
        <div className="start-main">
          <div className="start-words" aria-live="polite" aria-atomic="true" {...(isRun && { tabIndex: -1, 'data-first': true })}>
            <h2 id={titleId} className="start-title do-now-title">
              {title}
            </h2>
            <p className={`start-detail do-now-detail${isLate ? ' is-late' : ''}`}>{detail}</p>
          </div>
          <div className="start-acts">{children}</div>
        </div>
      </div>
    </section>
  );
}

interface MoveToProps {
  reminder: ReminderItem;
  now: Date;
  titleId: string;
  onMove: (day: string) => void;
}

/** For a late one: the first three days it can go to. They are buttons, so one press is enough. */
function MoveTo({ reminder, now, titleId, onMove }: MoveToProps) {
  return (
    <span className="start-move" role="group" aria-label="Move it to">
      <span className="or">or move it to</span>
      {daysToOffer(reminder.schedule, now).slice(0, 3).map((day) => (
        <button key={day} type="button" className="btn plain is-strong" aria-describedby={titleId} onClick={() => onMove(day)}>
          {dayName(day, now)}
        </button>
      ))}
    </span>
  );
}

interface RunningCardProps {
  run: StartRun;
  reminder: ReminderItem;
  now: Date;
  titleId: string;
  press: (what: () => void) => () => void;
  onDone: () => void;
  onMove: (day: string) => void;
  onSkip: () => void;
  onRest: () => void;
  onStop: () => void;
  onKeepGoing: () => void;
  onNearTimer: () => void;
}

/** The card while its two minutes run. */
function RunningCard({ run, reminder, now, titleId, press, ...on }: RunningCardProps) {
  const [left, setLeft] = useState(() => secondsLeft(run, Date.now()));
  const isQuestion = run.kind === 'decide';
  const isResting = run.endsAt === null;
  useLayoutEffect(() => setLeft(secondsLeft(run, Date.now())), [run]);
  const isOver = left === 0;
  useEffect(() => {
    if (isQuestion || isResting || isOver) return;
    const timer = window.setInterval(() => setLeft(secondsLeft(run, Date.now())), 250);
    return () => window.clearInterval(timer);
  }, [run, isQuestion, isResting, isOver]);

  const { ids, index } = run.sprint;
  const place = ids.length > 1 ? ` · ${Math.max(index, ids.indexOf(run.id)) + 1} of ${ids.length}` : '';
  const words = isQuestion
    ? 'Is it done, or should it move?'
    : isOver
      ? 'Two minutes are over. Well started.'
      : isResting
        ? 'Paused'
        : 'Just two minutes';
  const step = reminder.subReminders?.find((one) => !one.completed)?.title ?? suggestStarterStep(reminder);
  const [item] = useMemo(() => inOneList(groupByDay([reminder], now)), [reminder, now]);

  return (
    <StartCard
      isRun
      titleId={titleId}
      title={reminder.title}
      isLate={isQuestion}
      isQuestion={isQuestion}
      detail={
        isQuestion
          ? item ? whenInFull(item, now) : ''
          : step === suggestStarterStep({}) ? 'Only start. You can stop whenever you like.' : `First tiny step: ${step}`
      }
      light={!isQuestion && !isOver && <Light key={run.id} run={run} />}
      top={
        <>
          <span role="status">{words + place}</span>
          {ids.length > 1 && (
            <button type="button" className="btn plain" onClick={press(on.onSkip)}>
              Skip
            </button>
          )}
          <button type="button" className="btn plain" onClick={press(on.onStop)}>
            Stop
          </button>
        </>
      }
    >
      {!isQuestion && !isOver && (
        <span className="start-clock" role="timer" aria-live="off" aria-label="Time left">
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </span>
      )}
      <button
        key="done"
        type="button"
        className="btn btn-primary do-now-btn is-main"
        aria-describedby={titleId}
        onClick={press(on.onDone)}
      >
        Done
      </button>
      {isQuestion ? (
        <MoveTo reminder={reminder} now={now} titleId={titleId} onMove={(to) => press(() => on.onMove(to))()} />
      ) : (
        <>
          {!isOver && (
            <button type="button" className="btn plain is-strong" onClick={press(on.onRest)}>
              {isResting ? 'Resume' : 'Pause'}
            </button>
          )}
          <button
            type="button"
            className="btn plain is-strong"
            title="Goes on in the Focus Timer, for 25 minutes"
            onMouseEnter={on.onNearTimer}
            onFocus={on.onNearTimer}
            onClick={press(on.onKeepGoing)}
          >
            Keep going
          </button>
        </>
      )}
    </StartCard>
  );
}

/** The light in the card. It leaves within the two minutes, and is as far as the clock from its first moment. */
function Light({ run }: { run: StartRun }) {
  const [gone] = useState(() => TWO_MINUTES / 1000 - secondsLeft(run, Date.now()));
  return (
    <i
      className="start-run"
      aria-hidden="true"
      style={{ animationDelay: `${-gone}s`, animationPlayState: run.endsAt === null ? 'paused' : 'running' }}
    />
  );
}
