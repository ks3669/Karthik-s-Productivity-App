import { useEffect, useRef, useState } from 'react';
import { Timer, Trash2 } from 'lucide-react';
import { RowActions, type RowAction } from '../../../core/ui/RowActions';
import { Unfold } from '../../../core/ui/Unfold';
import type { SubReminder } from '../../../domain/reminders/types';
import type { StepWords } from '../hooks/useRowPart';
import { Rename } from './Rename';

interface SubReminderTreeProps {
  parentId: string;
  subReminders: SubReminder[];
  isComposerOpen: boolean;
  parentCompleted: boolean;
  onToggleSub: (parentId: string, subId: string) => void;
  onDeleteSub: (parentId: string, subId: string) => void;
  /** What is typed in the field for a new step. Closing the field adds it. */
  newStep: StepWords;
  onEditSub?: (parentId: string, subId: string, nextTitle: string) => void;
  onFocusSub?: (subTitle: string) => void;
  onCloseComposer: () => void;
}

/** The steps of a reminder, one small line each. */
export function SubReminderTree({
  parentId,
  subReminders,
  isComposerOpen,
  parentCompleted,
  onToggleSub,
  onDeleteSub,
  newStep,
  onEditSub,
  onFocusSub,
  onCloseComposer
}: SubReminderTreeProps) {
  const actionsFor = (sub: SubReminder): RowAction[] => [
    ...(!parentCompleted && !sub.completed && onFocusSub
      ? [
          {
            icon: Timer,
            label: 'Focus',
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
    <>
      {subReminders.length > 0 && (
        <div>
          {subReminders.map((sub) => (
            <div key={sub.id} className={`sub hover-row${sub.completed ? ' is-done' : ''}`}>
              <input
                type="checkbox"
                className="tick"
                checked={sub.completed}
                aria-label={`Toggle sub-reminder: ${sub.title}`}
                onChange={() => onToggleSub(parentId, sub.id)}
              />
              <div className="row-words">
                <Rename
                  words={sub.title}
                  label="Edit sub-reminder title"
                  max={120}
                  onSave={!parentCompleted && onEditSub ? (next) => onEditSub(parentId, sub.id, next) : undefined}
                />
                <span className="row-info">
                  <RowActions actions={actionsFor(sub)} label={`More for: ${sub.title}`} />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      <Unfold open={isComposerOpen && !parentCompleted} className="rem-under">
        <NewStep step={newStep} onClose={onCloseComposer} />
      </Unfold>
    </>
  );
}

/** One line to write a step. Closing it adds the step, and Escape empties it first. */
function NewStep({ step, onClose }: { step: StepWords; onClose: () => void }) {
  const [draft, setDraft] = useState(step.words);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);

  return (
    <form
      className="sub-composer"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.trim()) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // Somebody who types Japanese closes the list of signs with it, and goes on writing.
        if (event.nativeEvent.isComposing) event.stopPropagation();
        else step.write('');
      }}
    >
      <input
        ref={field}
        type="text"
        maxLength={120}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          step.write(event.target.value);
        }}
        placeholder="A smaller step"
        aria-label="New step"
        className="field"
      />
      <button type="submit" className="btn plain is-strong">
        Add
      </button>
    </form>
  );
}
