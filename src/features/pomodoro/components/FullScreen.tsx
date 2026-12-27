import { useEffect, useState } from 'react';
import { Maximize, Minimize } from 'lucide-react';

/** Takes away the bars of the browser as well. An iPhone cannot do that, and there the button is left out. */
export function FullScreen() {
  const [isOn, setIsOn] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const look = () => setIsOn(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', look);
    return () => {
      document.removeEventListener('fullscreenchange', look);
      // The other pages have their own bars and need no whole screen.
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);
  if (!document.fullscreenEnabled) return null;

  const name = isOn ? 'Leave full screen' : 'Full screen';
  const Sign = isOn ? Minimize : Maximize;
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={name}
      title={name}
      // A browser may say no. Then everything stays as it is.
      onClick={() => void (isOn ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
    >
      <Sign size={17} aria-hidden="true" />
    </button>
  );
}
