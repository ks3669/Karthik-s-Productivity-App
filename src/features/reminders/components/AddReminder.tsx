import { useRef, type ReactNode } from 'react';
import { CalendarClock, Mic, Square, X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { Notice } from '../../../core/ui/Notice';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';
import { REMINDER_CATEGORY_LABELS } from '../../../domain/reminders/types';
import type { ReminderDraft } from '../hooks/useReminderDraft';
import { getDesktopAlertsState } from '../utils/alertPlan';
import { useReminderAlerts } from './ReminderAlertsContext';
import { SchedulePicker } from './SchedulePicker';
import { TagDropdown } from './TagDropdown';

/** The line to add a reminder, with what was chosen for it, what is suggested, and what came of it. */
export function AddReminder({
  draft,
  children
}: {
  draft: ReminderDraft;
  /** What is suggested for the words while they are typed. */
  children?: ReactNode;
}) {
  const field = useRef<HTMLInputElement>(null);
  const { voice } = draft;
  const hasSchedule = hasActiveSchedule(draft.schedule);
  const hasDraft = Boolean(draft.title.trim()) || hasSchedule;

  return (
    <>
      <form
        className="field-box reminder-composer"
        data-filled={hasDraft}
        onSubmit={(e) => {
          e.preventDefault();
          draft.submit();
          // The Add button leaves with the words, so the keyboard goes on in the field. On a
          // phone that would bring back the letters on the screen.
          if (!window.matchMedia?.('(pointer: coarse)').matches) field.current?.focus();
        }}
      >
        <input
          ref={field}
          type="text"
          maxLength={140}
          value={draft.title}
          onChange={(e) => draft.setTitle(e.target.value)}
          placeholder={
            voice.listening ? 'Listening…' : 'Add a reminder, like “Call the dentist tomorrow 3pm”'
          }
          aria-label="New primary reminder"
        />

        <button
          type="button"
          onClick={() => voice.toggle()}
          aria-pressed={voice.listening}
          aria-label={voice.listening ? 'Stop voice dictation' : 'Dictate reminder by voice'}
          title={
            !voice.supported
              ? 'On-device dictation unavailable in this browser'
              : voice.listening
                ? 'Stop listening'
                : 'Dictate a reminder on this device'
          }
          className={`icon-btn voice-mic-icon-btn${voice.supported ? '' : ' is-unsupported'}`}
        >
          {voice.listening ? <Square size={14} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
        </button>

        <button
          type="button"
          aria-expanded={draft.scheduleOpen}
          aria-label="Schedule reminder date, time and repeat"
          title="Date, time and repeat"
          onClick={() => draft.setScheduleOpen((v) => !v)}
          className={`composer-sched-btn ${hasSchedule ? 'chip is-active' : 'icon-btn'}`}
        >
          <CalendarClock size={hasSchedule ? 15 : 17} aria-hidden="true" />
          {hasSchedule && <span className="truncate">{formatScheduleSummary(draft.schedule)}</span>}
        </button>

        {/* How important it is, and the button to save: only once there is something to save. */}
        {hasDraft && (
          <>
            <TagDropdown value={draft.tag} onChange={draft.setTag} />
            <button type="submit" className="btn btn-primary">
              Add
            </button>
          </>
        )}
      </form>

      {(draft.category || draft.sourceNote) && (
        <div className="rem-picked">
          {draft.category && (
            <span className="chip chip-fill">
              <span className="dot" data-kind={draft.category} aria-hidden="true" />
              {REMINDER_CATEGORY_LABELS[draft.category]}
              <button
                type="button"
                className="rem-picked-clear"
                onClick={draft.clearCategory}
                aria-label="Clear selected category"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </span>
          )}
          {draft.sourceNote && (
            <span className="chip chip-fill">
              <span className="truncate">Linked: {draft.sourceNote.noteTitle}</span>
              <button
                type="button"
                className="rem-picked-clear"
                onClick={() => draft.setSourceNote(null)}
                aria-label="Clear linked note"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </span>
          )}
        </div>
      )}

      <AnimatePresence>
        {draft.scheduleOpen && (
          <SchedulePicker
            value={draft.schedule}
            onChange={(next) => draft.setSchedule(next)}
            onClear={() => draft.setSchedule(null)}
            onClose={() => draft.setScheduleOpen(false)}
          />
        )}
      </AnimatePresence>

      {children}

      <AddNotices draft={draft} />
    </>
  );
}

/** What became of the words that were just added, or are just being spoken. */
function AddNotices({ draft }: { draft: ReminderDraft }) {
  const { permission, alertsEnabled, macBridgeConnected, enableAlerts } = useReminderAlerts();
  const { voice, duplicateNotice, parsedNotice, stepNotice } = draft;
  const canAskForDesktopAlerts =
    alertsEnabled && getDesktopAlertsState(permission, macBridgeConnected) === 'ask';

  return (
    <>
      {duplicateNotice && (
        <Notice onClose={draft.dismissDuplicateNotice} closeLabel="Dismiss duplicate notice">
          {duplicateNotice}
        </Notice>
      )}
      {parsedNotice && (
        <Notice
          onClose={draft.dismissParsedNotice}
          closeLabel="Dismiss schedule confirmation"
          actions={
            <>
              <button type="button" className="btn" onClick={draft.keepOriginalWords}>
                Keep original
              </button>
              {canAskForDesktopAlerts && (
                <button type="button" className="btn btn-ghost" onClick={() => void enableAlerts()}>
                  Enable desktop alerts
                </button>
              )}
            </>
          }
        >
          Saved &ldquo;{parsedNotice.savedTitle}&rdquo;
          {parsedNotice.schedSummary && ` for ${parsedNotice.schedSummary}`}
        </Notice>
      )}
      {stepNotice && (
        <Notice onClose={draft.dismissStepNotice} closeLabel="Dismiss sub-task confirmation">
          Added &ldquo;{stepNotice.childTitle}&rdquo; as a sub-task under &ldquo;
          {stepNotice.parentTitle}&rdquo;
        </Notice>
      )}
      {(voice.listening || voice.error) && (
        <Notice error={Boolean(voice.error)} onClose={voice.error ? voice.clearError : undefined}>
          {voice.error ||
            (voice.interimText
              ? `Hearing: “${voice.interimText}”`
              : 'Listening… say the task and when, like “Pay the bill tomorrow 7pm”')}
        </Notice>
      )}
    </>
  );
}
