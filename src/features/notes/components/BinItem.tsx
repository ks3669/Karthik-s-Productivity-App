import { Trash2 } from 'lucide-react';

export interface Bin {
  /** How many notes wait in it. */
  count: number;
  open: () => void;
}

/** The way to the Recycle Bin in a menu. The one below the list is far away when there are many notes. */
export function BinItem({ bin, close }: { bin: Bin; close: () => void }) {
  return (
    <button
      type="button"
      className="menu-item"
      onClick={() => {
        close();
        bin.open();
      }}
    >
      <Trash2 size={16} aria-hidden="true" />
      <span>Recycle Bin</span>
      {bin.count > 0 && <span className="menu-end">{bin.count}</span>}
    </button>
  );
}
