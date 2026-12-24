import { BellOff, Rows3 } from 'lucide-react';
import { ExportChoices } from '../../../core/export/ExportChoices';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { PageHeader } from '../../../core/ui/PageHeader';
import type { ReminderItem } from '../../../domain/reminders/types';
import { AlertsControls, DesktopAlertsHelp } from './AlertsControls';
import { useReminderAlerts } from './ReminderAlertsContext';

/** The title of the page and its menu: alerts, the weekly mirror and downloads. */
export function RemindersHeader({
  sampleReminder,
  alertsHelpOpen,
  onAlertsHelp,
  mirrorOpen,
  onMirror
}: {
  /** A real reminder to preview with "Test alert", when there is one. */
  sampleReminder?: ReminderItem;
  alertsHelpOpen: boolean;
  onAlertsHelp: (open: boolean) => void;
  mirrorOpen: boolean;
  onMirror: (open: boolean) => void;
}) {
  const { alertsEnabled, toggleAlertsMuted } = useReminderAlerts();

  return (
    <PageHeader title="Reminders">
      {!alertsEnabled && (
        <button
          type="button"
          className="icon-btn"
          onClick={toggleAlertsMuted}
          aria-label="Turn alerts back on"
          title="Alerts are muted. Turn them back on"
        >
          <BellOff size={17} aria-hidden="true" />
        </button>
      )}
      <MoreMenu label="More">
        {(close) => (
          <>
            <AlertsControls
              sampleReminder={sampleReminder}
              helpOpen={alertsHelpOpen}
              onToggleHelp={() => onAlertsHelp(!alertsHelpOpen)}
            />
            {alertsHelpOpen && <DesktopAlertsHelp onClose={() => onAlertsHelp(false)} />}
            <div className="menu-line" />
            <button
              type="button"
              className="menu-item"
              aria-pressed={mirrorOpen}
              onClick={() => {
                onMirror(!mirrorOpen);
                close();
              }}
            >
              <Rows3 size={16} aria-hidden="true" />
              <span>Weekly Mirror</span>
            </button>
            <div className="menu-line" />
            <ExportChoices label="Download all reminders" scope="reminders" onDone={close} />
          </>
        )}
      </MoreMenu>
    </PageHeader>
  );
}
