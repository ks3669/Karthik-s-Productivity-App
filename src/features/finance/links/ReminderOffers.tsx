import { useEffect, useRef, useState } from 'react';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { leafKey, openLeaf } from '../../../core/ui/leaves';
import { ignoreSecond } from '../../../core/ui/pressed';
import { useSay } from '../../../core/ui/useSay';
import type { Day, Series, SeriesMark } from '../../../domain/finance/types';
import { addSeriesReminder, quietSeries } from './keepSeries';
import { addedNow, isFresh, useOffers } from './useOffers';
import { dollars, nextWords, reminderTitle } from './words';
import './links.css';

const FEW = 3;

/** A name that may not leave this page has another one in the reminder. Then the person hears which, to find it again. */
function addedWords(series: Series): string {
  const title = reminderTitle(series);
  return title.startsWith(series.name) ? 'Reminder added' : `Reminder added as "${title}"`;
}

export interface ReminderOffersProps {
  /** From `findSeries`. */
  series: readonly Series[];
  /** What the person decided before: `data.series`. */
  marks: readonly SeriesMark[];
  today: Day;
}

/**
 * Charges that come back, each with an offer to make a reminder of it. Nothing is made before somebody presses.
 * They are found by counting and not by a model, so they have no stars.
 *
 * Keep it on the page also when it draws nothing. The Undo of the last answer belongs to it and would go as well.
 */
export function ReminderOffers({ series, marks, today }: ReminderOffersProps) {
  const offers = useOffers(series, marks, today);
  const say = useSay();
  const [isLong, setIsLong] = useState(false);
  const isSaving = useRef(false);
  const whole = useRef<HTMLDivElement>(null);

  const ordered = [...offers.filter(isFresh), ...offers.filter((offer) => !isFresh(offer))];
  const shown = isLong ? ordered : ordered.slice(0, FEW);

  useEffect(() => () => addedNow.clear(), []);

  // The row that was answered with a no is gone, and its button with it. The keyboard goes on with the next one.
  const [gone, setGone] = useState<{ at: number } | null>(null);
  useEffect(() => {
    if (!gone || document.activeElement !== document.body) return;
    const rows = whole.current?.querySelectorAll<HTMLElement>('.finance-offer') ?? [];
    rows[Math.min(gone.at, rows.length - 1)]?.querySelector('button')?.focus({ preventScroll: true });
  }, [gone]);

  const answer = async (at: number, save: () => Promise<(() => void) | null>, words: string) => {
    if (isSaving.current) return;
    isSaving.current = true;
    // Another button, or the next row, comes up under the finger. A double tap was not meant for that one.
    ignoreSecond();
    const hadKeyboard = whole.current?.contains(document.activeElement);
    const undo = await save().finally(() => {
      isSaving.current = false;
    });
    if (!undo) return say('That was not saved. Try again');
    if (hadKeyboard) setGone({ at });
    say(words, { undo });
  };

  if (!offers.some(isFresh)) return null;
  return (
    <div ref={whole} className="finance-offers" role="group" aria-label="Reminders for charges that come back">
      {shown.map((offer, at) => {
        const { key, name, amount, rhythm } = offer.series;
        const id = offer.reminderId;
        return (
          <div key={key} className="finance-offer">
            <div className="finance-offer-words">
              <span className="finance-offer-name">{name}</span>{' '}
              <span className="finance-offer-when">
                {`about ${dollars(amount)}, ${rhythm}, ${nextWords(offer.when.date, today)}`}
              </span>
            </div>
            <div className="finance-offer-answers">
              {/* One button for both, so the keyboard stays on it when the reminder is there. */}
              <button
                type="button"
                className={`btn${id ? ' btn-ghost' : ''}`}
                data-opens={id && leafKey('reminder', id)}
                aria-label={`${id ? 'Reminder set' : 'Add reminder'}: ${name}`}
                onClick={({ currentTarget }) => {
                  if (id) openLeaf('reminder', id, currentTarget);
                  else void answer(at, () => addSeriesReminder(offer), addedWords(offer.series));
                }}
              >
                {id ? 'Reminder set' : 'Add reminder'}
              </button>
              {!id && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  aria-label={`Not this one: ${name}`}
                  onClick={() => void answer(at, () => quietSeries(key, marks.find((mark) => mark.key === key)), 'Not offered again')}
                >
                  Not this one
                </button>
              )}
            </div>
          </div>
        );
      })}
      {ordered.length > FEW && !isLong && (
        <button type="button" className="btn btn-ghost finance-offers-all" onClick={() => setIsLong(true)}>
          {`Show all ${ordered.length}`}
        </button>
      )}
      {/* A guest has no account, so there a reminder stays on this device as well. */}
      {getActiveUserScopeId() !== null && (
        <p className="hint">A reminder is saved in your account with its name and day. Statements stay on this device.</p>
      )}
    </div>
  );
}
