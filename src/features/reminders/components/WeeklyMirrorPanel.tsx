import { useEffect, useLayoutEffect, useRef } from 'react';
import { Clock3, X } from 'lucide-react';
import { afterUnfold } from '../../../core/ui/afterUnfold';
import { Unfold } from '../../../core/ui/Unfold';
import { suggestStarterStep } from '../../../domain/reminders/avoidance';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { WeeklyMirrorStats } from '../../../domain/reminders/weeklyMirror';
import './week.css';

interface WeeklyMirrorPanelProps {
  open: boolean;
  stats: WeeklyMirrorStats;
  onStartIgnition: (reminder: ReminderItem) => void;
  onShrink: (reminder: ReminderItem, stepTitle: string) => void;
  onLetGo: (reminder: ReminderItem) => void;
  onClose: () => void;
}

/**
 * "Your week": what got done, when things get moved, and a small start for the one that was moved
 * most. It looks like one more group of the list. Everything is counted on this device.
 */
export function WeeklyMirrorPanel({ open, stats, onClose, ...actions }: WeeklyMirrorPanelProps) {
  const box = useRef<HTMLElement>(null);
  const wasOpen = useRef(open);

  // The menu that opens this can be reached from far down in the list, and this stands at the top.
  useEffect(() => {
    const isNew = open && !wasOpen.current;
    wasOpen.current = open;
    if (!isNew) return;
    const toTop = () => {
      const stage = box.current?.closest('.ws-stage-body');
      const isStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (stage?.scrollTop) stage.scrollTo?.({ top: 0, behavior: isStill ? 'auto' : 'smooth' });
    };
    toTop();
    // Safari's engine has stopped halfway here while the page grew. Then it goes the rest of the way.
    return afterUnfold(() => box.current, toTop);
  }, [open]);

  return (
    <Unfold open={open} className="week">
      <section ref={box} aria-label="Your week">
        <div className="grp">
          <h2>Your week</h2>
          <span>The last 7 days, and what still waits.</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close Your week" title="Close">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {stats.hasAnyData ? (
          <Numbers stats={stats} {...actions} />
        ) : (
          <p className="rem-quiet">Once you have done or moved a few reminders, your week shows up here.</p>
        )}
      </section>
    </Unfold>
  );
}

/** A press this soon after another reminder took the place was meant for the one before it. */
const SETTLE_MS = 350;

function Numbers({
  stats,
  onStartIgnition,
  onShrink,
  onLetGo
}: Omit<WeeklyMirrorPanelProps, 'open' | 'onClose'>) {
  const { completedFirstTry, completedAfterMoving, stuckActiveCount, dangerWindowLabel: when, mostMoved } = stats;
  const waiting = useRef<HTMLLIElement>(null);
  const upSince = useRef(0);
  const hasLetGo = useRef(false);

  // After "Let go" the next one stands there, or none. The keyboard goes to this row and not to a
  // button in it, so that a key held a little too long does not let go of the next one as well.
  useLayoutEffect(() => {
    upSince.current = performance.now();
    if (hasLetGo.current) waiting.current?.focus({ preventScroll: true });
    hasLetGo.current = false;
  }, [mostMoved?.id]);

  return (
    <ul className="rows week-rows">
      <Line count={completedFirstTry}>done on the first try</Line>
      <Line count={completedAfterMoving}>moved first, then done</Line>
      {when && (
        <li className="row">
          <div className="row-line">
            <Clock3 className="row-sign" size={16} aria-hidden="true" />
            <div className="row-words">{when.charAt(0).toUpperCase() + when.slice(1)} are when you move things most</div>
          </div>
        </li>
      )}
      <li ref={waiting} className={`row${stuckActiveCount === 0 ? ' week-none' : ''}`} tabIndex={-1}>
        <div className="row-line hover-row">
          <span className="week-sign">{stuckActiveCount}</span>
          <div className="row-words">
            <span className="row-title">still waiting</span>{' '}
            <span className="row-info">moved 3 times or more</span>
            {mostMoved && (
              <div className="week-most">
                <span className="row-title">{mostMoved.title}</span>{' '}
                <span className="row-info">
                  moved {stuckActiveCount > 1 && 'most often, '}
                  {mostMoved.postponeCount} times so far
                </span>
                <p className="hint">A small start: {suggestStarterStep(mostMoved)}</p>
                <div className="words">
                  <button type="button" className="word" onClick={() => onStartIgnition(mostMoved)}>
                    Start 2 minutes
                  </button>
                  <button
                    type="button"
                    className="word"
                    onClick={() => onShrink(mostMoved, suggestStarterStep(mostMoved))}
                  >
                    Add it as a step
                  </button>
                  <button
                    type="button"
                    className="word"
                    onClick={() => {
                      if (performance.now() - upSince.current < SETTLE_MS) return;
                      hasLetGo.current = true;
                      onLetGo(mostMoved);
                    }}
                  >
                    Let go
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </li>
    </ul>
  );
}

function Line({ count, children }: { count: number; children: string }) {
  return (
    <li className={`row${count === 0 ? ' week-none' : ''}`}>
      <div className="row-line">
        <span className="week-sign">{count}</span>
        <div className="row-words">{children}</div>
      </div>
    </li>
  );
}
