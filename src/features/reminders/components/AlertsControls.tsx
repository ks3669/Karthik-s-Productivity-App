import { Bell, BellOff, BellPlus, X } from 'lucide-react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { getDesktopAlertsState } from '../utils/alertPlan';
import { useReminderAlerts } from './ReminderAlertsContext';

const HELP_ID = 'desktop-alerts-help';

/**
 * The alert buttons in the Reminders header. Alerts inside the app work for everyone, so
 * everyone gets the mute button. Desktop alerts are an extra the browser decides on.
 */
export function AlertsControls({
  sampleReminder,
  helpOpen,
  onToggleHelp
}: {
  /** A real reminder to preview with "Test Alert", when there is one. */
  sampleReminder?: ReminderItem;
  helpOpen: boolean;
  onToggleHelp: () => void;
}) {
  const {
    permission,
    alertsEnabled,
    macBridgeConnected,
    enableAlerts,
    toggleAlertsMuted,
    triggerTestAlert
  } = useReminderAlerts();
  const desktop = getDesktopAlertsState(permission, macBridgeConnected);

  return (
    <>
      <button
        type="button"
        onClick={toggleAlertsMuted}
        aria-pressed={alertsEnabled}
        data-tooltip={
          alertsEnabled
            ? 'Alerts pop up here in the app. Click to mute'
            : 'Alerts are muted. Click to turn them back on'
        }
        className={`alerts-pill-btn${alertsEnabled ? ' active' : ''}`}
      >
        {alertsEnabled ? (
          <Bell size={13} aria-hidden="true" />
        ) : (
          <BellOff size={13} aria-hidden="true" />
        )}
        <span>
          {alertsEnabled ? (macBridgeConnected ? 'Mac Alerts On' : 'Alerts On') : 'Alerts Muted'}
        </span>
      </button>
      {alertsEnabled && desktop === 'ask' && (
        <button
          type="button"
          onClick={() => void enableAlerts()}
          data-tooltip="Also get alerts when this tab is hidden"
          className="alerts-pill-btn"
        >
          <BellPlus size={13} aria-hidden="true" />
          <span>Enable Desktop Alerts</span>
        </button>
      )}
      {alertsEnabled && desktop === 'blocked' && (
        <button
          type="button"
          onClick={onToggleHelp}
          aria-expanded={helpOpen}
          aria-controls={HELP_ID}
          className="alerts-pill-btn"
        >
          <BellOff size={13} aria-hidden="true" />
          <span>Desktop Alerts Blocked</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => triggerTestAlert(sampleReminder)}
        data-tooltip="Preview alert"
        className="alerts-test-btn"
      >
        Test Alert
      </button>
    </>
  );
}

/** Says why desktop alerts are missing and how to get them back. Code cannot unblock them. */
export function DesktopAlertsHelp({ onClose }: { onClose: () => void }) {
  const { permission, alertsEnabled, macBridgeConnected } = useReminderAlerts();
  if (!alertsEnabled || getDesktopAlertsState(permission, macBridgeConnected) !== 'blocked') {
    return null;
  }

  return (
    <div
      id={HELP_ID}
      role="note"
      className="mb-4 -mt-2 flex items-start justify-between gap-3 rounded-xl border border-current/25 px-3.5 py-2.5 text-[0.78rem] leading-relaxed"
    >
      <p>
        <strong>Your browser is blocking desktop alerts for this site.</strong> You still get
        alerts here in the app while it is open. To also get them when this tab is hidden, open
        the site settings next to the web address, set Notifications to Allow, then reload this
        page.
      </p>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close desktop alerts help"
        className="mt-0.5 shrink-0 cursor-pointer opacity-70 hover:opacity-100"
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  );
}
