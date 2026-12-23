import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Zap } from 'lucide-react';
import { setPendingSprint } from '../../../core/bridge/playgroundBridge';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import type { ServiceKey } from '../../../core/theme/ThemeContext';
import type { DoNowSuggestion } from '../../../domain/reminders/doNow';
import { notTodayFor, rememberNotToday, type OneDay } from './notToday';
import './doNowCard.css';

/**
 * A press this soon after the card changed was meant for what was there before. The card
 * changes right under the finger: "Pick another" swaps what it offers, and when the card comes
 * or goes, the rest of Home moves down or up.
 */
const SETTLE_MS = 350;

const sameDay = (a: OneDay | null, b: OneDay) => a !== null && a.day === b.day && a.scope === b.scope;

interface DoNowCardProps {
  /** What to offer, the most pressing first. Empty when nothing is worth offering. */
  suggestions: readonly DoNowSuggestion[];
  /**
   * Today as YYYY-MM-DD. "Not today" and "Pick another" hold until this changes. Empty for the
   * moment Home has no summary, as when it reads its data again: that is not another day.
   */
  day: string;
  /**
   * The part of the page that moves when the card comes or goes: all of Home. Presses there are
   * held back for a moment after a change. The bars around the page do not move and stay in reach.
   */
  pageArea?: HTMLElement | null;
  prefetchService: (service: ServiceKey) => void;
  onOpenService: (service: ServiceKey) => void;
}

/**
 * One thing to do right now, on Home: a late task first, then the best batch, then the next
 * task of today. The card only offers. The work itself happens on the Reminders page, which
 * starts a quick sprint through the tasks: the 2-minute timer, or for a missed meeting the
 * question "is it done, or should it move?". It hides when there is nothing to offer.
 */
export function DoNowCard({ suggestions, day, pageArea, prefetchService, onOpenService }: DoNowCardProps) {
  const today: OneDay = { scope: getActiveUserScopeId(), day };
  const [hiddenFor, setHiddenFor] = useState<OneDay | null>(notTodayFor);
  /** The day "Not today" was pressed on while this card was up: a line then says where the card went. */
  const [goneFor, setGoneFor] = useState<OneDay | null>(null);
  /** Set by the press on "Not today" and by nothing else: the keyboard is moved to that line, once. */
  const keyboardToNote = useRef(false);
  const [picked, setPicked] = useState<(OneDay & { key: string }) | null>(null);
  /** When the card last came, went or changed what it offers. Null once that moment has passed. */
  const [heldSince, setHeldSince] = useState<number | null>(null);
  const changedAt = useRef<number | null>(null);
  const lastShown = useRef<string | null>(null);
  const goneNote = useRef<HTMLParagraphElement | null>(null);
  const titleId = useId();

  const hidden = sameDay(hiddenFor, today);
  // What "Pick another" chose stays up for the day while it is still on offer. Otherwise the
  // most pressing one is shown.
  const pickedKey = sameDay(picked, today) ? picked?.key : undefined;
  const shown = hidden ? null : suggestions.find((s) => s.key === pickedKey) ?? suggestions[0] ?? null;
  const shownNow = shown?.key ?? null;
  // The line stays for that account and day while the card is away. It also stays for the
  // moment Home reads its data again and the day is not known: taken down and put back, it
  // would leave a keyboard that is on it with nothing.
  const goneNoteUp =
    goneFor !== null && !shown && goneFor.scope === today.scope && (day === '' || goneFor.day === day);

  // Whenever the card comes, goes or offers something else, by a press or by fresh data, every
  // press is held back for a moment. That goes for all of Home: the buttons of the card, and
  // whatever has just moved to where they were.
  useLayoutEffect(() => {
    if (lastShown.current === shownNow) return;
    lastShown.current = shownNow;
    changedAt.current = Date.now();
    setHeldSince(changedAt.current);
  }, [shownNow]);

  // The cover over Home comes down a moment after the last change. Another change during the
  // wait starts it again. The clock belongs to this effect alone, which also stops it, so it
  // holds up when React runs effects twice, as it does in development.
  useEffect(() => {
    if (heldSince === null) return;
    const timerId = window.setTimeout(() => setHeldSince(null), SETTLE_MS);
    return () => window.clearTimeout(timerId);
  }, [heldSince]);

  // "Not today" takes away the button the keyboard was on. The keyboard goes to a line in the
  // card's place that says where it went, so the next Tab carries on from there. Only the press
  // itself does that, right as its change is drawn. A line that is drawn again later, because
  // Home read its data again, must not pull the keyboard away from wherever it is by then.
  useLayoutEffect(() => {
    if (!keyboardToNote.current) return;
    keyboardToNote.current = false;
    goneNote.current?.focus();
  });

  const settled = () => {
    if (changedAt.current === null) return true;
    const since = Date.now() - changedAt.current;
    // A device clock that was set back must not leave the buttons dead.
    return since >= SETTLE_MS || since < 0;
  };

  const start = () => {
    if (!shown || !settled()) return;
    setPendingSprint(shown.ids);
    onOpenService('reminder');
  };

  const pickAnother = () => {
    if (!shown || !settled()) return;
    const at = suggestions.findIndex((s) => s.key === shown.key);
    setPicked({ ...today, key: suggestions[(at + 1) % suggestions.length].key });
  };

  const hideForToday = () => {
    if (!shown || !settled()) return;
    rememberNotToday(today);
    setHiddenFor(today);
    setGoneFor(today);
    keyboardToNote.current = true;
  };

  const loadReminders = () => prefetchService('reminder');
  const shield = heldSince !== null ? <div className="do-now-shield" aria-hidden="true" /> : null;

  return (
    <>
      {pageArea ? createPortal(shield, pageArea) : shield}
      {goneNoteUp && (
        <p ref={goneNote} tabIndex={-1} className="sr-only">
          “Do this now” is hidden for today.
        </p>
      )}
      {shown && (
        <section className="do-now-card" aria-label="Do this now">
          <div className="do-now-head">
            <Zap size={13} className="do-now-icon" aria-hidden="true" />
            <span className="do-now-heading">Do this now</span>
          </div>

          <div aria-live="polite" aria-atomic="true">
            <div id={titleId} className="do-now-title">
              {shown.title}
            </div>
            <p className={shown.kind === 'late' ? 'do-now-detail is-late' : 'do-now-detail'}>{shown.detail}</p>
          </div>

          <div className="do-now-actions">
            <button
              type="button"
              className="do-now-btn is-main"
              aria-describedby={titleId}
              onMouseEnter={loadReminders}
              onFocus={loadReminders}
              onClick={start}
            >
              {shown.missed ? 'Done or move it' : 'Start 2 minutes'}
            </button>
            {suggestions.length > 1 && (
              <button type="button" className="do-now-btn" onClick={pickAnother}>
                Pick another
              </button>
            )}
            <button type="button" className="do-now-btn" onClick={hideForToday}>
              Not today
            </button>
          </div>
        </section>
      )}
    </>
  );
}
