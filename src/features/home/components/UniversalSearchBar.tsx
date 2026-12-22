import { useContext, useState } from 'react';
import { BellRing, FileText, Search, Sparkles, X } from 'lucide-react';
import { setPendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import { HighlightedText } from '../../../core/search/HighlightedText';
import { useWorkspaceSearch } from '../../../core/search/useWorkspaceSearch';
import type { AppView } from '../../../core/theme/ThemeContext';

export function UniversalSearchBar({
  onNavigate
}: {
  onNavigate: (view: AppView) => void;
}) {
  const [query, setQuery] = useState('');
  const sharedWorkspace = useContext(SharedWorkspace);
  const hasQuery = query.trim().length > 0;
  const results = useWorkspaceSearch(query, 5);
  // Matching by meaning is opt-in, so only promise it once this device can do it.
  const smart = results.searchMode === 'hybrid';
  const totalCount = results.notes.length + results.reminders.length;

  return (
    <div className="universal-search-wrap" role="search" aria-label="Home search">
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
          placeholder={smart ? 'Search by meaning, e.g. "teeth checkup"' : 'Search notes & reminders...'}
          aria-label={smart ? 'Smart Search across notes and reminders' : 'Search notes and reminders'}
          className="universal-search-input"
        />
        {hasQuery ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="universal-search-clear"
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : (
          <span className="universal-search-hint hidden sm:inline-flex">
            {smart && <Sparkles size={11} aria-hidden="true" />}
            <span>{smart ? 'Smart Search' : 'Keyword search'}</span>
          </span>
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
                            const share = results.sharedById.get(note.id);
                            setQuery('');
                            if (share && sharedWorkspace) {
                              sharedWorkspace.openNote(share);
                              return;
                            }
                            setPendingHighlightTarget('notes', note.id);
                            onNavigate('notes');
                          }}
                          className="universal-result-btn"
                        >
                          <div className="flex items-center justify-between gap-2 w-full">
                            <span className="universal-result-title">
                              <HighlightedText text={note.title} terms={note.matchedTerms} />
                            </span>
                            {note.shared && (
                              <span className="home-review-pill">
                                Shared{note.sharedPeer ? ` · @${note.sharedPeer}` : ''}
                              </span>
                            )}
                          </div>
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
          {results.searchMode !== 'hybrid' && query.trim().length >= 3 && (
            <div className="mt-2 pt-2 border-t border-current/10 flex items-center justify-between gap-2 flex-wrap text-[0.72rem] opacity-75">
              <span>
                {results.searchMode === 'disabled'
                  ? 'Keyword search only · On-device smart search is off on this device.'
                  : 'Keyword search only · On-device smart model is not cached on this device yet.'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  onNavigate('reminder');
                }}
                className="underline font-semibold cursor-pointer opacity-90 hover:opacity-100"
              >
                {results.searchMode === 'disabled' ? 'Enable in Reminders' : 'Open Reminders'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
