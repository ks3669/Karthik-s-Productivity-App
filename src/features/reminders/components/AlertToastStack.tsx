import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { setPendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { SettlingList } from '../../../core/ui/SettlingList';
import { Unfold } from '../../../core/ui/Unfold';
import { useSay } from '../../../core/ui/useSay';
import { useAlertAnswers } from '../hooks/useAlertAnswers';
import { useAlertPlace } from '../hooks/useAlertPlace';
import { isOnCards, useKeptPlaces } from '../hooks/useKeptPlaces';
import { useNow } from '../hooks/useNow';
import { AlertLine, type Later } from './AlertLine';
import { useReminderAlerts, type ActiveAlertItem } from './ReminderAlertsContext';
import './alerts.css';

/** How long a ticked card stays, so that the tick can be seen. As long as a row in the list. */
const TICK_SEEN_MS = 620;
/** For so long a second press at the same place belongs to the first one. */
const PRESS_RESTS_MS = 1000;

/**
 * Words for screen readers each time a new alert arrives. The cards alone are silent to them.
 * The id changes with every announcement, so the same words twice in a row are read out twice.
 */
function useAlertAnnouncement(activeAlerts: ActiveAlertItem[]): { id: number; text: string } {
  const [announcement, setAnnouncement] = useState({ id: 0, text: '' });
  const seenRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const fresh = activeAlerts.filter((a) => !seenRef.current.has(a.occurrenceKey));
    seenRef.current = new Set(activeAlerts.map((a) => a.occurrenceKey));
    const [latest] = fresh;
    let text: string;
    if (activeAlerts.length === 0) {
      text = '';
    } else if (latest) {
      text = fresh.length === 1
        ? `Reminder due: ${latest.reminder.title}`
        : `${fresh.length} reminders due. Latest: ${latest.reminder.title}`;
    } else {
      return; // Nothing new arrived.
    }
    setAnnouncement((prev) => (text === '' && prev.text === '' ? prev : { id: prev.id + 1, text }));
  }, [activeAlerts]);

  return announcement;
}

/** Where somebody has just pressed, in the window. */
interface PressedAt {
  x: number;
  y: number;
}

interface Ticked {
  alert: ActiveAlertItem;
  /** Its place among the others. */
  at: number;
  owner: string | null;
}

/** What can be done with a card. */
interface Answers {
  tick: (alert: ActiveAlertItem) => void;
  seen: (alert: ActiveAlertItem) => void;
  view: (alert: ActiveAlertItem) => void;
  later: (alert: ActiveAlertItem, when: Later) => void;
  clearAll: () => void;
}

export function AlertToastStack({ onOpenReminders }: { onOpenReminders: () => void }) {
  const { activeAlerts, markAlertViewed, dismissAllAlerts, snoozeAlert } = useReminderAlerts();
  const announcement = useAlertAnnouncement(activeAlerts);
  const say = useSay();
  const { tick, move } = useAlertAnswers();
  const [ticked, setTicked] = useState<Ticked[]>([]);
  const [pressedAt, setPressedAt] = useState<PressedAt | null>(null);

  // A ticked one is done at once, and with that its alert is over. Its card stays a moment longer, but
  // never on the screen of somebody else.
  const alerts = ticked.reduce((all, { alert, at, owner }) => {
    const isThere = all.some(({ occurrenceKey }) => occurrenceKey === alert.occurrenceKey);
    if (isThere || owner !== getActiveUserScopeId()) return all;
    return [...all.slice(0, at), alert, ...all.slice(at)];
  }, activeAlerts);
  const tickedKeys = new Set(ticked.map(({ alert }) => alert.occurrenceKey));

  const answers: Answers = {
    tick(alert) {
      if (tickedKeys.has(alert.occurrenceKey)) return;
      const held = { alert, at: alerts.indexOf(alert), owner: getActiveUserScopeId() };
      const letGo = () => setTicked((all) => all.filter((one) => one !== held));
      setTicked((all) => [...all, held]);
      void tick(alert.reminder).then((isSaved) => {
        // The card stays and its circle is empty again, so nobody believes that it is done.
        if (!isSaved) return letGo();
        window.setTimeout(() => {
          markAlertViewed(alert.occurrenceKey);
          letGo();
        }, TICK_SEEN_MS);
      });
    },
    seen: ({ occurrenceKey }) => markAlertViewed(occurrenceKey),
    view({ occurrenceKey, reminder }) {
      // The page shows which one was meant, also when it stands far down or in a closed group.
      setPendingHighlightTarget('reminder', reminder.id);
      onOpenReminders();
      markAlertViewed(occurrenceKey);
    },
    later({ occurrenceKey, reminder }, when) {
      const wait = () => snoozeAlert(occurrenceKey, reminder, when);
      if (when === 'tomorrow') return void move(reminder, wait);
      void wait();
      say(`It comes back in ${when === '15m' ? '15 minutes' : '1 hour'}`);
    },
    clearAll: dismissAllAlerts
  };

  // It starts again when a card goes, because only then something else comes to its place.
  useEffect(() => {
    if (!pressedAt) return;
    const timer = window.setTimeout(() => setPressedAt(null), PRESS_RESTS_MS);
    return () => window.clearTimeout(timer);
  }, [pressedAt, alerts.length]);

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        <span key={announcement.id}>{announcement.text}</span>
      </div>
      {alerts.length > 0 && (
        <AlertCards alerts={alerts} tickedKeys={tickedKeys} answers={answers} onPress={setPressedAt} />
      )}
      {pressedAt && (
        <div
          className="alert-toast-rest"
          aria-hidden="true"
          style={{ left: pressedAt.x, top: pressedAt.y }}
          onMouseDown={(event) => event.preventDefault()}
        />
      )}
    </>
  );
}

/** The place of a card that has gone while the mouse is on the box. It is just as high. */
function EmptyPlace({ height }: { height: () => number }) {
  const place = useRef<HTMLDivElement>(null);
  const initialHeight = useRef(height);
  useLayoutEffect(() => {
    if (place.current) place.current.style.height = `${initialHeight.current()}px`;
  }, []);
  return <div ref={place} aria-hidden="true" />;
}

function AlertCards({
  alerts,
  tickedKeys,
  answers,
  onPress
}: {
  alerts: ActiveAlertItem[];
  tickedKeys: ReadonlySet<string>;
  answers: Answers;
  onPress: (at: PressedAt) => void;
}) {
  const now = useNow();
  const listId = useId();
  const stack = useAlertPlace();
  const places = useKeptPlaces(alerts);
  const heights = useRef(new Map<string, number>());
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [foldedAt, setFoldedAt] = useState(0);

  const isSeveral = places.length > 1;
  // Only what was there is folded away. A new one opens the list again, so nobody misses it.
  const isFolded = isSeveral && alerts.every(({ firedAt }) => firedAt <= foldedAt);
  const shown = places.filter(({ alert }) => alert).length;
  const isCut = !isFolded && alerts.length > shown;

  // A card that is open gets small again when somebody goes on with the page.
  useEffect(() => {
    if (!openKey) return;
    const press = (event: Event) => {
      if (!isOnCards(event.target)) setOpenKey(null);
    };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, [openKey]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !openKey) return;
    // This Escape is for the card. A window behind it stays.
    event.stopPropagation();
    setOpenKey(null);
  };

  const onClick = ({ target, detail, clientX: x, clientY: y }: MouseEvent) => {
    // Opening a card takes nothing away and has a pause of its own. The keyboard does not press at a place.
    const isOpening = (target as Element).closest('.alert-toast-line [aria-expanded]');
    if (detail > 0 && !isOpening) onPress({ x, y });
  };

  return (
    <div
      ref={stack}
      className="alert-toast-stack"
      role="region"
      aria-label="Reminder notifications"
      onKeyDown={onKeyDown}
      // Who answers a card with the mouse while writing goes on writing in the same place.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      <div className={`alert-toast-box${isSeveral ? ' is-several' : ''}`}>
        {isSeveral && (
          <div className="alert-toast-card alert-toast-summary">
            <button
              type="button"
              className="btn plain alert-toast-fold"
              aria-expanded={!isFolded}
              aria-controls={listId}
              onClick={() => setFoldedAt(isFolded ? 0 : Date.now())}
            >
              <ChevronDown size={15} aria-hidden="true" />
              <span>
                {alerts.length === 1 ? '1 reminder due' : `${alerts.length} reminders due`}
                {isCut ? ` · newest ${shown} shown` : ''}
              </span>
            </button>
            <button
              type="button"
              className="btn plain is-strong"
              title="They stay in your list"
              onClick={answers.clearAll}
            >
              Clear all
            </button>
          </div>
        )}
        <Unfold open={!isFolded} id={listId}>
          <SettlingList role="list" order={places.map(({ key, alert }) => (alert ? key : `${key} empty`)).join('\n')}>
            {places.map(({ key, alert }) =>
              alert ? (
                <AlertLine
                  key={key}
                  reminder={alert.reminder}
                  now={now}
                  isOpen={openKey === key}
                  isTicked={tickedKeys.has(key)}
                  onOpen={() => setOpenKey(openKey === key ? null : key)}
                  onTick={() => answers.tick(alert)}
                  onSeen={() => answers.seen(alert)}
                  onView={() => answers.view(alert)}
                  onLater={(when) => answers.later(alert, when)}
                  onGone={(height) => heights.current.set(key, height)}
                />
              ) : (
                <EmptyPlace key={key} height={() => heights.current.get(key) ?? 0} />
              )
            )}
          </SettlingList>
        </Unfold>
      </div>
    </div>
  );
}
