import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { WeekAgendaView } from './WeekAgendaView';
import { AnimatePresence } from 'motion/react';

export type ReminderDisplayMode = 'list' | 'agenda';
export type CardMode = 'active' | 'agenda' | 'completed';

interface ReminderResultsProps {
  displayMode: ReminderDisplayMode;
  weekOffset: number;
  onChangeWeekOffset: (offset: number) => void;
  onSelectReminder: (id: string) => void;
  filteredActive: ReminderItem[];
  filteredCompleted: ReminderItem[];
  hasActive: boolean;
  showCompleted: boolean;
  onToggleCompleted: () => void;
  renderCard: (item: ReminderItem, mode: CardMode) => ReactNode;
}

export function ReminderResults({
  displayMode, weekOffset, onChangeWeekOffset, onSelectReminder,
  filteredActive, filteredCompleted, hasActive,
  showCompleted, onToggleCompleted, renderCard
}: ReminderResultsProps) {
  return (
    <>
      {displayMode === 'agenda' ? (
        <WeekAgendaView
          reminders={filteredActive}
          weekOffset={weekOffset}
          onChangeWeekOffset={onChangeWeekOffset}
          onSelectReminder={onSelectReminder}
          renderReminderCard={(rem) => renderCard(rem, 'agenda')}
        />
      ) : filteredActive.length === 0 ? (
        <p className="empty">
          {hasActive ? 'No reminders match this filter.' : 'Nothing to do right now. Add a reminder above.'}
        </p>
      ) : (
        <div className="rem-list">
          <AnimatePresence initial={false}>
            {filteredActive.map((rem) => renderCard(rem, 'active'))}
          </AnimatePresence>
        </div>
      )}

      {filteredCompleted.length > 0 && (
        <div className="completed-drawer">
          <button
            type="button"
            aria-expanded={showCompleted}
            onClick={onToggleCompleted}
            className="btn btn-ghost rem-fold"
          >
            <ChevronDown size={15} aria-hidden="true" />
            <span>Completed</span>
            <span className="count">{filteredCompleted.length}</span>
          </button>

          {showCompleted && (
            <div className="rem-list">
              <AnimatePresence initial={false}>
                {filteredCompleted.map((rem) => renderCard(rem, 'completed'))}
              </AnimatePresence>
            </div>
          )}
        </div>
      )}
    </>
  );
}
