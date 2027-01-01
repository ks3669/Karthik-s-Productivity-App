import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Category } from '../../domain/finance/types';
import { FAMILIES, KindDot } from './colours';

/** All kinds with their dots, those of one colour side by side. The menu of the browser cannot show a dot. */
export function KindChoice({ id, value, onChange }: { id: string; value: Category | undefined; onChange: (next: Category) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    const outside = ({ target }: Event) => !wrap.current?.contains(target as Node) && setOpen(false);
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);
  return (
    <div ref={wrap} className="finance-kind">
      <button id={id} type="button" className="field" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        {value ? <><KindDot category={value} />{value}</> : 'Choose one'}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="finance-kind-list" role="listbox" aria-label="Category">
          {FAMILIES.map(([hue, kinds]) => (
            <div key={hue} role="group">
              {kinds.map((one) => (
                <div key={one} role="option" tabIndex={-1} aria-selected={one === value} onClick={() => { setOpen(false); onChange(one); }}>
                  <KindDot category={one} />{one}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
