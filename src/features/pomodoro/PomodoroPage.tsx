import { useEffect, useState } from 'react';
import { CloudRain, FileText, Settings, Volume2, VolumeX, Waves } from 'lucide-react';
import { m } from 'motion/react';
import { appendFocusLogToNotes } from '../../core/bridge/playgroundBridge';
import { BackButton } from '../../core/ui/BackButton';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { ThemeToggle } from '../../core/theme/ThemeToggle';
import { ProgressRing } from './components/ProgressRing';
import { MODE_LABELS, usePomodoroContext, type PomodoroMode } from './PomodoroContext';

const MODES_ORDER: PomodoroMode[] = ['focus', 'short', 'long'];

export function PomodoroPage({
  onBackHome,
  onOpenNotes
}: {
  onBackHome: () => void;
  onOpenNotes: () => void;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sprintLogged, setSprintLogged] = useState(false);
  const pomo = usePomodoroContext();
  const { highlightedId: highlightedPomo, clearHighlight } = useScrollAndHighlight(
    'pomodoro',
    () => '[data-pomodoro-card="true"]',
    1
  );

  useEffect(() => {
    pomo.applyPendingTaskIfAny();
  }, [pomo.applyPendingTaskIfAny]);

  useEffect(() => {
    if (pomo.lastCompletedSprint) {
      setSprintLogged(false);
    }
  }, [pomo.lastCompletedSprint]);

  useEffect(() => {
    document.title = `${pomo.formattedTime} — ${MODE_LABELS[pomo.currentMode]} · Appu's Pomodoro App`;
  }, [pomo.currentMode, pomo.formattedTime]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        pomo.toggleStartPause();
      } else if (e.key === 'r' || e.key === 'R') {
        pomo.resetTimer();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pomo]);

  const cyclePos = pomo.completedFocusSessions % 4;

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="w-full flex flex-col items-center"
      aria-label="Appu's Pomodoro App"
    >
      <div className="pomodoro-topbar">
        <BackButton label="Karthik's Playground" variant="surface" onClick={onBackHome} />
        <ThemeToggle service="pomodoro" variant="surface" />
      </div>

      <main
        data-pomodoro-card="true"
        onPointerEnter={() => {
          if (highlightedPomo) clearHighlight();
        }}
        onMouseEnter={() => {
          if (highlightedPomo) clearHighlight();
        }}
        className={`app${highlightedPomo ? ' rainbow-highlight' : ''}`}
      >
        <header className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5 font-bold text-[1.05rem] tracking-tight">
            <span className="brand-dot" aria-hidden="true" />
            <h1>Appu&apos;s Pomodoro App</h1>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="icon-btn"
              aria-pressed={pomo.ambientMode !== 'off'}
              title={
                pomo.ambientMode === 'off'
                  ? 'Ambient audio: Off'
                  : pomo.ambientMode === 'rain'
                    ? 'Ambient audio: Rain'
                    : 'Ambient audio: Brown Noise'
              }
              aria-label="Toggle ambient focus soundscape"
              onClick={pomo.cycleAmbientMode}
            >
              {pomo.ambientMode === 'brown' ? <Waves size={16} /> : <CloudRain size={16} />}
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-pressed={pomo.soundEnabled}
              title={pomo.soundEnabled ? 'Mute finish chime' : 'Enable finish chime'}
              aria-label="Toggle completion chime"
              onClick={() => pomo.setSoundEnabled((v) => !v)}
            >
              {pomo.soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-expanded={settingsOpen}
              title="Timer settings"
              aria-label="Timer settings"
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <Settings size={16} />
            </button>
          </div>
        </header>

        <div className="mode-tabs" role="tablist" aria-label="Timer mode">
          {MODES_ORDER.map((mode) => {
            const active = pomo.currentMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={active}
                data-mode={mode}
                onClick={() => {
                  if (!active) pomo.switchMode(mode);
                }}
                className={`mode-tab${active ? ' active' : ''}`}
              >
                {MODE_LABELS[mode]}
              </button>
            );
          })}
        </div>

        <ProgressRing
          totalSeconds={pomo.totalSeconds}
          remainingSeconds={pomo.remainingSeconds}
          formattedTime={pomo.formattedTime}
          statusText={pomo.statusText}
        />

        <div className="flex items-center justify-center gap-2.5 mb-5.5">
          <button
            id="startPauseBtn"
            type="button"
            onClick={pomo.toggleStartPause}
            className="btn-primary active:scale-[0.97]"
          >
            {pomo.primaryBtnText}
          </button>
          <button
            id="resetBtn"
            type="button"
            onClick={pomo.resetTimer}
            className="btn-secondary active:scale-[0.97]"
          >
            Reset
          </button>
          <button
            id="skipBtn"
            type="button"
            onClick={() => pomo.advanceSession(false)}
            className="btn-secondary active:scale-[0.97]"
          >
            Skip
          </button>
        </div>

        <div className="mb-4.5">
          <input
            type="text"
            maxLength={80}
            value={pomo.taskLabel}
            onChange={(e) => pomo.setTaskLabel(e.target.value)}
            placeholder="What are you focusing on?"
            aria-label="Current focus task"
            className="task-input"
          />
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-[var(--border)] text-[0.84rem] text-[var(--text-muted)]">
          <div className="flex items-center gap-1.5" aria-label="Cycle progress">
            {[0, 1, 2, 3].map((idx) => (
              <span
                key={idx}
                className={`cycle-dot${idx < cyclePos ? ' filled' : ''}`}
              />
            ))}
          </div>
          <span>
            {pomo.todayFocusSessions > 0
              ? `Today: ${pomo.todayFocusMinutes}m (${pomo.todayFocusSessions})`
              : `${pomo.completedFocusSessions} ${pomo.completedFocusSessions === 1 ? 'session' : 'sessions'} completed`}
          </span>
        </div>

        {pomo.lastCompletedSprint && (
          <div className="mt-3 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] flex items-center justify-between gap-2 text-[0.8rem]">
            {!sprintLogged ? (
              <>
                <span className="text-[var(--text-muted)] truncate">
                  Sprint done &mdash; save to Daily Focus Log?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!pomo.lastCompletedSprint) return;
                      await appendFocusLogToNotes(
                        pomo.lastCompletedSprint.taskLabel,
                        pomo.lastCompletedSprint.minutes
                      );
                      setSprintLogged(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white font-semibold cursor-pointer border-none"
                  >
                    <FileText size={12} aria-hidden="true" />
                    <span>Log to Notes</span>
                  </button>
                  <button
                    type="button"
                    onClick={pomo.clearLastCompletedSprint}
                    aria-label="Dismiss focus log prompt"
                    className="px-1.5 py-1 text-[var(--text-muted)] hover:text-[var(--text)] bg-transparent border-none cursor-pointer"
                  >
                    &times;
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-[var(--text)] font-medium">
                  Saved to Daily Focus Log
                </span>
                <button
                  type="button"
                  onClick={onOpenNotes}
                  className="text-[var(--accent)] font-semibold bg-transparent border-none cursor-pointer underline"
                >
                  Open Notes &rarr;
                </button>
              </>
            )}
          </div>
        )}

        {settingsOpen && (
          <section
            aria-label="Timer settings"
            className="mt-4 pt-4 border-t border-[var(--border)] flex flex-col gap-3"
          >
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label
                  htmlFor="focusMinutes"
                  className="block text-[0.75rem] font-semibold text-[var(--text-muted)] mb-1"
                >
                  Focus (min)
                </label>
                <input
                  id="focusMinutes"
                  type="number"
                  min={1}
                  max={90}
                  value={pomo.durations.focus}
                  onChange={(e) => pomo.updateDuration('focus', e.target.value, 25)}
                  className="w-full border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] text-[0.9rem] px-2.5 py-1.5 rounded-lg outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label
                  htmlFor="shortMinutes"
                  className="block text-[0.75rem] font-semibold text-[var(--text-muted)] mb-1"
                >
                  Short (min)
                </label>
                <input
                  id="shortMinutes"
                  type="number"
                  min={1}
                  max={30}
                  value={pomo.durations.short}
                  onChange={(e) => pomo.updateDuration('short', e.target.value, 5)}
                  className="w-full border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] text-[0.9rem] px-2.5 py-1.5 rounded-lg outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label
                  htmlFor="longMinutes"
                  className="block text-[0.75rem] font-semibold text-[var(--text-muted)] mb-1"
                >
                  Long (min)
                </label>
                <input
                  id="longMinutes"
                  type="number"
                  min={1}
                  max={60}
                  value={pomo.durations.long}
                  onChange={(e) => pomo.updateDuration('long', e.target.value, 15)}
                  className="w-full border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] text-[0.9rem] px-2.5 py-1.5 rounded-lg outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-[0.85rem] text-[var(--text)]">
              <label htmlFor="autoStartCheck">Auto-start next session</label>
              <input
                id="autoStartCheck"
                type="checkbox"
                checked={pomo.autoStart}
                onChange={(e) => pomo.setAutoStart(e.target.checked)}
              />
            </div>
          </section>
        )}
      </main>

      <p className="mt-3.5 text-[0.76rem] text-[var(--text-muted)] text-center">
        <kbd>Space</kbd> Start / Pause · <kbd>R</kbd> Reset
      </p>
    </m.section>
  );
}
