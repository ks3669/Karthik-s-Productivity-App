import type { TrashNotice } from '../storage/trashSync';
import { Notice } from './Notice';

interface TrashNoticeBannerProps {
  notice: TrashNotice | null;
  pending?: boolean;
  onDismiss: () => void;
  onForceDelete?: (id: string) => void;
}

/** Says in the Recycle Bin when an item could not be deleted, for example because another device changed it. */
export function TrashNoticeBanner({
  notice,
  pending = false,
  onDismiss,
  onForceDelete
}: TrashNoticeBannerProps) {
  if (!notice) return null;

  return (
    <Notice
      error={notice.type === 'error'}
      onClose={onDismiss}
      closeLabel="Dismiss notice"
      actions={
        notice.canForceDelete &&
        onForceDelete && (
          <>
            <button
              type="button"
              className="btn btn-danger"
              disabled={pending}
              onClick={() => onForceDelete(notice.itemId)}
            >
              {pending ? 'Deleting…' : 'Delete everywhere'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={onDismiss}>
              Keep it
            </button>
          </>
        )
      }
    >
      {notice.message}
    </Notice>
  );
}
