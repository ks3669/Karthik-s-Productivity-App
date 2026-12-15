import { AlertTriangle, Info, X } from 'lucide-react';
import type { TrashNotice } from '../storage/trashSync';

interface TrashNoticeBannerProps {
  notice: TrashNotice | null;
  pending?: boolean;
  onDismiss: () => void;
  onForceDelete?: (id: string) => void;
}

/**
 * Displays conflict or DB-sync status inside Recycle Bin panels without
 * disrupting the rest of the workspace.
 */
export function TrashNoticeBanner({
  notice,
  pending = false,
  onDismiss,
  onForceDelete
}: TrashNoticeBannerProps) {
  if (!notice) return null;

  const isError = notice.type === 'error';
  const isWarning = notice.type === 'warning';
  const toneClasses = isError
    ? 'bg-red-500/15 border-red-400/50 text-red-100'
    : isWarning
      ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
      : 'bg-sky-500/15 border-sky-400/45 text-sky-100';

  return (
    <div
      role="status"
      className={`mb-4 rounded-[12px] border px-3.5 py-2.5 text-[0.84rem] flex items-start justify-between gap-3 ${toneClasses}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        {isError || isWarning ? (
          <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <Info size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <p className="m-0 font-semibold leading-snug">{notice.message}</p>
          {notice.canForceDelete && onForceDelete && (
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={pending}
                onClick={onDismiss}
                className="px-2.5 py-1 rounded-md text-[0.76rem] font-semibold bg-white/10 hover:bg-white/20 transition cursor-pointer"
              >
                Keep Restored
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => onForceDelete(notice.itemId)}
                className="rem-danger-btn rem-danger-btn-sm"
              >
                {pending ? 'Deleting…' : 'Delete Everywhere'}
              </button>
            </div>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notice"
        className="opacity-75 hover:opacity-100 p-0.5 cursor-pointer"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
