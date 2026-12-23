import type { MouseEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { MoreMenu } from './MoreMenu';

export interface RowAction {
  icon: LucideIcon;
  /** Two or three words, as shown in the menu. */
  label: string;
  /** What a screen reader hears: the action and which row it is for. */
  name: string;
  run: () => void;
  expanded?: boolean;
  danger?: boolean;
  /** Left out of the icons, because the row itself has a place to press for it. */
  menuOnly?: boolean;
}

/**
 * What can be done with a row, as the last thing inside a `hover-row`. With a mouse the icons
 * appear on the row it points at. A touch screen has no pointing, so there the same actions wait
 * behind one button.
 */
export function RowActions({ actions, label }: { actions: RowAction[]; label: string }) {
  // A press here is for the button, not for the row around it.
  const stay = (event: MouseEvent) => event.stopPropagation();
  return (
    <>
      <div className="row-actions" onClick={stay}>
        {actions.filter((action) => !action.menuOnly).map(({ icon: Icon, label: text, name, run, expanded }) => (
          <button
            key={text}
            type="button"
            className="icon-btn"
            title={text}
            aria-label={name}
            aria-expanded={expanded}
            onClick={run}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="row-more" onClick={stay}>
        <MoreMenu label={label}>
          {(close) =>
            actions.map(({ icon: Icon, label: text, run, danger }) => (
              <button
                key={text}
                type="button"
                className={`menu-item${danger ? ' is-danger' : ''}`}
                onClick={() => {
                  close();
                  run();
                }}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{text}</span>
              </button>
            ))
          }
        </MoreMenu>
      </div>
    </>
  );
}
