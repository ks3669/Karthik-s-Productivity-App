import { useEffect, useId, useRef, useState } from 'react';
import { Mail, Pencil, X } from 'lucide-react';
import { RowActions } from '../../../core/ui/RowActions';
import { SettlingList } from '../../../core/ui/SettlingList';
import { Unfold } from '../../../core/ui/Unfold';
import { inSentence, scheduleWords } from '../../../domain/reminders/inWords';
import { addedWords } from '../../../domain/reminders/saidWords';
import type { ReminderSchedule, ReminderTag } from '../../../domain/reminders/types';
import { useSeenWhenOpen } from '../hooks/useSeenWhenOpen';
import './finds.css';

interface ImportedReminder {
  id: string;
  title: string;
  date: string | null;
  time: string | null;
  tag: ReminderTag;
  sourceSubject: string;
  reason: string;
}

type Change = Partial<Pick<ImportedReminder, 'title' | 'date' | 'time' | 'tag'>>;

interface ImportReviewProps {
  items: ImportedReminder[];
  now: Date;
  /** Says it in the quiet line at the bottom. */
  say: (words: string) => void;
  onEdit: (id: string, change: Change) => void;
  onAdd: (id: string) => Promise<void>;
  onAddAll: () => Promise<void>;
  onDismiss: (id: string) => Promise<void>;
  onDismissAll: () => Promise<void>;
}

const scheduleOf = ({ date, time }: ImportedReminder): ReminderSchedule => ({ date, time, repeat: 'none' });
const hasTitle = ({ title }: ImportedReminder) => title.trim() !== '';
const nameOf = ({ title }: ImportedReminder) => title.trim() || 'No title';

/** A second press this soon was meant for the one that just left, and not for the one in its place. */
const SETTLE_MS = 350;

/** Reminders an earlier version found in email. Nothing is added until the person says so. */
export function ImportReview({ items, now, say, onEdit, onAdd, onAddAll, onDismiss, onDismissAll }: ImportReviewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const isAnswering = useRef(false);

  /** One answer after the other, because each of them saves the whole list of finds. */
  const answer = async (words: string, save: () => Promise<void>) => {
    if (isAnswering.current) return;
    isAnswering.current = true;
    say(words);
    try {
      await save();
    } catch {
      say('That could not be saved');
    }
    window.setTimeout(() => {
      isAnswering.current = false;
    }, SETTLE_MS);
  };

  const add = (item: ImportedReminder) => {
    const { id, title, tag } = item;
    const added = { id, title, tag, schedule: scheduleOf(item), completed: false, subReminders: [] };
    void answer(hasTitle(item) ? addedWords(added, now) : 'It had no title, so nothing was added', () => onAdd(id));
  };
  const addAll = () => {
    const count = items.filter(hasTitle).length;
    void answer(count === items.length ? `Added all ${count}` : `Added ${count} of ${items.length}`, onAddAll);
  };

  return (
    <section className="finds" aria-label="From your email, to review">
      <div className="grp">
        <h2>From your email</h2>
        <span>Found earlier, {items.length} to review</span>
        {items.length > 1 && (
          <div className="words">
            <button type="button" className="word" onClick={addAll}>
              Add all
            </button>
            <button
              type="button"
              className="word"
              onClick={() => void answer(`Dismissed all ${items.length}`, onDismissAll)}
            >
              Dismiss all
            </button>
          </div>
        )}
      </div>
      <SettlingList order={items.map(({ id }) => id).join()} role="list">
        {items.map((item) => (
          <Find
            key={item.id}
            item={item}
            now={now}
            isEditing={editingId === item.id}
            onEditing={(isEditing) => setEditingId(isEditing ? item.id : null)}
            onEdit={(change) => onEdit(item.id, change)}
            onAdd={() => add(item)}
            onDismiss={() => void answer(`Dismissed: ${nameOf(item)}`, () => onDismiss(item.id))}
          />
        ))}
      </SettlingList>
    </section>
  );
}

interface FindProps {
  item: ImportedReminder;
  now: Date;
  isEditing: boolean;
  onEditing: (isEditing: boolean) => void;
  onEdit: (change: Change) => void;
  onAdd: () => void;
  onDismiss: () => void;
}

function Find({ item, now, isEditing, onEditing, onEdit, onAdd, onDismiss }: FindProps) {
  const row = useRef<HTMLDivElement>(null);
  useSeenWhenOpen(row, isEditing);
  const whyId = useId();
  const { tag, sourceSubject, reason } = item;
  const title = nameOf(item);
  const why = [sourceSubject && `“${sourceSubject}”`, reason].filter(Boolean).join(' · ');

  return (
    <div ref={row} className="row" role="listitem" tabIndex={-1}>
      <div className="row-line hover-row">
        <Mail className="finds-sign" size={16} aria-hidden="true" />
        <div className="row-words">
          <span className="row-title">{title}</span>{' '}
          <span className="row-info">
            <span className="row-when">{inSentence(scheduleWords(scheduleOf(item), now)) || 'any day'}</span>
            {tag !== 'General' && (
              <span className="tag">
                <i className="dot" data-kind={tag} aria-hidden="true" />
                {tag}
              </span>
            )}
            <span className="finds-do">
              <button
                type="button"
                className="btn plain is-strong"
                aria-label={`Add reminder: ${title}`}
                aria-describedby={why ? whyId : undefined}
                onClick={onAdd}
              >
                Add
              </button>
              <RowActions
                label={`More for: ${title}`}
                actions={[
                  {
                    icon: Pencil,
                    label: 'Change it',
                    name: `Change it before adding: ${title}`,
                    run: () => onEditing(!isEditing),
                    expanded: isEditing
                  },
                  { icon: X, label: 'Dismiss', name: `Dismiss: ${title}`, run: onDismiss }
                ]}
              />
            </span>
          </span>
          {why && (
            <p id={whyId} className="hint">
              {why}
            </p>
          )}
        </div>
      </div>
      <Unfold open={isEditing} className="rem-under">
        <Fields item={item} onEdit={onEdit} onDone={() => onEditing(false)} />
      </Unfold>
    </div>
  );
}

/** Every letter counts at once, and the line above shows it. So "Done" only closes the fields. */
function Fields({ item, onEdit, onDone }: Pick<FindProps, 'item' | 'onEdit'> & { onDone: () => void }) {
  const first = useRef<HTMLInputElement>(null);
  // What is written stays, also while the letter before is still being saved. So all of it is passed on each time.
  const [written, setWritten] = useState<Required<Change>>({ title: item.title, date: item.date, time: item.time, tag: item.tag });
  const write = (change: Change) => {
    const next = { ...written, ...change };
    setWritten(next);
    onEdit(next);
  };
  // With a finger it is left alone, or the letters would come up on the screen and cover the rest.
  useEffect(() => {
    if (!window.matchMedia?.('(pointer: coarse)').matches) first.current?.focus({ preventScroll: true });
  }, []);

  return (
    <form
      className="finds-form"
      aria-label="Change it before adding"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onDone();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onDone();
      }}
      onFocus={(event) => {
        // From the month to the day inside a date is no way in from outside. Remembered as one, the
        // keyboard would go back to that part of the field when it closes, and be lost.
        if (event.relatedTarget && !document.contains(event.relatedTarget)) event.stopPropagation();
      }}
    >
      <input
        ref={first}
        type="text"
        maxLength={120}
        value={written.title}
        aria-label="Title"
        onChange={(event) => write({ title: event.target.value })}
        className="field"
      />
      <input
        type="date"
        value={written.date || ''}
        aria-label="Date"
        onChange={(event) => write({ date: event.target.value || null })}
        className="field"
      />
      <input
        type="time"
        value={written.time || ''}
        aria-label="Time"
        onChange={(event) => write({ time: event.target.value || null })}
        className="field"
      />
      <select
        value={written.tag}
        aria-label="Tag"
        onChange={(event) => write({ tag: event.target.value as ReminderTag })}
        className="field"
      >
        <option value="General">General</option>
        <option value="Today">Today</option>
        <option value="Urgent">Urgent</option>
      </select>
      <button type="submit" className="btn">
        Done
      </button>
    </form>
  );
}
