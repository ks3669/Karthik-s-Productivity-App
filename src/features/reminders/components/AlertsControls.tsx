import { Bell, BellOff, BellPlus, BellRing, ChevronDown, X } from 'lucide-react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { getDesktopAlertsState } from '../utils/alertPlan';
import { useReminderAlerts } from './ReminderAlertsContext';
import './alerts.css';

const HELP_ID = 'desktop-alerts-help';

/**
 * The alert lines in the menu of the Reminders page. Alerts inside the app work for everyone, so
 * everyone gets the mute line. Desktop alerts are an extra the browser decides on.
 */
export function AlertsControls({
  sampleReminder,
  helpOpen,
  onToggleHelp
}: {
  /** A real reminder to preview with "Test alert", when there is one. */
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
        title={
          alertsEnabled
            ? 'Alerts pop up here in the app. Click to mute'
            : 'Alerts are muted. Click to turn them back on'
        }
        className="menu-item"
      >
        {alertsEnabled ? <Bell size={16} aria-hidden="true" /> : <BellOff size={16} aria-hidden="true" />}
        <span>
          {alertsEnabled ? (macBridgeConnected ? 'Mac alerts on' : 'Alerts on') : 'Alerts muted'}
        </span>
      </button>
      <button type="button" onClick={() => triggerTestAlert(sampleReminder)} className="menu-item">
        <BellRing size={16} aria-hidden="true" />
        <span>Test alert</span>
      </button>
      {alertsEnabled && desktop === 'ask' && (
        <button
          type="button"
          onClick={() => void enableAlerts()}
          title="Also get alerts when this tab is hidden"
          className="menu-item"
        >
          <BellPlus size={16} aria-hidden="true" />
          <span>Enable desktop alerts</span>
        </button>
      )}
      {alertsEnabled && desktop === 'blocked' && (
        <button
          type="button"
          onClick={onToggleHelp}
          aria-expanded={helpOpen}
          aria-controls={HELP_ID}
          className="menu-item"
        >
          <BellOff size={16} aria-hidden="true" />
          <span>Desktop alerts blocked</span>
          <ChevronDown size={15} aria-hidden="true" className="alert-help-sign" />
        </button>
      )}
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
    <div id={HELP_ID} role="note" className="alert-help fade-in">
      <p>
        Your browser is blocking desktop alerts for this site. You still get alerts here in the app
        while it is open. To also get them when this tab is hidden, open the site settings next to
        the web address, set Notifications to Allow, then reload this page.
      </p>
      <button type="button" className="icon-btn" aria-label="Close desktop alerts help" data-tooltip="Close" onClick={onClose}>
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
