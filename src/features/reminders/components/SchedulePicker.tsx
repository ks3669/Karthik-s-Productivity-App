import { useId, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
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
import './when.css';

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

/** Picks a day, a time and a repeat. Everything is optional and saved as it is pressed. */
export function SchedulePicker({
  value,
  onChange,
  onClear,
  onClose
}: SchedulePickerProps) {
  const current = value ?? createEmptySchedule();
  const today = useMemo(() => new Date(), []);
  const todayIso = toIsoDate(today);
  const timeId = useId();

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
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      className="card sched"
      role="dialog"
      aria-label="Schedule reminder"
    >
      <div className="sched-quick">
        <button type="button" className="chip chip-fill" onClick={() => applyQuickDate(0)}>
          Today
        </button>
        <button type="button" className="chip chip-fill" onClick={() => applyQuickDate(1)}>
          Tomorrow
        </button>
        <button type="button" className="chip chip-fill" onClick={applyWeekendPreset}>
          This weekend
        </button>
        <button type="button" className="chip chip-fill" onClick={() => applyQuickDate(7)}>
          Next week
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close schedule picker"
          title="Close"
          className="icon-btn ms-auto"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="sched-body">
        <div>
          <div className="sched-month">
            <select
              aria-label="Select month"
              value={viewMonth}
              onChange={(e) => setViewMonth(Number(e.target.value))}
              className="sched-select"
            >
              {MONTH_NAMES.map((name, idx) => (
                <option key={name} value={idx}>
                  {name}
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
              aria-label="Previous month"
              title="Previous month"
              className="icon-btn ms-auto"
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next month"
              title="Next month"
              className="icon-btn"
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="sched-days">
            {MINI_WEEKDAYS.map((letter, idx) => (
              <span key={idx} className="sched-dow" aria-hidden="true">
                {letter}
              </span>
            ))}
            {calendarCells.map((cell, idx) => {
              if (!cell) {
                return <span key={`empty_${idx}`} />;
              }
              const iso = toIsoDate(cell);
              const isSelected = current.date === iso;

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => applyPatch({ date: isSelected ? null : iso })}
                  className={`sched-day${iso === todayIso ? ' is-today' : ''}`}
                  aria-label={iso}
                  aria-pressed={isSelected}
                >
                  {cell.getDate()}
                </button>
              );
            })}
          </div>
        </div>

        <div className="sched-side">
          <div>
            <div className="section-label sched-label">
              <label htmlFor={timeId}>Time</label>
              {current.time && (
                <button type="button" className="link-btn" onClick={() => applyPatch({ time: null })}>
                  Clear time
                </button>
              )}
            </div>
            <div className="sched-chips">
              {QUICK_TIMES.map((qt) => {
                const active = current.time === qt.value;
                return (
                  <button
                    key={qt.value}
                    type="button"
                    className="chip chip-fill"
                    aria-pressed={active}
                    onClick={() => applyPatch({ time: active ? null : qt.value })}
                  >
                    {qt.label}
                  </button>
                );
              })}
            </div>
            <input
              id={timeId}
              type="time"
              value={current.time ?? ''}
              onChange={(e) => applyPatch({ time: e.target.value || null })}
              className="field sched-time"
            />
          </div>

          <div>
            <div className="section-label sched-label">Repeat</div>
            <div className="sched-chips">
              {REPEAT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="chip chip-fill"
                  aria-pressed={current.repeat === opt.id}
                  onClick={() => handleRepeatSelect(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {current.repeat === 'weekly' && (
              <div className="sched-week" role="group" aria-label="Repeat on days">
                {MINI_WEEKDAYS.map((letter, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => toggleWeeklyDay(idx)}
                    className="sched-day"
                    aria-pressed={(current.weeklyDays ?? []).includes(idx)}
                  >
                    {letter}
                  </button>
                ))}
              </div>
            )}

            {current.repeat === 'custom' && (
              <div className="sched-custom">
                <span>Every</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={current.customEvery ?? 2}
                  onChange={(e) =>
                    applyPatch({ customEvery: Math.max(1, parseInt(e.target.value, 10) || 1) })
                  }
                  aria-label="Custom repeat interval"
                  className="field"
                />
                <select
                  value={current.customUnit ?? 'days'}
                  onChange={(e) => applyPatch({ customUnit: e.target.value as CustomRepeatUnit })}
                  aria-label="Custom repeat unit"
                  className="field"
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

      <div className="sched-foot">
        <span className={summary ? '' : 'hint'}>{summary || 'No date yet'}</span>
        <button type="button" onClick={onClear} className="btn btn-ghost">
          Clear
        </button>
        <button type="button" onClick={onClose} className="btn">
          Done
        </button>
      </div>
    </m.div>
  );
}
