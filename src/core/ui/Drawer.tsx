import { useId, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Unfold } from './Unfold';

interface DrawerProps {
  label: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/** A heading that opens: what is finished or deleted waits behind it, out of the way. */
export function Drawer({ label, count, open, onToggle, children }: DrawerProps) {
  const id = useId();
  return (
    <div className="drawer">
      <button type="button" className="btn btn-ghost" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <ChevronDown size={15} aria-hidden="true" />
        <span>{label}</span>
        {count !== undefined && <span className="count">{count}</span>}
      </button>
      <Unfold id={id} open={open}>
        {children}
      </Unfold>
    </div>
  );
}
