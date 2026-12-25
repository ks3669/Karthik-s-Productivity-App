import { MODE_LABELS, usePomodoroContext, type PomodoroMode } from '../PomodoroContext';

const MODES: PomodoroMode[] = ['focus', 'short', 'long'];

/** Focus or a break. Another one sets the clock to its full time and stops it. */
export function ModeSwitch({ className }: { className: string }) {
  const { currentMode, switchMode } = usePomodoroContext();
  return (
    <div className={`seg ${className}`} role="tablist" aria-label="Timer mode">
      {MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="tab"
          aria-selected={mode === currentMode}
          onClick={() => {
            if (mode !== currentMode) switchMode(mode);
          }}
        >
          {MODE_LABELS[mode]}
        </button>
      ))}
    </div>
  );
}
