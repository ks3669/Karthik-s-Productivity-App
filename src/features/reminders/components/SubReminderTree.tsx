import { useEffect, useRef, useState } from 'react';
import { Timer, Trash2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { SubReminder } from '../../../domain/reminders/types';
import { RowActions, type RowAction } from '../../../core/ui/RowActions';

interface SubReminderTreeProps {
  parentId: string;
  subReminders: SubReminder[];
  isComposerOpen: boolean;
  parentCompleted: boolean;
  onToggleSub: (parentId: string, subId: string) => void;
  onDeleteSub: (parentId: string, subId: string) => void;
  onAddSub: (parentId: string, title: string) => void;
  onEditSub?: (parentId: string, subId: string, nextTitle: string) => void;
  onFocusSub?: (subTitle: string) => void;
  onCloseComposer: () => void;
}

/** The steps of a reminder, one plain row each. */
export function SubReminderTree({
  parentId,
  subReminders,
  isComposerOpen,
  parentCompleted,
  onToggleSub,
  onDeleteSub,
  onAddSub,
  onEditSub,
  onFocusSub,
  onCloseComposer
}: SubReminderTreeProps) {
  const [subDraft, setSubDraft] = useState('');
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const editRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isComposerOpen) {
      inputRef.current?.focus();
    } else {
      setSubDraft('');
    }
  }, [isComposerOpen]);

  useEffect(() => {
    if (editingSubId) {
      editRef.current?.focus();
      editRef.current?.select();
    }
  }, [editingSubId]);

  if (subReminders.length === 0 && !isComposerOpen) {
    return null;
  }

  const commitSubEdit = (subId: string) => {
    const clean = editingDraft.trim();
    if (clean && onEditSub) {
      onEditSub(parentId, subId, clean);
    }
    setEditingSubId(null);
  };

  const actionsFor = (sub: SubReminder): RowAction[] => [
    ...(!parentCompleted && !sub.completed && onFocusSub
      ? [
          {
            icon: Timer,
            label: 'Open in Focus Timer',
            name: `Focus on sub-reminder: ${sub.title}`,
            run: () => onFocusSub(sub.title)
          }
        ]
      : []),
    {
      icon: Trash2,
      label: 'Delete',
      name: `Delete sub-reminder: ${sub.title}`,
      run: () => onDeleteSub(parentId, sub.id),
      danger: true
    }
  ];

  return (
    <div className="sub-tree">
      <AnimatePresence initial={false}>
        {subReminders.map((sub) => (
          <m.div
            key={sub.id}
            layout
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className={`sub-item hover-row${sub.completed ? ' completed' : ''}`}
          >
            <input
              type="checkbox"
              className="tick rem-check"
              checked={sub.completed}
              aria-label={`Toggle sub-reminder: ${sub.title}`}
              onChange={() => onToggleSub(parentId, sub.id)}
            />

            {editingSubId === sub.id ? (
              <input
                ref={editRef}
                type="text"
                maxLength={120}
                value={editingDraft}
                onChange={(e) => setEditingDraft(e.target.value)}
                onBlur={() => commitSubEdit(sub.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitSubEdit(sub.id);
                  } else if (e.key === 'Escape') {
                    setEditingSubId(null);
                  }
                }}
                aria-label="Edit sub-reminder title"
                className="rem-title rem-edit"
              />
            ) : !parentCompleted && onEditSub ? (
              <button
                type="button"
                aria-description="Edit step"
                onClick={() => {
                  setEditingSubId(sub.id);
                  setEditingDraft(sub.title);
                }}
                className="rem-title"
              >
                {sub.title}
              </button>
            ) : (
              <span className="rem-title">{sub.title}</span>
            )}

            <RowActions actions={actionsFor(sub)} label={`More for: ${sub.title}`} />
          </m.div>
        ))}
      </AnimatePresence>

      {isComposerOpen && !parentCompleted && (
        <form
          className="sub-composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (!subDraft.trim()) return;
            onAddSub(parentId, subDraft);
            setSubDraft('');
            onCloseComposer();
          }}
        >
          <input
            ref={inputRef}
            type="text"
            maxLength={120}
            value={subDraft}
            onChange={(e) => setSubDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onCloseComposer();
              }
            }}
            placeholder="A smaller step"
            aria-label="New step"
            className="field"
          />
          <button type="submit" className="btn">
            Add
          </button>
        </form>
      )}
    </div>
  );
}
