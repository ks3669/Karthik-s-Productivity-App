import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { createReminders } from '../../../core/bridge/playgroundBridge';
import { rememberPlanned } from '../../../core/bridge/plannedDay';
import { removeReminder } from '../../../core/bridge/savedReminder';
import { Ai } from '../../../core/ui/Ai';
import { flyTo, placeInMenu } from '../../../core/ui/fly';
import { pressed } from '../../../core/ui/pressed';
import { Unfold } from '../../../core/ui/Unfold';
import { useSay } from '../../../core/ui/useSay';
import { SlipQuestion } from '../../../core/ui/when/SlipQuestion';
import { addWhen, clockTime, scheduleWords } from '../../../domain/reminders/inWords';
import type { LineOffer } from '../../../domain/reminders/lineOffer';
import { parseTimeMinutes } from '../../../domain/reminders/overdue';
import { heardSchedule, readReminder, saysWhen, type ReadReminder } from '../../../domain/reminders/readReminder';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { OfferedLine } from '../hooks/useLineOffers';

/** What the line says about when. A part that has to be asked for is not claimed. */
function knownWhen({ read, asks }: LineOffer, now: Date): string {
  if (!asks) return scheduleWords(heardSchedule(read, now), now);
  if (read.date || read.repeat) return scheduleWords({ ...heardSchedule(read, now), time: read.time }, now);
  return read.time ? clockTime(parseTimeMinutes(read.time) ?? 0) : '';
}

const asksFor = ({ asks }: LineOffer) => asks && (asks.slips[0]?.kind === 'time' ? 'What time?' : 'Which day?');

interface SmartAddProps {
  offers: readonly OfferedLine[];
  readAgain: (offer: OfferedLine) => LineOffer | null;
  onAnswer: (key: string, isYes: boolean) => void;
  noteId: string;
  noteTitle: string;
  reminders: readonly ReminderItem[];
  isWriting: boolean;
  onOpenReminders: () => void;
}

/**
 * Lines of the note that read like something to do, with their day and time. They wait here, below the words, and
 * nothing is made before somebody presses. What is missing or can't be right is asked, and only that.
 */
export function SmartAdd({ offers, readAgain, onAnswer, noteId, noteTitle, reminders, isWriting, onOpenReminders }: SmartAddProps) {
  const say = useSay();
  const [asked, setAsked] = useState<string | null>(null);
  const isSaving = useRef(false);
  const whole = useRef<HTMLElement>(null);

  // The button that was pressed is gone with its line. The keyboard goes on to the next one.
  const count = offers.length;
  const wasInside = useRef(false);
  useEffect(() => {
    if (wasInside.current) whole.current?.querySelector<HTMLElement>('.smart-yes')?.focus({ preventScroll: true });
    wasInside.current = false;
  }, [count]);
  const answer = (key: string, isYes: boolean) => {
    wasInside.current = Boolean(whole.current?.contains(document.activeElement));
    onAnswer(key, isYes);
  };

  const save = async (key: string, read: ReadReminder) => {
    if (isSaving.current) return;
    isSaving.current = true;
    const button = pressed();
    const [made] = await createReminders([read], { noteId, noteTitle }).catch(() => []).finally(() => {
      isSaving.current = false;
    });
    if (!made) return say('That was not saved. Your words are still here');
    if (made.schedule?.date) {
      rememberPlanned(made.id, made.schedule.date);
      flyTo(button, made.title, placeInMenu('calendar'));
    }
    answer(key, true);
    const now = new Date();
    say(saysWhen(read) ? `Added ${addWhen(heardSchedule(read, now), now)}` : 'Added to Reminders', {
      undo: () => void removeReminder(made.id),
      also: { label: 'Open', run: onOpenReminders }
    });
  };

  const press = (offer: OfferedLine) => {
    const now = readAgain(offer);
    if (!now) return;
    if (now.asks) setAsked(asked === offer.key ? null : offer.key);
    else void save(offer.key, now.read);
  };

  if (offers.length === 0) return null;
  return (
    <section ref={whole} className="note-after-part smart-add ai-near" aria-label="Smart add">
      <h2 className="section-label">
        <Ai>Smart add</Ai>
      </h2>
      {offers.map((offer) => (
        <SmartLine
          key={offer.key}
          offer={offer}
          isAsked={asked === offer.key}
          isWriting={isWriting}
          reminders={reminders}
          onPress={() => press(offer)}
          onNo={() => answer(offer.key, false)}
          onSave={(read) => void save(offer.key, read)}
          onBack={() => setAsked(null)}
        />
      ))}
    </section>
  );
}

interface SmartLineProps extends Pick<SmartAddProps, 'isWriting' | 'reminders'> {
  offer: OfferedLine;
  isAsked: boolean;
  onPress: () => void;
  onNo: () => void;
  onSave: (read: ReadReminder) => void;
  onBack: () => void;
}

function SmartLine({ offer, isAsked, isWriting, reminders, onPress, onNo, onSave, onBack }: SmartLineProps) {
  const line = useRef<HTMLDivElement>(null);
  const isByKey = useRef(false);
  const [now] = useState(() => new Date());
  const { read, asks, words } = offer;
  const when = knownWhen(offer, now);
  const question = asksFor(offer);
  // While somebody writes, the Tab key belongs to the text.
  const tabIndex = isWriting ? -1 : undefined;

  useEffect(() => {
    if (isAsked && isByKey.current) line.current?.querySelector<HTMLElement>('[data-first-answer]')?.focus({ preventScroll: true });
  }, [isAsked]);

  return (
    <div ref={line} className="smart-line fade-in">
      <div className="smart-words">
        <span className="smart-title">{read.title}</span>
        {when && <span className="smart-when">{when}</span>}
      </div>
      {/* A press with the mouse leaves the cursor in the text. */}
      <div className="smart-answers" onMouseDown={(event) => event.preventDefault()}>
        <button
          type="button"
          className="btn plain is-strong smart-yes"
          aria-label={`${question ?? 'Add a reminder:'} ${read.title}`}
          aria-expanded={asks ? isAsked : undefined}
          title={asks ? undefined : 'Make a reminder of this line'}
          tabIndex={tabIndex}
          onClick={(event) => {
            isByKey.current = event.detail === 0;
            onPress();
          }}
        >
          {question ?? 'Add'}
        </button>
        <button type="button" className="icon-btn" aria-label={`Not a reminder: ${read.title}`} title="Not a reminder" tabIndex={tabIndex} onClick={onNo}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {asks && (
        <Unfold open={isAsked} className="smart-question">
          <SlipQuestion
            slipped={asks}
            now={now}
            reminders={reminders}
            onAnswer={onSave}
            onKeep={() => onSave(readReminder(words, new Date()))}
            // There is always something to do in such a line, so nobody only looks for a day.
            onDay={onBack}
            onBack={() => {
              onBack();
              line.current?.querySelector<HTMLElement>('.smart-yes')?.focus({ preventScroll: true });
            }}
          />
        </Unfold>
      )}
    </div>
  );
}
