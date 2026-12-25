import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { closeHint } from './closeHint';

interface NoticeProps {
  children: ReactNode;
  /** Buttons that answer what the line says. */
  actions?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  error?: boolean;
  /** Only the words, without a tint. For what stands right under something else, like an offer. */
  bare?: boolean;
  className?: string;
  /** `status` is read out when it appears, `alert` at once. A `region` stays until it is dealt with. */
  role?: 'status' | 'alert' | 'region' | 'note';
  label?: string;
  id?: string;
}

/** One quiet line that tells or offers something, with its answers on the right. */
export function Notice({
  children,
  actions,
  onClose,
  closeLabel = 'Dismiss',
  error = false,
  bare = false,
  className = '',
  role = 'status',
  label,
  id
}: NoticeProps) {
  return (
    <div className={`notice${error ? ' is-error' : ''}${bare ? ' is-bare' : ''} ${className}`} role={role} aria-label={label} id={id}>
      <div className="notice-text">{children}</div>
      {(actions || onClose) && (
        <div className="notice-actions">
          {actions}
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label={closeLabel} data-tooltip={closeHint(closeLabel)}>
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
