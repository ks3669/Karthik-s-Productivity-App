import type { ReactNode } from 'react';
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
  canDragReorder: boolean;
  showCompleted: boolean;
  onToggleCompleted: () => void;
  renderCard: (item: ReminderItem, mode: CardMode) => ReactNode;
}

export function ReminderResults({
  displayMode, weekOffset, onChangeWeekOffset, onSelectReminder,
  filteredActive, filteredCompleted, hasActive, canDragReorder,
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
      ) : (
        <>
          <div className="reminder-section-label text-[0.78rem] font-bold tracking-[0.06em] uppercase text-[#b9dce8] mx-0.5 mt-1 mb-2.5 flex items-center justify-between">
            <span>Active Reminders</span>
            {canDragReorder && (
              <span className="text-[0.68rem] opacity-70 font-semibold normal-case tracking-normal">
                Drag &#8942;&#8942; to reorder
              </span>
            )}
          </div>

          <div className="flex flex-col gap-3">
            {filteredActive.length === 0 ? (
              <div className="reminder-empty bg-white/5 border border-dashed border-[#b9dce8]/30 rounded-[14px] px-4 py-5 text-center text-[#b9dce8] text-[0.9rem]">
                {!hasActive
                  ? 'All caught up! Add a primary reminder above.'
                  : 'No reminders match this filter.'}
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {filteredActive.map((rem) => renderCard(rem, 'active'))}
              </AnimatePresence>
            )}
          </div>
        </>
      )}

      {filteredCompleted.length > 0 && (
        <div className="completed-drawer mt-5.5 pt-3.5 border-t border-[#b9dce8]/20">
          <button
            type="button"
            aria-expanded={showCompleted}
            onClick={onToggleCompleted}
            className="completed-toggle w-full bg-transparent border-none text-[#b9dce8] text-[0.8rem] font-bold tracking-[0.05em] uppercase flex items-center justify-between cursor-pointer pt-1 pb-2.5 px-0.5"
          >
            <span>
              Completed ({filteredCompleted.length}) · click checkbox to restore
            </span>
            <span>{showCompleted ? 'Hide' : 'Show'}</span>
          </button>

          {showCompleted && (
            <div className="flex flex-col gap-3">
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
