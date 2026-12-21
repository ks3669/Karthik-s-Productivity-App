import { useEffect, useMemo, useState } from 'react';
import { BellRing, FileText, Search, X } from 'lucide-react';
import { setPendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { HighlightedText } from '../../../core/search/HighlightedText';
import { createWorkspaceSearch } from '../../../core/search/searchEngine';
import {
  loadWorkspaceSearchData,
  readInitialWorkspaceSearchDataSync
} from '../../../core/search/workspaceSearchData';
import type { AppView } from '../../../core/theme/ThemeContext';
import type { NoteItem } from '../../../domain/notes/types';
import type { ReminderItem } from '../../../domain/reminders/types';

export function UniversalSearchBar({
  onNavigate
}: {
  onNavigate: (view: AppView) => void;
}) {
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<NoteItem[]>(() => readInitialWorkspaceSearchDataSync().notes);
  const [reminders, setReminders] = useState<ReminderItem[]>(
    () => readInitialWorkspaceSearchDataSync().reminders
  );

  useEffect(() => {
    let mounted = true;
    const loadAll = () => {
      void loadWorkspaceSearchData().then(({ notes: nextNotes, reminders: nextReminders }) => {
        if (!mounted) return;
        setNotes(nextNotes);
        setReminders(nextReminders);
      });
    };

    loadAll();
    window.addEventListener('playground:notes-updated', loadAll);
    window.addEventListener('playground:reminders-updated', loadAll);
    window.addEventListener('playground:storage-scope-changed', loadAll);
    return () => {
      mounted = false;
      window.removeEventListener('playground:notes-updated', loadAll);
      window.removeEventListener('playground:reminders-updated', loadAll);
      window.removeEventListener('playground:storage-scope-changed', loadAll);
    };
  }, []);

  const hasQuery = query.trim().length > 0;
  const search = useMemo(
    () => hasQuery ? createWorkspaceSearch(notes, reminders) : null,
    [hasQuery, notes, reminders]
  );
  const results = useMemo(
    () => search?.(query, 5) ?? { notes: [], reminders: [] },
    [query, search]
  );
  const totalCount = results.notes.length + results.reminders.length;

  return (
    <div className="universal-search-wrap" role="search" aria-label="Universal Home search">
      <div className="universal-search-input-row">
        <Search size={16} className="universal-search-icon" aria-hidden="true" />
        <input
          type="text"
          role="searchbox"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setQuery('');
            }
          }}
          placeholder="Search both notes & reminders..."
          aria-label="Universal search across notes and reminders"
          className="universal-search-input"
        />
        {hasQuery ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear universal search"
            className="universal-search-clear"
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : (
          <span className="universal-search-hint hidden sm:inline">Notes &amp; Reminders</span>
        )}
      </div>

      {hasQuery && (
        <div className="universal-search-results" role="region" aria-label="Search results">
          {totalCount === 0 ? (
            <div className="universal-search-empty">
              No matching notes or reminders for &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <div className="universal-search-columns">
              <div className="universal-search-group">
                <div className="universal-search-group-head">
                  <BellRing size={12} aria-hidden="true" />
                  <span>Reminders ({results.reminders.length})</span>
                </div>
                {results.reminders.length === 0 ? (
                  <div className="universal-search-group-empty">No matching reminders</div>
                ) : (
                  <ul className="universal-search-list">
                    {results.reminders.map((rem) => (
                      <li key={rem.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingHighlightTarget('reminder', rem.id);
                            setQuery('');
                            onNavigate('reminder');
                          }}
                          className="universal-result-btn"
                        >
                          <div className="flex items-center justify-between gap-2 w-full">
                            <span
                              className={`universal-result-title${rem.completed ? ' line-through opacity-60' : ''}`}
                            >
                              <HighlightedText text={rem.title} terms={rem.matchedTerms} />
                            </span>
                            {rem.tag !== 'General' && (
                              <span className="rem-tag" data-tag={rem.tag}>
                                {rem.tag}
                              </span>
                            )}
                          </div>
                          {(rem.subMatch || rem.scheduleLabel) && (
                            <span className="universal-result-sub">
                              {rem.subMatch && (
                                <HighlightedText text={rem.subMatch} terms={rem.matchedTerms} />
                              )}
                              {rem.subMatch && rem.scheduleLabel ? ' · ' : ''}
                              {rem.scheduleLabel}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="universal-search-group">
                <div className="universal-search-group-head">
                  <FileText size={12} aria-hidden="true" />
                  <span>Notes ({results.notes.length})</span>
                </div>
                {results.notes.length === 0 ? (
                  <div className="universal-search-group-empty">No matching notes</div>
                ) : (
                  <ul className="universal-search-list">
                    {results.notes.map((note) => (
                      <li key={note.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingHighlightTarget('notes', note.id);
                            setQuery('');
                            onNavigate('notes');
                          }}
                          className="universal-result-btn"
                        >
                          <span className="universal-result-title">
                            <HighlightedText text={note.title} terms={note.matchedTerms} />
                          </span>
                          {note.excerpt && (
                            <span className="universal-result-sub">
                              <HighlightedText text={note.excerpt} terms={note.matchedTerms} />
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
