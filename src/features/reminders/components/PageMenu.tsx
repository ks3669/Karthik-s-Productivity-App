import { BellOff, ListFilter, Rows3, Trash2 } from 'lucide-react';
import { ExportChoices } from '../../../core/export/ExportChoices';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { useReminderLook } from '../hooks/useReminderLook';
import { AlertsControls, DesktopAlertsHelp } from './AlertsControls';
import { useReminderAlerts } from './ReminderAlertsContext';

export interface PageMenuProps {
  filterChoice: ReturnType<typeof useReminderLook>['filterChoice'];
  /** A real reminder to preview with "Test alert", when there is one. */
  sampleReminder?: ReminderItem;
  alertsHelpOpen: boolean;
  onAlertsHelp: (open: boolean) => void;
  mirrorOpen: boolean;
  onMirror: (open: boolean) => void;
  binCount: number;
  onOpenBin: () => void;
}

/** The menu of the list and of the calendar: alerts, the filters, "Your week", the Recycle Bin and downloads. */
export function PageMenu({
  filterChoice, sampleReminder, alertsHelpOpen, onAlertsHelp, mirrorOpen, onMirror, binCount, onOpenBin
}: PageMenuProps) {
  const { alertsEnabled, toggleAlertsMuted } = useReminderAlerts();
  return (
    <>
      {!alertsEnabled && (
        <button
          type="button"
          className="icon-btn rem-muted"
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
            {filterChoice && (
              <button
                type="button"
                className="menu-item"
                aria-pressed={filterChoice.isOpen}
                onClick={() => {
                  filterChoice.open(!filterChoice.isOpen);
                  close();
                }}
              >
                <ListFilter size={16} aria-hidden="true" />
                <span>Filter and sort</span>
              </button>
            )}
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
              <span>Your week</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                close();
                onOpenBin();
              }}
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>Recycle Bin</span>
              {binCount > 0 && <span className="menu-end">{binCount}</span>}
            </button>
            <div className="menu-line" />
            <ExportChoices label="Download all reminders" scope="reminders" onDone={close} />
          </>
        )}
      </MoreMenu>
    </>
  );
}
