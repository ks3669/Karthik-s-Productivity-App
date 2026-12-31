import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, EyeOff, Hourglass, Pause, Play, Sunrise } from 'lucide-react';
import { setPendingFocusTask } from '../../core/bridge/playgroundBridge';
import type { AppView } from '../../core/theme/ThemeContext';
import { AddTime } from '../../core/ui/AddTime';
import { Overlay } from '../../core/ui/Dialog';
import { KindLine } from '../../core/ui/KindLine';
import { useGrowing } from '../../core/ui/LeafPlaces';
import { closeLeaf, closeLeaves, isOpenLeaf, type Leaf } from '../../core/ui/leaves';
import { MoreMenu } from '../../core/ui/MoreMenu';
import { Said } from '../../core/ui/Said';
import { TwoMinuteLight } from '../../core/ui/TwoMinuteLight';
import { useFitted } from '../../core/ui/useFitted';
import { useFocusTrap } from '../../core/ui/useFocusTrap';
import { suggestStarterStep } from '../../domain/reminders/avoidance';
import { daysToOffer } from '../../domain/reminders/choosing';
import { dayName, whenInFull } from '../../domain/reminders/inWords';
import { groupByDay, inOneList } from '../../domain/reminders/listGroups';
import type { ReminderItem } from '../../domain/reminders/types';
import { Urgent } from './components/Urgent';
import { useSettled } from './components/useSettled';
import type { HomeReminders } from './reminders';
import { restOrGoOn, secondsLeft, TWO_MINUTES, withMinutes, type StartRun } from './startRun';
import type { StartCard } from './useStartCard';
import './start.css';

interface StartPageProps {
  leaf: Leaf;
  isLeaving: boolean;
  /** What is up and what can be done with it, from `useStartCard`. */
  card: StartCard;
  reminders: Pick<HomeReminders, 'now' | 'tick' | 'move'>;
  /** How long one round of the focus timer is. */
  focusMinutes: number;
  prefetchService: (view: AppView) => void;
  onNavigate: (view: AppView) => void;
}

/**
 * One thing, and two minutes of it. Nothing else is in sight, not even the menu, because everything else is what
 * keeps somebody from beginning. The only big button is "Done", and whoever cannot get going gets something easier.
 * One whose time has passed is never started: it is done, or it moves.
 */
export function StartPage(props: StartPageProps) {
  const { card, isLeaving } = props;
  // While the page shrinks it still shows what was on it.
  const [last, setLast] = useState<{ run: StartRun; reminder: ReminderItem } | null>(null);
  const up = card.run && card.reminder ? { run: card.run, reminder: card.reminder } : last;
  if (card.run && card.reminder && (last?.run !== card.run || last.reminder !== card.reminder)) {
    setLast({ run: card.run, reminder: card.reminder });
  }
  // Nothing is up any more: it was done, stopped or deleted. So this closes.
  const isOver = !card.run;
  useEffect(() => {
    if (isOver && !isLeaving && isOpenLeaf(props.leaf.key)) closeLeaf();
  }, [isOver, isLeaving, props.leaf.key]);
  return up && <Page {...props} {...up} />;
}

function stateWords({ kind, endsAt, length }: StartRun, isOver: boolean): string {
  if (kind === 'decide') return 'Is it done, or should it move?';
  const isShort = length === TWO_MINUTES;
  if (isOver) return isShort ? 'Two minutes are over. Well started.' : 'Time is up. Well started.';
  if (endsAt === null) return 'Paused';
  return isShort ? 'Just two minutes' : `${Math.round(length / 60_000)} minutes in all`;
}

function Page({
  leaf, isLeaving, card, reminders: { now, tick, move }, focusMinutes, prefetchService, onNavigate, run, reminder
}: StartPageProps & { run: StartRun; reminder: ReminderItem }) {
  const titleId = useId();
  const whole = useRef<HTMLDivElement>(null);
  const skin = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Closing it is no "Stop": the clock goes on, and Home says so.
  useFocusTrap(whole, true, closeLeaf, isLeaving);
  useGrowing(leaf, isLeaving, whole, () => ({ box: whole.current!, skin: skin.current!, bar: bar.current!, body: body.current! }));
  const settled = useSettled(run.id);
  const press = (what: () => void) => () => {
    if (!isLeaving && settled()) what();
  };

  const [left, setLeft] = useState(() => secondsLeft(run, Date.now()));
  useLayoutEffect(() => setLeft(secondsLeft(run, Date.now())), [run]);
  const isQuestion = run.kind === 'decide';
  const isResting = run.endsAt === null;
  const isOver = left === 0;
  useEffect(() => {
    if (isQuestion || isResting || isOver) return;
    const timer = window.setInterval(() => setLeft(secondsLeft(run, Date.now())), 250);
    return () => window.clearInterval(timer);
  }, [run, isQuestion, isResting, isOver]);

  const { ids, index } = run.sprint;
  const isSeveral = ids.length > 1;
  const place = isSeveral ? `${Math.max(index, ids.indexOf(run.id)) + 1} of ${ids.length}` : '';
  const state = stateWords(run, isOver);
  const title = useFitted<HTMLHeadingElement>(reminder.title);
  const isUsual = !isQuestion && !isOver && !isResting;
  const step = reminder.subReminders?.find((one) => !one.completed)?.title ?? suggestStarterStep(reminder);
  const [item] = useMemo(() => inOneList(groupByDay([reminder], now)), [reminder, now]);
  const days = daysToOffer(reminder.schedule, now).slice(0, 3);
  const moveTo = (day: string) => press(() => card.goOn(run, 'moved', () => move(reminder, day)));
  const keepGoing = press(() => {
    setPendingFocusTask(reminder.title);
    card.keepRun(null);
    closeLeaves();
    onNavigate('pomodoro');
  });
  const nearTimer = { onMouseEnter: () => prefetchService('pomodoro'), onFocus: () => prefetchService('pomodoro') };

  return (
    <Overlay>
      <div
        ref={whole}
        className={`start-page do-now-card${isQuestion ? ' is-question' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="A good place to start"
        tabIndex={-1}
        inert={isLeaving}
        // Enter held down would press the button of the next one, and the next.
        onKeyDown={(event) => event.repeat && event.key === 'Enter' && event.preventDefault()}
      >
        <div ref={skin} className="start-skin" />
        {!isQuestion && !isOver && (
          // Not from `left`: when the next of several comes up, that is for a moment still the clock of the one before.
          <TwoMinuteLight
            key={`${run.id} ${run.sprint.index} ${run.length}`}
            isResting={isResting}
            whole={run.length / 1000}
            gone={run.length / 1000 - secondsLeft(run, Date.now())}
          />
        )}
        <header ref={bar} className="start-bar">
          <button type="button" className="btn btn-ghost start-stop" onClick={press(() => card.keepRun(null))}>
            <ChevronLeft size={18} aria-hidden="true" />
            <span>Stop</span>
          </button>
          <Ways {...{ card, run, press, days, moveTo, keepGoing, nearTimer, focusMinutes, now, isOver }} />
        </header>

        <div ref={body} className="start-main">
          <div className="start-words" aria-live="polite" aria-atomic="true">
            <p role="status" className={`start-state${isUsual && !isSeveral ? ' sr-only' : ''}`}>
              {[state, place].filter(Boolean).join(', ')}
            </p>
            <h2 ref={title} id={titleId} className="start-title do-now-title">{reminder.title}</h2>
            <p className="start-detail do-now-detail">
              {isQuestion
                ? item && whenInFull(item, now)
                : step === suggestStarterStep({}) ? 'Only start. You can stop whenever you like.' : step}
              {reminder.tag === 'Urgent' && <Urgent />}
            </p>
          </div>
          {!isQuestion && (
            <>
              <span className="start-clock" role="timer" aria-live="off" aria-label="Time left">
                {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
              </span>
              <KindLine />
            </>
          )}
          <Acts {...{ card, run, press, days, moveTo, keepGoing, nearTimer, focusMinutes, now, isOver, titleId }} onDone={() => tick(reminder)} />
        </div>
        {/* When it closes, what was said goes on in the line of the page, with its Undo. */}
        {!isLeaving && <Said />}
      </div>
    </Overlay>
  );
}

interface ActsProps {
  card: StartCard;
  run: StartRun;
  /** Not while the page shrinks, and not right after another reminder came up. */
  press: (what: () => void) => () => void;
  days: string[];
  moveTo: (day: string) => () => void;
  keepGoing: () => void;
  nearTimer: { onMouseEnter: () => void; onFocus: () => void };
  focusMinutes: number;
  now: Date;
  isOver: boolean;
}

/** All other ways to go on. They are rarely needed, so they wait behind one button. */
function Ways({ card, run, press, days, moveTo, keepGoing, nearTimer, focusMinutes, now, isOver }: ActsProps) {
  const isQuestion = run.kind === 'decide';
  const isResting = run.endsAt === null;
  return (
    <MoreMenu label="More ways">
      {(close) => (
        <>
          {!isQuestion && !isOver && (
            <button type="button" className="menu-item" onClick={press(() => { close(); card.keepRun(restOrGoOn(run, Date.now())); })}>
              {isResting ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
              <span>{isResting ? 'Resume' : 'Pause'}</span>
            </button>
          )}
          {!isQuestion && (
            <>
              <button type="button" className="menu-item" {...nearTimer} onClick={keepGoing}>
                <Hourglass size={16} aria-hidden="true" />
                <span>Keep going, {focusMinutes} minutes</span>
              </button>
              <div role="group" aria-label="Move it to">
                <div className="menu-line" />
                <div className="menu-label" aria-hidden="true">Move it to</div>
                {days.map((day) => (
                  <button key={day} type="button" className="menu-item" onClick={moveTo(day)}>
                    <Sunrise size={16} aria-hidden="true" />
                    <span>{dayName(day, now)}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {!isQuestion && <div className="menu-line" />}
          <button type="button" className="menu-item" onClick={press(card.hideForToday)}>
            <EyeOff size={16} aria-hidden="true" />
            <span>
              Hide until tomorrow
              <small className="menu-about">Home then has no button to start with</small>
            </span>
          </button>
        </>
      )}
    </MoreMenu>
  );
}

/** "Done", and below it the one way out that fits: another day, something easier, or the next of several. */
function Acts({
  card, run, press, days, moveTo, keepGoing, nearTimer, focusMinutes, now, isOver, titleId, onDone
}: ActsProps & { titleId: string; onDone: () => void }) {
  const isQuestion = run.kind === 'decide';
  const addMinutes = (minutes: number) => {
    const longer = withMinutes(run, minutes, Date.now());
    if (longer !== run) card.keepRun(longer);
    return (longer.length - run.length) / 60_000;
  };
  return (
    <div className="start-acts">
      <button
        key="done"
        type="button"
        className="btn start-done do-now-btn"
        aria-describedby={titleId}
        onClick={press(() => card.goOn(run, 'done', onDone))}
      >
        Done
      </button>
      {isOver && !isQuestion && (
        <button type="button" className="btn btn-ghost start-else" {...nearTimer} onClick={keepGoing}>
          Keep going, {focusMinutes} minutes
        </button>
      )}
      {isQuestion && (
        <span className="start-move" role="group" aria-label="Move it to">
          <span className="start-or">or move it to</span>
          {days.map((day) => (
            <button key={day} type="button" className="btn btn-ghost start-else" aria-describedby={titleId} onClick={moveTo(day)}>
              {dayName(day, now)}
            </button>
          ))}
        </span>
      )}
      <div className="start-more">
        {/* A new one for each that comes up: its "Undo" is only for the clock it was pressed at. */}
        {!isQuestion && <AddTime key={`${run.id} ${run.sprint.index}`} onAdd={addMinutes} />}
        {run.sprint.ids.length > 1 ? (
          <button type="button" className="btn btn-ghost start-else" onClick={press(() => card.goOn(run, 'skipped'))}>
            Skip
          </button>
        ) : card.takeEasier && (
          <button type="button" className="btn btn-ghost start-else" onClick={press(card.takeEasier)}>
            Something easier
          </button>
        )}
      </div>
    </div>
  );
}
