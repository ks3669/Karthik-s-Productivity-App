import type { ReactNode } from 'react';
import { Dialog } from './Dialog';
import './recycleBin.css';

interface DeleteConfirmModalProps {
  kind: 'note' | 'reminder';
  /** What is about to be deleted, so the person can check it is the right one. */
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmModal({ kind, children, onCancel, onConfirm }: DeleteConfirmModalProps) {
  return (
    <Dialog title={`Delete this ${kind}?`} onClose={onCancel}>
      <p className="dialog-text">It goes to your Recycle Bin. You can put it back from there.</p>
      <div className="dialog-preview">{children}</div>
      <div className="dialog-actions">
        <button type="button" className="btn btn-lg" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-lg btn-danger" onClick={onConfirm}>
          Delete
        </button>
      </div>
    </Dialog>
  );
}
