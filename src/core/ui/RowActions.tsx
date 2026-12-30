import { useState, type MouseEvent, type SyntheticEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { MoreMenu } from './MoreMenu';

export interface RowAction {
  /** For one whose words change when it is pressed, as "Pin" and "Unpin": the button stays the same one
      then, and the keyboard stays on it. */
  id?: string;
  icon: LucideIcon;
  /** Two or three words, as shown next to the sign and in the menu. */
  label: string;
  /** What a screen reader hears: the action and which row it is for. */
  name: string;
  run: () => void;
  expanded?: boolean;
  danger?: boolean;
  /** Left out of the icons, because the row itself has a place to press for it. */
  menuOnly?: boolean;
}

/** About how wide a letter of a sign's name is. */
const LETTER = 7;

/**
 * What can be done with a row, as the last thing inside its `row-info`. With a mouse the signs appear
 * right behind the words of the row it points at, and the one under the mouse says its name. A touch
 * screen has no pointing, so there the same actions wait behind one button and open below the words.
 */
export function RowActions({ actions, label }: { actions: RowAction[]; label: string }) {
  const [tight, setTight] = useState(false);
  // A press here is for the button, not for the row around it.
  const stay = (event: MouseEvent) => event.stopPropagation();
  const signs = actions.filter((action) => !action.menuOnly);

  // At the edge of the page or a window the names stand above the signs instead of behind them. This listens
  // to "over", because "enter" does not come when a new page appears under a mouse that stands still.
  const measure = ({ currentTarget: box }: SyntheticEvent<HTMLElement>) => {
    const page = box.closest('.ws-stage-body, .leaf-body, .dialog');
    const edge = page ? page.getBoundingClientRect().left + page.clientWidth : window.innerWidth;
    const longest = Math.max(...signs.map(({ label: text }) => text.length)) * LETTER + LETTER;
    setTight(box.getBoundingClientRect().right + longest > edge);
  };

  return (
    <>
      <span className={`row-actions${tight ? ' is-tight' : ''}`} onClick={stay} onPointerOver={measure} onFocus={measure}>
        {signs.map(({ id, icon: Icon, label: text, name, run, expanded }) => (
          <button
            key={id ?? text}
            type="button"
            className="icon-btn"
            data-name={text}
            aria-label={name}
            aria-expanded={expanded}
            onClick={run}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        ))}
      </span>
      <span className="row-more" onClick={stay}>
        <MoreMenu label={label} within=".row-words">
          {(close, inPlace) =>
            actions.map(({ id, icon: Icon, label: text, run, danger }) => (
              <button
                key={id ?? text}
                type="button"
                className={inPlace ? 'word' : `menu-item${danger ? ' is-danger' : ''}`}
                onClick={() => {
                  close();
                  run();
                }}
              >
                {!inPlace && <Icon size={16} aria-hidden="true" />}
                <span>{text}</span>
              </button>
            ))
          }
        </MoreMenu>
      </span>
    </>
  );
}
