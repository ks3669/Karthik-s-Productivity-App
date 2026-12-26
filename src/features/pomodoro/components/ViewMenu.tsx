import { Check, ChevronDown, Sailboat, Timer } from 'lucide-react';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { usePomodoroContext } from '../PomodoroContext';

const VIEWS = [
  { view: 'plain', name: 'Plain', about: 'Only the clock', Sign: Timer },
  { view: 'scene', name: 'Scene', about: 'A boat sails while you focus', Sign: Sailboat }
] as const;

/** How the page looks. The button says which one is on, and the choice stays. */
export function ViewMenu() {
  const { view, setView } = usePomodoroContext();
  const { name } = VIEWS.find((one) => one.view === view)!;
  return (
    <MoreMenu
      label={`View: ${name}`}
      className="btn btn-ghost timer-view"
      icon={
        <>
          <span>
            <span className="timer-view-word">View: </span>
            {name}
          </span>
          <ChevronDown size={15} aria-hidden="true" />
        </>
      }
    >
      {(close) =>
        VIEWS.map(({ view: one, name, about, Sign }) => (
          <button
            key={one}
            type="button"
            className="menu-item"
            aria-pressed={one === view}
            onClick={() => {
              setView(one);
              close();
            }}
          >
            <Sign size={16} aria-hidden="true" />
            <span>
              {name}
              <small className="timer-view-about">{about}</small>
            </span>
            {one === view && <Check size={16} className="timer-view-on" aria-hidden="true" />}
          </button>
        ))
      }
    </MoreMenu>
  );
}
