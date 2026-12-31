import { useRef, type ReactNode } from 'react';
import { CalendarClock, Mic, Plus, Square, X } from 'lucide-react';
import { Notice } from '../../../core/ui/Notice';
import { Unfold } from '../../../core/ui/Unfold';
import { useCloseOutside } from '../../../core/ui/useCloseOutside';
import { addWhen, scheduleWords } from '../../../domain/reminders/inWords';
import { REMINDER_CATEGORY_LABELS, type ReminderItem } from '../../../domain/reminders/types';
import { useNarrow } from '../../../core/ui/useNarrow';
import type { ReminderDraft } from '../hooks/useReminderDraft';
import { getDesktopAlertsState } from '../utils/alertPlan';
import { useReminderAlerts } from './ReminderAlertsContext';
import { SchedulePicker } from './SchedulePicker';
import { KeptTag, TagDropdown } from './TagDropdown';

/** With a finger the field is left alone, or the letters would come up on the screen again. */
const hasKeyboard = () => !window.matchMedia?.('(pointer: coarse)').matches;

/**
 * The white line to add a reminder. While somebody types, its button says what was understood: "Add for
 * tomorrow, 5 PM". So the last look before the press is the check as well, and there is nothing to confirm.
 * The calendar opens in the line itself, and what is suggested for the words stands right below it.
 */
export function AddReminder({
  draft,
  now,
  reminders,
  children
}: {
  draft: ReminderDraft;
  now: Date;
  /** For the calendar, which shows how much is on a day already. */
  reminders?: readonly ReminderItem[];
  children?: ReactNode;
}) {
  const line = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const { voice } = draft;
  const isNarrow = useNarrow();
  const hasWords = draft.title.trim() !== '';
  const when = scheduleWords(draft.when, now);
  const addWords = ['Add', addWhen(draft.when, now)].filter(Boolean).join(' ');

  useCloseOutside(
    draft.scheduleOpen,
    (part) => part === line.current,
    ({ byKey }) => {
      draft.setScheduleOpen(false);
      if (byKey) field.current?.focus();
    }
  );

  return (
    <>
      <form
        ref={line}
        className={`pill reminder-composer${hasWords ? ' has-words' : ''}${draft.scheduleOpen ? ' is-open' : ''}`}
        onSubmit={(event) => {
          event.preventDefault();
          draft.submit();
          if (hasKeyboard()) field.current?.focus();
        }}
        onKeyDown={({ key, currentTarget }) => {
          if (key !== 'Tab' || !draft.scheduleOpen) return;
          // The calendar lies over the list. Whoever leaves it with the keyboard has to see where they are.
          window.setTimeout(() => {
            if (!currentTarget.contains(document.activeElement)) draft.setScheduleOpen(false);
          });
        }}
      >
        <Plus size={18} aria-hidden="true" />
        <input
          ref={field}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          value={draft.title}
          onChange={(event) => draft.write(event.target.value)}
          placeholder={
            voice.listening
              ? 'Listening… like “Pay the bill tomorrow 7pm”'
              : isNarrow
                ? 'Add a reminder'
                : 'Add a reminder, like “Call the dentist tomorrow 3pm”'
          }
          aria-label="New primary reminder"
        />
        {/* The button shows it. Whoever hears the page is told at once, and does not have to go there first. */}
        <span className={`understood sr-only${when ? ' is-on' : ''}`} aria-live="polite">
          {when}
        </span>

        {hasWords ? (
          <TagDropdown value={draft.tag} onChange={draft.setTag} />
        ) : (
          draft.tag !== 'General' && (
            <KeptTag
              value={draft.tag}
              onClear={() => {
                draft.setTag(null);
                if (hasKeyboard()) field.current?.focus();
              }}
            />
          )
        )}
        <button
          type="button"
          onClick={voice.toggle}
          aria-pressed={voice.listening}
          aria-label={voice.listening ? 'Stop voice dictation' : 'Dictate reminder by voice'}
          title={
            !voice.supported
              ? 'On-device dictation unavailable in this browser'
              : voice.listening
                ? 'Stop listening'
                : 'Say it, on this device'
          }
          className={`icon-btn voice-mic-icon-btn${voice.supported ? '' : ' is-unsupported'}`}
        >
          {voice.listening ? <Square size={14} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
        </button>
        <button
          type="button"
          aria-expanded={draft.scheduleOpen}
          aria-label="Schedule reminder date, time and repeat"
          title="Choose a date and a time"
          onClick={() => draft.setScheduleOpen((open) => !open)}
          className="icon-btn"
        >
          <CalendarClock size={17} aria-hidden="true" />
        </button>
        <button type="submit" className="btn btn-primary go" title={when ? addWords : undefined}>
          <span className="truncate">{addWords}</span>
        </button>
        <Unfold open={draft.scheduleOpen}>
          <SchedulePicker
            opensWith="calendar"
            reminders={reminders}
            value={draft.when}
            onChange={draft.setSchedule}
            onClear={() => draft.setSchedule(null)}
            onClose={() => draft.setScheduleOpen(false)}
          />
        </Unfold>
      </form>

      <Unfold open={Boolean(draft.category || draft.sourceNote)} className="rem-taken">
        <div className="rem-picked">
          {draft.category && (
            <span className="tag">
              <i className="dot" data-kind={draft.category} aria-hidden="true" />
              {REMINDER_CATEGORY_LABELS[draft.category]}
              <button
                type="button"
                className="rem-picked-clear"
                onClick={draft.clearCategory}
                aria-label="Clear selected category"
                title="Clear selected category"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </span>
          )}
          {draft.sourceNote && (
            <span className="tag">
              <span className="truncate">Linked: {draft.sourceNote.noteTitle}</span>
              <button
                type="button"
                className="rem-picked-clear"
                onClick={() => draft.setSourceNote(null)}
                aria-label="Clear linked note"
                title="Clear linked note"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </span>
          )}
        </div>
      </Unfold>

      {/* After an answer the letters go on in the line, and Enter adds it. */}
      <div className="rem-offer" onClick={() => hasKeyboard() && field.current?.focus()}>
        {children}
      </div>

      {voice.error && (
        <Notice error onClose={voice.clearError}>
          {voice.error}
        </Notice>
      )}
      {draft.offersAlerts && <AlertsOffer onClose={draft.dismissAlertsOffer} />}
    </>
  );
}

/** Right after a reminder with a day was added: this computer can say when it is time. */
export function AlertsOffer({ onClose }: { onClose: () => void }) {
  const { permission, alertsEnabled, macBridgeConnected, enableAlerts } = useReminderAlerts();
  if (!alertsEnabled || getDesktopAlertsState(permission, macBridgeConnected) !== 'ask') return null;
  return (
    <Notice
      onClose={onClose}
      closeLabel="Not now"
      actions={
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            void enableAlerts();
            onClose();
          }}
        >
          Enable desktop alerts
        </button>
      }
    >
      Should this computer tell you when it is time?
    </Notice>
  );
}
