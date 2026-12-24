import { BellOff, CalendarDays, List, Rows3, Trash2 } from 'lucide-react';
import { ExportChoices } from '../../../core/export/ExportChoices';
import { FindBox } from '../../../core/ui/FindBox';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { PageHeader } from '../../../core/ui/PageHeader';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { ReminderFilters } from '../hooks/useReminderFilters';
import { AlertsControls, DesktopAlertsHelp } from './AlertsControls';
import { useReminderAlerts } from './ReminderAlertsContext';
import type { ReminderDisplayMode } from './ReminderResults';

const LAYOUTS = [
  { id: 'list', label: 'List', Icon: List },
  { id: 'agenda', label: 'Calendar', Icon: CalendarDays }
] as const;

/**
 * The top line: the title, how many there are, finding, list or calendar, and the menu of the page
 * with alerts, the weekly mirror, the Recycle Bin and downloads.
 */
export function RemindersHeader({
  filters,
  displayMode,
  onDisplayMode,
  activeCount,
  doneCount,
  sampleReminder,
  alertsHelpOpen,
  onAlertsHelp,
  mirrorOpen,
  onMirror,
  binCount,
  onOpenBin
}: {
  filters: ReminderFilters;
  displayMode: ReminderDisplayMode;
  onDisplayMode: (mode: ReminderDisplayMode) => void;
  activeCount: number;
  doneCount: number;
  /** A real reminder to preview with "Test alert", when there is one. */
  sampleReminder?: ReminderItem;
  alertsHelpOpen: boolean;
  onAlertsHelp: (open: boolean) => void;
  mirrorOpen: boolean;
  onMirror: (open: boolean) => void;
  binCount: number;
  /** The bin also stands below the list, but the end of a long one is far away. */
  onOpenBin: () => void;
}) {
  const { alertsEnabled, toggleAlertsMuted } = useReminderAlerts();

  return (
    <PageHeader title="Reminders">
      {activeCount + doneCount > 0 && (
        <span className={`rem-numbers${activeCount > 99 ? ' is-long' : ''}`}>
          {activeCount} active{doneCount > 0 && <span className="rem-long"> · {doneCount} done</span>}
        </span>
      )}
      {filters.canSearch && (
        <FindBox value={filters.searchQuery} onChange={filters.setSearchQuery} label="Search reminders" />
      )}
      <div className="seg is-icons" role="group" aria-label="Reminders layout">
        {LAYOUTS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={displayMode === id}
            aria-label={label}
            title={label}
            onClick={() => onDisplayMode(id)}
          >
            <Icon size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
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
    </PageHeader>
  );
}
