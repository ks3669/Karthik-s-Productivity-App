import { useEffect, useRef, useState } from 'react';
import { Timer } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { SubReminder } from '../../../domain/reminders/types';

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

  return (
    <div className="sub-tree">
      <AnimatePresence initial={false}>
        {subReminders.map((sub) => {
          const isEditing = editingSubId === sub.id;
          return (
            <m.div
              key={sub.id}
              layout
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.15 }}
              className={`sub-item${sub.completed ? ' completed' : ''}`}
            >
              <input
                type="checkbox"
                className="rem-check sub-check"
                checked={sub.completed}
                aria-label={`Toggle sub-reminder: ${sub.title}`}
                onChange={() => onToggleSub(parentId, sub.id)}
              />

              {isEditing ? (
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
                  className="sub-inline-edit-input"
                />
              ) : (
                <span
                  title={!parentCompleted && onEditSub ? 'Edit item' : undefined}
                  onClick={() => {
                    if (!parentCompleted && onEditSub) {
                      setEditingSubId(sub.id);
                      setEditingDraft(sub.title);
                    }
                  }}
                  className={`sub-title flex-1 text-[0.88rem] font-medium text-[#16445b] break-words${
                    !parentCompleted && onEditSub ? ' cursor-text' : ''
                  }`}
                >
                  {sub.title}
                </span>
              )}

              {!parentCompleted && !sub.completed && onFocusSub && (
                <button
                  type="button"
                  title="Open in Focus Timer"
                  aria-label={`Focus on sub-reminder: ${sub.title}`}
                  onClick={() => onFocusSub(sub.title)}
                  className="rem-del-btn opacity-65 hover:opacity-100"
                >
                  <Timer size={12} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="rem-del-btn"
                aria-label={`Delete sub-reminder: ${sub.title}`}
                onClick={() => onDeleteSub(parentId, sub.id)}
              >
                &times;
              </button>
            </m.div>
          );
        })}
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
            placeholder="Add linked sub-reminder..."
            className="sub-input flex-1 border-none bg-transparent text-[0.86rem] outline-none p-1 text-[#06344b]"
          />
          <button type="submit" className="rem-mini-btn">
            Add
          </button>
        </form>
      )}
    </div>
  );
}
