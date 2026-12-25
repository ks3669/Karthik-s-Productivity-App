import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { setPendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { withoutLines } from '../../../core/diary/record';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { SettlingList } from '../../../core/ui/SettlingList';
import { Unfold } from '../../../core/ui/Unfold';
import { useSay } from '../../../core/ui/useSay';
import { useAlertsDiary, viewing } from '../diary/recordedAlerts';
import { useAlertAnswers } from '../hooks/useAlertAnswers';
import { useAlertPlace } from '../hooks/useAlertPlace';
import { useNow } from '../hooks/useNow';
import { AlertLine, type Later } from './AlertLine';
import { useReminderAlerts, type ActiveAlertItem } from './ReminderAlertsContext';
import './alerts.css';

/** Cards shown at once. The line above them says how many are due in all. */
const MAX_VISIBLE_ALERTS = 4;
/** How long a ticked card stays, so that the tick can be seen. As long as a row in the list. */
const TICK_SEEN_MS = 620;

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
    let text: string;
    if (activeAlerts.length === 0) {
      text = '';
    } else if (fresh.length === 1) {
      text = `Reminder due: ${fresh[0].reminder.title}`;
    } else if (fresh.length > 1) {
      text = `${fresh.length} reminders due. Latest: ${fresh[0].reminder.title}`;
    } else {
      return; // Nothing new arrived.
    }
    setAnnouncement((prev) => (text === '' && prev.text === '' ? prev : { id: prev.id + 1, text }));
  }, [activeAlerts]);

  return announcement;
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
          withoutLines(() => markAlertViewed(alert.occurrenceKey));
          letGo();
        }, TICK_SEEN_MS);
      });
    },
    seen: ({ occurrenceKey }) => markAlertViewed(occurrenceKey),
    view: viewing(({ occurrenceKey, reminder }) => {
      // The page shows which one was meant, also when it stands far down or in a closed group.
      setPendingHighlightTarget('reminder', reminder.id);
      onOpenReminders();
      markAlertViewed(occurrenceKey);
    }),
    later({ occurrenceKey, reminder }, when) {
      const wait = () => snoozeAlert(occurrenceKey, reminder, when);
      if (when === 'tomorrow') return void move(reminder, wait);
      void wait();
      say(`It comes back in ${when === '15m' ? '15 minutes' : '1 hour'}`);
    },
    clearAll: dismissAllAlerts
  };

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        <span key={announcement.id}>{announcement.text}</span>
      </div>
      {alerts.length > 0 && <AlertCards alerts={alerts} tickedKeys={tickedKeys} answers={answers} />}
    </>
  );
}

function AlertCards({
  alerts,
  tickedKeys,
  answers
}: {
  alerts: ActiveAlertItem[];
  tickedKeys: ReadonlySet<string>;
  answers: Answers;
}) {
  const now = useNow();
  const listId = useId();
  const stack = useAlertPlace();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [foldedAt, setFoldedAt] = useState(0);
  useAlertsDiary(alerts, openKey, foldedAt);

  const isSeveral = alerts.length > 1;
  // Only what was there is folded away. A new one opens the list again, so nobody misses it.
  const isFolded = isSeveral && alerts.every(({ firedAt }) => firedAt <= foldedAt);
  const visibleAlerts = alerts.slice(0, MAX_VISIBLE_ALERTS);
  const isCut = !isFolded && alerts.length > visibleAlerts.length;

  // A card that is open gets small again when somebody goes on with the page.
  useEffect(() => {
    if (!openKey) return;
    const press = (event: Event) => {
      if (!stack.current?.contains(event.target as Node)) setOpenKey(null);
    };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, [openKey, stack]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !openKey) return;
    // This Escape is for the card. A window behind it stays.
    event.stopPropagation();
    setOpenKey(null);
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
                {alerts.length} reminders due
                {isCut ? ` · newest ${visibleAlerts.length} shown` : ''}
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
          <SettlingList role="list" order={visibleAlerts.map(({ occurrenceKey }) => occurrenceKey).join('\n')}>
            {visibleAlerts.map((alert) => {
              const { occurrenceKey, reminder } = alert;
              return (
                <AlertLine
                  key={occurrenceKey}
                  reminder={reminder}
                  now={now}
                  isOpen={openKey === occurrenceKey}
                  isTicked={tickedKeys.has(occurrenceKey)}
                  onOpen={() => setOpenKey(openKey === occurrenceKey ? null : occurrenceKey)}
                  onTick={() => answers.tick(alert)}
                  onSeen={() => answers.seen(alert)}
                  onView={() => answers.view(alert)}
                  onLater={(when) => answers.later(alert, when)}
                />
              );
            })}
          </SettlingList>
        </Unfold>
      </div>
    </div>
  );
}
