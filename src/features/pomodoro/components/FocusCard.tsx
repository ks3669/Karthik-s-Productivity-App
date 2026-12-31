import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Maximize2 } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { AddTime } from '../../../core/ui/AddTime';
import { Dialog, Overlay } from '../../../core/ui/Dialog';
import { KIND_LINE } from '../../../core/ui/KindLine';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { useSay } from '../../../core/ui/useSay';
import { clockTime } from '../../../domain/reminders/inWords';
import { usePomodoroContext } from '../PomodoroContext';
import { holdLengths, leaveRoom, setRoom, taskOf, useFocusRoom, type FocusTask } from '../focusTask';
import { timeInWords } from '../tasks';
import { HoldToStart, NOT_HELD, type Holding } from './HoldToStart';
import './focusCard.css';

/** The second press of a double tap lands on what has just come to that place. It must not answer that. */
const SETTLE_MS = 400;
const ROUNDS = 4;

export interface FocusCardProps {
  /** "Focus" was just pressed on this one. A new object for every press. */
  asked: FocusTask | null;
  /** The open reminders, to know again what a clock is for after the page was loaded anew. */
  reminders: Parameters<typeof taskOf>[1];
  /** It is done: ticks it where it belongs. */
  onDone: (task: FocusTask) => void;
  /** Goes to the page of the Focus Timer. The clock goes on. */
  onOpenTimer: () => void;
}

type View = 'ask' | 'over' | 'rest' | 'focus' | 'idle';

const short = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * One task and its clock on a small card, with the page out of focus behind it. It is the same clock as on the
 * Focus Timer page. The card never fills the screen by itself: closed it is a small pill, and the clock goes on.
 */
export function FocusCard({ asked, reminders, onDone, onOpenTimer }: FocusCardProps) {
  const pomo = usePomodoroContext();
  const room = useFocusRoom();
  const say = useSay();
  const [holding, setHolding] = useState<Holding>(NOT_HELD);
  // A card that fades out may still be held. It counts no more, and letting go of it starts nothing.
  const isOpen = useRef(false);
  isOpen.current = room.isOpen;
  const hold = (now: Holding) => {
    if (isOpen.current) setHolding(now);
  };

  const isBreak = pomo.currentMode !== 'focus';
  const isGoing = pomo.isRunning || (pomo.remainingSeconds > 0 && pomo.remainingSeconds < pomo.totalSeconds);
  const isFocusing = isGoing && !isBreak;
  const label = pomo.taskLabel.trim();
  // The words can be changed on the page of the timer. Then the clock is for something else by now.
  const task = isFocusing && room.task?.title !== label ? taskOf(label, reminders) : room.task;
  const last = pomo.lastCompletedSprint;
  // Found again by its words, it is remembered, or nobody would know at the end what the time was for.
  const isFound = task !== null && task !== room.task;
  useEffect(() => {
    if (isFound) setRoom({ task });
  });
  const isOver = !isGoing && last !== null && last !== room.seen && last.taskLabel === task?.title;
  const view: View = room.asks ? 'ask' : isOver ? 'over' : !isGoing ? 'idle' : isBreak ? 'rest' : 'focus';

  const open = useRef((next: FocusTask) => void next);
  open.current = (next) => {
    if (isFocusing && label !== next.title) setRoom({ asks: next, isOpen: true });
    else setRoom({ task: next, asks: null, isOpen: true, seen: last });
  };
  useLayoutEffect(() => {
    if (asked) open.current(asked);
  }, [asked]);

  const { startRound, switchMode, setTaskLabel } = pomo;
  const start = (minutes: number) => {
    if (!task || !isOpen.current) return;
    setHolding(NOT_HELD);
    setRoom({ task, seen: last });
    startRound(task.title, minutes);
  };
  const clear = () => {
    setHolding(NOT_HELD);
    switchMode('focus');
    setTaskLabel('');
    leaveRoom(last);
  };
  const close = () => {
    setHolding(NOT_HELD);
    // Nothing was started, so nothing is left behind.
    if (view === 'idle') leaveRoom(last);
    else setRoom({ asks: null, isOpen: false });
  };
  const done = () => {
    if (!task) return;
    clear();
    onDone(task);
  };
  const toTimer = () => {
    if (view === 'idle' && task) setTaskLabel(task.title);
    setRoom({ isOpen: false });
    onOpenTimer();
  };

  const lengths = holdLengths(pomo.durations.focus);
  const round = `round ${(pomo.completedFocusSessions % ROUNDS) + 1} of ${ROUNDS}`;
  const isRound = pomo.totalSeconds >= 15 * 60;
  const time = short(pomo.remainingSeconds);
  const left = pomo.totalSeconds > 0 ? Math.min(1, pomo.remainingSeconds / pomo.totalSeconds) : 0;
  const breakWords = (isLong: boolean) => `${pomo.durations[isLong ? 'long' : 'short']}-minute break`;

  const until = () => {
    if (pomo.endsAt === null) return 'Paused';
    const end = new Date(pomo.endsAt);
    const at = clockTime(end.getHours() * 60 + end.getMinutes());
    if (!isRound) return `Until ${at}`;
    return `Until ${at}, then a ${breakWords((pomo.completedFocusSessions + 1) % ROUNDS === 0)}`;
  };

  const shown = ((): Omit<CardProps, 'view' | 'onClose' | 'onOpenTimer'> | null => {
    const title = task?.title ?? '';
    const pause = { words: pomo.isRunning ? 'Pause' : 'Resume', run: pomo.toggleStartPause };
    const list = { words: 'Back to the list', run: close };
    const stop = {
      words: 'Stop',
      run: () => {
        clear();
        say('Stopped. It is still in your list');
      }
    };
    const running = {
      time,
      left,
      isPale: !pomo.isRunning,
      spoken: timeInWords(pomo.remainingSeconds, { total: pomo.totalSeconds, isRunning: pomo.isRunning })
    };
    switch (view) {
      case 'ask':
        return {
          ...running,
          isPale: true,
          name: 'A clock is already running',
          title: room.asks!.title,
          detail: `${label || 'Your clock'} has ${time} left.`,
          say: 'Only one clock runs at a time.',
          acts: [
            {
              words: 'Switch to this one',
              run: () => {
                switchMode('focus');
                setTaskLabel('');
                setRoom({ task: room.asks, asks: null, seen: last });
              }
            },
            { words: 'Keep the first', run: close }
          ]
        };
      case 'over':
        return {
          left: 1,
          name: 'Focus',
          title,
          detail: isBreak ? `${last!.minutes} minutes are done.` : 'Time is up. Well started.',
          say: isBreak ? `Take a ${breakWords(pomo.currentMode === 'long')}?` : 'Go on, or leave it there.',
          acts: [
            ...(isBreak
              ? [{ words: 'Start break', run: () => { setRoom({ task, seen: last }); pomo.toggleStartPause(); } }]
              : [{ words: 'Keep going', run: () => start(lengths[lengths.length - 1]) }]),
            { words: 'Done', run: done },
            ...(isBreak ? [{ words: 'Keep going', run: () => start(last!.minutes) }] : [])
          ],
          menu: [{ words: 'Leave it for now', run: clear }]
        };
      case 'rest':
        return {
          ...running,
          name: `Break · ${Math.round(pomo.totalSeconds / 60)} minutes`,
          title: title || 'A short rest',
          detail: `Then ${round}`,
          say: 'Look away from the screen for a bit.',
          acts: [
            { words: pause.words, run: pause.run },
            { words: 'Skip break', run: () => { setRoom({ task, seen: last }); switchMode('focus'); } }
          ],
          menu: [list, stop]
        };
      case 'focus':
        return task && {
          ...running,
          name: isRound ? (
            <>
              Focus · <span className="focus-long">round </span>
              {round.replace('round ', '')}
            </>
          ) : (
            `Focus · ${Math.round(pomo.totalSeconds / 60)} minutes`
          ),
          title,
          detail: until(),
          say: KIND_LINE,
          isKind: true,
          acts: [{ words: 'Done', run: done }, pause],
          more: <AddTime onAdd={pomo.addMinutes} />,
          menu: [list, stop]
        };
      default:
        return task && {
          time: short(lengths[holding.index] * 60),
          left: Math.max(0.02, holding.part),
          isPale: holding.isOff,
          isAtOnce: true,
          name: 'Focus',
          title,
          detail: `Press for ${lengths[0]} minutes. Hold it for more.`,
          say: holding.isOff
            ? 'Let go here, and nothing starts.'
            : holding.isHeld
              ? `Let go: ${lengths[holding.index]} minutes`
              : 'One thing. Everything else can wait.',
          main: <HoldToStart lengths={lengths} holding={holding} onHolding={hold} onStart={start} />,
          acts: [{ words: 'Not now', run: close }],
          menu: lengths.slice(1).map((minutes) => ({ words: `Start ${minutes} minutes`, run: () => start(minutes) }))
        };
    }
  })();

  const stage = document.querySelector('.ws-stage');
  const pill = !room.isOpen && task && (isGoing || isOver) && (
    <button
      type="button"
      className="focus-pill"
      data-rest={isBreak}
      aria-label={`Open the focus card: ${task.title}`}
      onClick={() => setRoom({ task, isOpen: true })}
    >
      <Ring left={isOver ? 1 : left} isPale={!pomo.isRunning} />
      <b>{isOver ? 'Time is up' : time}</b>
      <span className="truncate">{isBreak && isGoing ? 'Break' : task.title}</span>
    </button>
  );

  return (
    <>
      <Overlay>
        <AnimatePresence>
          {room.isOpen && shown && (
            <Card key="focus" view={view} onClose={close} onOpenTimer={view === 'ask' || view === 'over' ? undefined : toTimer} {...shown} />
          )}
        </AnimatePresence>
      </Overlay>
      {pill && (stage ? createPortal(pill, stage) : pill)}
    </>
  );
}

function Ring({ left, isPale = false, isAtOnce = false }: { left: number; isPale?: boolean; isAtOnce?: boolean }) {
  return (
    <svg className={`focus-ring${isPale ? ' is-pale' : ''}${isAtOnce ? ' is-at-once' : ''}`} viewBox="0 0 100 100" aria-hidden="true">
      <circle className="is-track" cx="50" cy="50" r="46" />
      <circle className="is-left" cx="50" cy="50" r="46" pathLength={100} strokeDasharray={100} strokeDashoffset={100 * (1 - left)} />
    </svg>
  );
}

interface Act {
  words: string;
  run: () => void;
}

interface CardProps {
  view: View;
  name: ReactNode;
  title: string;
  detail: string;
  say: string;
  /** It is the quiet line for somebody who is in the middle of something. */
  isKind?: boolean;
  /** What stands in the ring. Without it there is a tick: the time is over. */
  time?: string;
  spoken?: string;
  left: number;
  isPale?: boolean;
  /** The ring follows a finger, so it must not come after it slowly. */
  isAtOnce?: boolean;
  /** Stands in front of the others, for a button that is more than a press. */
  main?: ReactNode;
  acts: Act[];
  /** Stands behind them. */
  more?: ReactNode;
  menu?: Act[];
  onClose: () => void;
  onOpenTimer?: () => void;
}

/** All words of a long reminder are on the card, in smaller letters, so that it still fits a phone. */
const lengthOf = (title: string) => (title.length > 220 ? ' has-long-title is-longest' : title.length > 80 ? ' has-long-title' : '');

/** Only draws what it is told. So while it fades away it still shows what it showed. */
function Card({
  view, name, title, detail, say, isKind, time, spoken, left, isPale, isAtOnce, main, acts, more, menu, onClose, onOpenTimer
}: CardProps) {
  const answers = useRef<HTMLDivElement>(null);
  const since = useRef({ view, at: 0 });
  if (since.current.view !== view) since.current = { view, at: Date.now() };
  const press = (run: () => void) => () => {
    if (Date.now() - since.current.at >= SETTLE_MS) run();
  };

  // The button that was pressed is gone. The keyboard stays in the card, but not on the next answer: Enter
  // that is still held down would give it.
  useEffect(() => {
    if (since.current.at > 0 && !answers.current?.closest('.dialog')?.contains(document.activeElement)) answers.current?.focus({ preventScroll: true });
  }, [view]);

  return (
    <Dialog title={title} className={`is-island focus-card${lengthOf(title)}`} onClose={onClose}>
      <div className="focus-in" data-view={view}>
        <p className="section-label">{name}</p>
        <p className="focus-detail">{detail}</p>
        <p id="focus-hold-hint" className={`focus-say${isKind ? ' kind-line' : ''}`} role="status">
          {say}
        </p>
        <div className="focus-dial" role="timer" aria-live="off">
          <Ring left={left} isPale={isPale} isAtOnce={isAtOnce} />
          {time ? <b aria-hidden={Boolean(spoken)}>{time}</b> : <Check size={34} strokeWidth={1.7} aria-hidden="true" />}
          {spoken && <span className="sr-only">{spoken}</span>}
        </div>
        <div ref={answers} className="focus-acts" tabIndex={-1}>
          {main}
          {acts.map(({ words, run }, index) => (
            <button
              key={words}
              type="button"
              className={index === 0 && !main ? 'btn btn-primary' : 'btn plain is-strong'}
              onClick={press(run)}
            >
              {words}
            </button>
          ))}
          {more}
        </div>
        <div className="focus-ways">
          {onOpenTimer && (
            <button type="button" className="icon-btn" aria-label="Open the Focus Timer" title="Open the Focus Timer" onClick={press(onOpenTimer)}>
              <Maximize2 size={15} aria-hidden="true" />
            </button>
          )}
          {menu && (
            <MoreMenu label="More for this round">
              {(shut) =>
                menu.map(({ words, run }) => (
                  <button
                    key={words}
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      shut();
                      run();
                    }}
                  >
                    <span>{words}</span>
                  </button>
                ))
              }
            </MoreMenu>
          )}
        </div>
      </div>
      <Waves />
    </Dialog>
  );
}

/** Still water at the foot of the card, in the colour of the look. It has nothing to say. */
function Waves() {
  return (
    <svg className="focus-waves" viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 52C120 8 260 -4 400 20S640 84 760 82S940 52 1000 34V120H0Z" />
      <path d="M0 92C110 70 240 72 380 82S600 92 740 80S920 56 1000 72V120H0Z" />
    </svg>
  );
}
