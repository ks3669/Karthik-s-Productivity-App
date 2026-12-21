import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BellRing, CheckSquare } from 'lucide-react';
import {
  extractUncheckedChecklistTasks,
  setPendingHighlightTarget,
  syncNoteChecklistToReminders,
  toggleLinkedReminderById
} from '../../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import type { ReminderItem } from '../../../domain/reminders/types';
import { formatScheduleSummary } from '../../../domain/reminders/schedule';

interface LinkedRemindersStripProps {
  noteId: string;
  noteTitle: string;
  noteHtml: string;
  onOpenReminders?: () => void;
}

export function LinkedRemindersStrip({
  noteId,
  noteTitle,
  noteHtml,
  onOpenReminders
}: LinkedRemindersStripProps) {
  const [linked, setLinked] = useState<ReminderItem[]>([]);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const loadLinked = () => {
      localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []).then((all) => {
        if (!mounted || !Array.isArray(all)) return;
        setLinked(all.filter((r) => r.sourceNoteId === noteId));
      });
    };
    loadLinked();
    window.addEventListener('playground:reminders-updated', loadLinked);
    window.addEventListener('playground:storage-scope-changed', loadLinked);
    return () => {
      mounted = false;
      window.removeEventListener('playground:reminders-updated', loadLinked);
      window.removeEventListener('playground:storage-scope-changed', loadLinked);
    };
  }, [noteId]);

  const uncheckedChecklist = useMemo(
    () => extractUncheckedChecklistTasks(noteHtml),
    [noteHtml]
  );

  if (linked.length === 0 && uncheckedChecklist.length === 0) {
    return null;
  }

  const handleSyncChecklist = async () => {
    const res = await syncNoteChecklistToReminders(noteId, noteTitle, noteHtml);
    if (res.added > 0) {
      setSyncNotice(`Synced ${res.added} checklist ${res.added === 1 ? 'task' : 'tasks'}`);
    } else if (res.total > 0) {
      setSyncNotice('All checklist items are already in Reminders');
    }
    window.setTimeout(() => setSyncNotice(null), 3500);
  };

  return (
    <div className="note-linked-reminders-strip" aria-label="Linked reminders">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[0.76rem] font-bold">
          <BellRing size={13} aria-hidden="true" />
          <span>
            Linked Reminders{linked.length > 0 ? ` (${linked.length})` : ''}
          </span>
          {syncNotice && (
            <span className="text-[0.72rem] font-semibold opacity-80">
              &middot; {syncNotice}
            </span>
          )}
        </div>

        {uncheckedChecklist.length > 0 && (
          <button
            type="button"
            onClick={() => void handleSyncChecklist()}
            className="doc-tool-btn inline-flex items-center gap-1 text-[0.73rem]"
            title="Turn unchecked checklist items into scheduled Reminders ($0 local)"
          >
            <CheckSquare size={12} aria-hidden="true" />
            <span>Sync Checklist ({uncheckedChecklist.length})</span>
          </button>
        )}
      </div>

      {linked.length > 0 && (
        <div className="note-linked-list">
          {linked.map((rem) => {
            const sched = formatScheduleSummary(rem.schedule);
            return (
              <div
                key={rem.id}
                className={`note-linked-chip${rem.completed ? ' is-done' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={rem.completed}
                  onChange={() => void toggleLinkedReminderById(rem.id)}
                  aria-label={`Toggle linked reminder: ${rem.title}`}
                  className="rem-check note-linked-check"
                />
                <span className="note-linked-title">{rem.title}</span>
                {sched && <span className="note-linked-sched">{sched}</span>}
                {onOpenReminders && (
                  <button
                    type="button"
                    onClick={() => {
                      setPendingHighlightTarget('reminder', rem.id);
                      onOpenReminders();
                    }}
                    title="Open in Reminders"
                    aria-label={`Open reminder: ${rem.title}`}
                    className="note-linked-jump"
                  >
                    <ArrowRight size={11} aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
