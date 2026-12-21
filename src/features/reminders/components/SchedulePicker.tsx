import { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock, Repeat, X } from 'lucide-react';
import { m } from 'motion/react';
import type { CustomRepeatUnit, ReminderSchedule, RepeatFrequency } from '../../../domain/reminders/types';
import {
  buildCalendarDays,
  createEmptySchedule,
  formatScheduleSummary,
  MINI_WEEKDAYS,
  MONTH_NAMES,
  parseIsoDate,
  toIsoDate
} from '../../../domain/reminders/schedule';

interface SchedulePickerProps {
  value: ReminderSchedule | null;
  onChange: (next: ReminderSchedule) => void;
  onClear: () => void;
  onClose: () => void;
}

const REPEAT_OPTIONS: Array<{ id: RepeatFrequency; label: string }> = [
  { id: 'none', label: 'Once' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekdays', label: 'Weekdays' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
  { id: 'custom', label: 'Custom' }
];

const QUICK_TIMES = [
  { label: '9:00 AM', value: '09:00' },
  { label: '1:00 PM', value: '13:00' },
  { label: '6:00 PM', value: '18:00' },
  { label: '9:00 PM', value: '21:00' }
];

export function SchedulePicker({
  value,
  onChange,
  onClear,
  onClose
}: SchedulePickerProps) {
  const current = value ?? createEmptySchedule();
  const today = useMemo(() => new Date(), []);
  const todayIso = toIsoDate(today);

  const initialViewDate = current.date ? parseIsoDate(current.date) : today;
  const [viewYear, setViewYear] = useState(initialViewDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialViewDate.getMonth());

  const yearOptions = useMemo(() => {
    const baseYear = today.getFullYear();
    const list: number[] = [];
    for (let y = baseYear - 1; y <= baseYear + 10; y++) {
      list.push(y);
    }
    if (!list.includes(viewYear)) {
      list.push(viewYear);
      list.sort((a, b) => a - b);
    }
    return list;
  }, [today, viewYear]);

  const calendarCells = useMemo(
    () => buildCalendarDays(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const applyPatch = (patch: Partial<ReminderSchedule>) => {
    onChange({ ...current, ...patch });
  };

  const applyQuickDate = (daysFromToday: number) => {
    const target = new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysFromToday);
    setViewYear(target.getFullYear());
    setViewMonth(target.getMonth());
    applyPatch({ date: toIsoDate(target) });
  };

  const applyWeekendPreset = () => {
    const day = today.getDay();
    const daysUntilSaturday = day === 6 ? 7 : (6 - day + 7) % 7 || 6;
    applyQuickDate(daysUntilSaturday);
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const handleRepeatSelect = (repeat: RepeatFrequency) => {
    const patch: Partial<ReminderSchedule> = { repeat };
    if (repeat !== 'none' && !current.date) {
      patch.date = todayIso;
    }
    if (repeat === 'weekly' && (!current.weeklyDays || current.weeklyDays.length === 0)) {
      const refDate = current.date ? parseIsoDate(current.date) : today;
      patch.weeklyDays = [refDate.getDay()];
    }
    applyPatch(patch);
  };

  const toggleWeeklyDay = (dayIdx: number) => {
    const existing = current.weeklyDays ?? [];
    const next = existing.includes(dayIdx)
      ? existing.filter((d) => d !== dayIdx)
      : [...existing, dayIdx].sort((a, b) => a - b);
    applyPatch({ weeklyDays: next });
  };

  const summary = formatScheduleSummary(current);

  return (
    <m.div
      initial={{ opacity: 0, y: -6, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.99 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      className="schedule-panel"
      role="dialog"
      aria-label="Schedule reminder"
    >
      {/* Quick Lazy Presets */}
      <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--sched-border)] flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[0.72rem] font-bold uppercase tracking-wider opacity-70 mr-1">
            Quick:
          </span>
          <button type="button" className="sched-chip" onClick={() => applyQuickDate(0)}>
            Today
          </button>
          <button type="button" className="sched-chip" onClick={() => applyQuickDate(1)}>
            Tomorrow
          </button>
          <button type="button" className="sched-chip" onClick={applyWeekendPreset}>
            This Weekend
          </button>
          <button type="button" className="sched-chip" onClick={() => applyQuickDate(7)}>
            Next Week
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close schedule picker"
          className="sched-close-btn"
        >
          <X size={15} />
        </button>
      </div>

      {/* Main Two-Column All-In-One Body */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left: Full Date / Month / Year Calendar */}
        <div className="sched-box min-w-0">
          <div className="flex items-center justify-between gap-1.5 mb-2.5 flex-wrap">
            <div className="flex items-center gap-1.5 text-[0.78rem] font-bold uppercase tracking-wider opacity-80">
              <Calendar size={13} aria-hidden="true" />
              <span>Date</span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous month"
                className="sched-nav-btn"
                onClick={() => shiftMonth(-1)}
              >
                <ChevronLeft size={14} />
              </button>

              <select
                aria-label="Select month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="sched-select"
              >
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={idx}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="sched-select"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-label="Next month"
                className="sched-nav-btn"
                onClick={() => shiftMonth(1)}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[0.7rem] font-bold opacity-60 mb-1">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell) {
                return <span key={`empty_${idx}`} className="h-7" />;
              }
              const iso = toIsoDate(cell);
              const isSelected = current.date === iso;
              const isToday = iso === todayIso;

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => applyPatch({ date: isSelected ? null : iso })}
                  className={`cal-day${isSelected ? ' selected' : ''}${isToday ? ' today' : ''}`}
                  aria-label={iso}
                  aria-pressed={isSelected}
                >
                  {cell.getDate()}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Time + Frequency / Recurring */}
        <div className="flex flex-col gap-3">
          {/* Time Section */}
          <div className="sched-box">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-[0.78rem] font-bold uppercase tracking-wider opacity-80">
                <Clock size={13} aria-hidden="true" />
                <span>Time</span>
              </div>
              {current.time && (
                <button
                  type="button"
                  className="text-[0.72rem] font-semibold opacity-75 hover:opacity-100 underline cursor-pointer bg-transparent border-none text-inherit"
                  onClick={() => applyPatch({ time: null })}
                >
                  Clear time
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 mb-2">
              {QUICK_TIMES.map((qt) => {
                const active = current.time === qt.value;
                return (
                  <button
                    key={qt.value}
                    type="button"
                    className={`sched-chip${active ? ' active' : ''}`}
                    onClick={() => applyPatch({ time: active ? null : qt.value })}
                  >
                    {qt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="schedExactTime" className="text-[0.76rem] font-semibold opacity-75">
                Exact:
              </label>
              <input
                id="schedExactTime"
                type="time"
                value={current.time ?? ''}
                onChange={(e) => applyPatch({ time: e.target.value || null })}
                className="sched-time-input"
              />
            </div>
          </div>

          {/* Frequency / Repeat Section */}
          <div className="sched-box flex-1">
            <div className="flex items-center gap-1.5 text-[0.78rem] font-bold uppercase tracking-wider opacity-80 mb-2">
              <Repeat size={13} aria-hidden="true" />
              <span>Frequency</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {REPEAT_OPTIONS.map((opt) => {
                const active = current.repeat === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`sched-chip${active ? ' active' : ''}`}
                    onClick={() => handleRepeatSelect(opt.id)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {current.repeat === 'weekly' && (
              <div className="mt-2.5 pt-2 border-t border-[var(--sched-border)]">
                <div className="text-[0.72rem] font-semibold opacity-75 mb-1.5">
                  Repeat on days:
                </div>
                <div className="flex items-center gap-1">
                  {MINI_WEEKDAYS.map((letter, idx) => {
                    const active = (current.weeklyDays ?? []).includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => toggleWeeklyDay(idx)}
                        className={`sched-day-pill${active ? ' active' : ''}`}
                        aria-pressed={active}
                      >
                        {letter}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {current.repeat === 'custom' && (
              <div className="mt-2.5 pt-2 border-t border-[var(--sched-border)] flex items-center gap-2 flex-wrap">
                <span className="text-[0.78rem] font-semibold opacity-80">Every</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={current.customEvery ?? 2}
                  onChange={(e) =>
                    applyPatch({ customEvery: Math.max(1, parseInt(e.target.value, 10) || 1) })
                  }
                  aria-label="Custom repeat interval"
                  className="sched-num-input"
                />
                <select
                  value={current.customUnit ?? 'days'}
                  onChange={(e) => applyPatch({ customUnit: e.target.value as CustomRepeatUnit })}
                  aria-label="Custom repeat unit"
                  className="sched-select"
                >
                  <option value="days">days</option>
                  <option value="weeks">weeks</option>
                  <option value="months">months</option>
                  <option value="years">years</option>
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer Summary & Actions */}
      <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-[var(--sched-border)] flex-wrap">
        <span className="text-[0.8rem] font-semibold opacity-90">
          {summary ? `Scheduled: ${summary}` : 'No schedule selected (optional)'}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onClear();
            }}
            className="sched-clear-btn"
          >
            Clear
          </button>
          <button type="button" onClick={onClose} className="sched-done-btn">
            Done
          </button>
        </div>
      </div>
    </m.div>
  );
}
