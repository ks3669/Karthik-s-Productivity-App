import { useState } from 'react';
import { Pencil, X } from 'lucide-react';
import { formatScheduleSummary } from '../../../domain/reminders/schedule';
import type { ReminderTag } from '../../../domain/reminders/types';
import './moments.css';

interface ImportedReminder {
  id: string;
  title: string;
  date: string | null;
  time: string | null;
  tag: ReminderTag;
  sourceSubject: string;
  reason: string;
}

interface ImportReviewProps {
  items: ImportedReminder[];
  onEdit: (id: string, patch: Partial<Pick<ImportedReminder, 'title' | 'date' | 'time' | 'tag'>>) => void;
  onAdd: (id: string) => void;
  onAddAll: () => void;
  onDismiss: (id: string) => void;
  onDismissAll: () => void;
}

/** Reminders an earlier version found in email. Nothing is added until the person says so. */
export function ImportReview({ items, onEdit, onAdd, onAddAll, onDismiss, onDismissAll }: ImportReviewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);

  return (
    <section className="card import-review" aria-label="From your email, to review">
      <div className="import-head">
        <h2 className="section-label notice-text">Earlier imports · {items.length} to review</h2>
        <button type="button" className="btn btn-ghost" onClick={onAddAll}>
          Approve all
        </button>
        <button type="button" className="btn btn-ghost" onClick={onDismissAll}>
          Dismiss all
        </button>
      </div>

      {items.map((item) =>
        editingId === item.id ? (
          <div key={item.id} className="import-row import-form">
            <input
              type="text"
              maxLength={120}
              value={item.title}
              aria-label="Edit extracted reminder title"
              onChange={(e) => onEdit(item.id, { title: e.target.value })}
              className="field"
            />
            <input
              type="date"
              aria-label="Edit extracted reminder date"
              value={item.date || ''}
              onChange={(e) => onEdit(item.id, { date: e.target.value || null })}
              className="field"
            />
            <input
              type="time"
              aria-label="Edit extracted reminder time"
              value={item.time || ''}
              onChange={(e) => onEdit(item.id, { time: e.target.value || null })}
              className="field"
            />
            <select
              aria-label="Edit extracted reminder tag"
              value={item.tag}
              onChange={(e) => onEdit(item.id, { tag: e.target.value as ReminderTag })}
              className="field"
            >
              <option value="General">General</option>
              <option value="Today">Today</option>
              <option value="Urgent">Urgent</option>
            </select>
            <button type="button" className="btn" onClick={() => setEditingId(null)}>
              Done
            </button>
          </div>
        ) : (
          <div key={item.id} className="import-row">
            <div className="notice-text">
              <div className="import-title">{item.title}</div>
              <div className="hint">
                {[
                  formatScheduleSummary({ date: item.date, time: item.time, repeat: 'none' }) || 'No date',
                  item.tag !== 'General' && item.tag,
                  item.sourceSubject && `Email: “${item.sourceSubject}”`,
                  item.reason
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <button type="button" className="btn" aria-label={`Approve reminder: ${item.title}`} onClick={() => onAdd(item.id)}>
              Add
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Edit extracted reminder: ${item.title}`}
              title="Change it before adding"
              onClick={() => setEditingId(item.id)}
            >
              <Pencil size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Dismiss extracted reminder: ${item.title}`}
              title="Dismiss"
              onClick={() => onDismiss(item.id)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )
      )}
    </section>
  );
}
