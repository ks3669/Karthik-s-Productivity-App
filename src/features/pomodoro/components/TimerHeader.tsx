import { useEffect, useRef } from 'react';
import { CloudRain, SlidersHorizontal, VolumeX, Waves } from 'lucide-react';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { PageHeader } from '../../../core/ui/PageHeader';
import { useSay } from '../../../core/ui/useSay';
import { usePomodoroContext } from '../PomodoroContext';
import { FullScreen } from './FullScreen';
import { ModeSwitch } from './ModeSwitch';
import { TimerOptions } from './TimerOptions';
import { ViewMenu } from './ViewMenu';

const SOUNDS = { off: 'Off', rain: 'Rain', brown: 'Brown noise' } as const;

/**
 * The name of the page with the switch, the sound in the background and the few settings beside it. In the
 * scene there is no menu around the page, so the way back stands where the name was.
 */
export function TimerHeader({ onBackHome }: { onBackHome: () => void }) {
  const { view, ambientMode, cycleAmbientMode, soundEnabled, setSoundEnabled } = usePomodoroContext();
  const isScene = view === 'scene';
  const say = useSay();

  // A finger gets no hint, and rain and brown noise are not easy to tell apart. So the name is said.
  const heard = useRef(ambientMode);
  useEffect(() => {
    if (heard.current === ambientMode) return;
    heard.current = ambientMode;
    say(ambientMode === 'off' ? 'Background sound is off' : `In the background: ${SOUNDS[ambientMode].toLowerCase()}`);
  }, [ambientMode, say]);

  return (
    <PageHeader
      title={isScene ? <span className="sr-only">Focus Timer</span> : 'Focus Timer'}
      back={isScene ? { label: 'Home', onClick: onBackHome } : undefined}
    >
      <ModeSwitch className="timer-modes-above" />
      <ViewMenu />
      <button
        type="button"
        className="icon-btn"
        aria-pressed={ambientMode !== 'off'}
        title={`Background sound: ${SOUNDS[ambientMode]}`}
        aria-label="Toggle ambient focus soundscape"
        onClick={cycleAmbientMode}
      >
        {ambientMode === 'brown' ? <Waves size={17} aria-hidden="true" /> : <CloudRain size={17} aria-hidden="true" />}
      </button>
      {!soundEnabled && (
        <button
          type="button"
          className="icon-btn"
          aria-label="Turn the chime back on"
          title="The chime at the end is off. Turn it back on"
          onClick={() => {
            setSoundEnabled(true);
            say('The chime is back on');
          }}
        >
          <VolumeX size={17} aria-hidden="true" />
        </button>
      )}
      <MoreMenu label="Timer settings" icon={<SlidersHorizontal size={17} aria-hidden="true" />}>
        {() => <TimerOptions />}
      </MoreMenu>
      {isScene && <FullScreen />}
    </PageHeader>
  );
}
