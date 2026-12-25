import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';

const HeaderSlot = createContext<HTMLElement | null>(null);
/** The app frame passes the empty space in its top bar. Pages fill it with `PageHeader`. */
export const HeaderSlotProvider = HeaderSlot.Provider;

interface PageHeaderProps {
  title?: ReactNode;
  /** A step up inside the page: where it leads, for example "Notes". */
  back?: { label: string; onClick: () => void };
  /** The page's own actions, on the right. */
  children?: ReactNode;
}

/** A page's name and its actions, shown in the one bar at the top. */
export function PageHeader({ title, back, children }: PageHeaderProps) {
  const slot = useContext(HeaderSlot);
  const bar = (
    <div className="page-bar">
      <div className="page-bar-start">
        {back && (
          <button
            type="button"
            className="btn btn-ghost page-back"
            aria-label={`Back to ${back.label}`}
            onClick={back.onClick}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            <span>{back.label}</span>
          </button>
        )}
        {title && <h1 className="page-title">{title}</h1>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
  return slot ? createPortal(bar, slot) : bar;
}
