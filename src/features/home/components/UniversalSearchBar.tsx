import { useContext, useState } from 'react';
import { Search, Sparkles, X } from 'lucide-react';
import { setPendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import { HighlightedText } from '../../../core/search/HighlightedText';
import { SMART_SEARCH_SIZE, SmartSearchStatus } from '../../../core/search/SmartSearchStatus';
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
  const { phase } = results;
  const canEnable = phase.kind === 'off' || phase.kind === 'unfinished' || phase.kind === 'error';
  const badge = phase.kind === 'downloading'
    ? `Downloading ${phase.percent}%`
    : phase.kind === 'starting' ? 'Starting…' : smart ? 'Smart search' : 'Keyword search';
  const totalCount = results.notes.length + results.reminders.length;

  return (
    <div className="home-search" role="search" aria-label="Home search">
      <div className="field-box">
        <Search size={17} className="universal-search-icon" aria-hidden="true" />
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
          placeholder={smart ? 'Search by meaning, e.g. "teeth checkup"' : 'Search notes and reminders'}
          aria-label={smart ? 'Smart search across notes and reminders' : 'Search notes and reminders'}
          className="universal-search-input"
        />
        {hasQuery ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            title="Clear search"
            className="icon-btn"
          >
            <X size={16} aria-hidden="true" />
          </button>
        ) : canEnable ? (
          <button
            type="button"
            onClick={results.enableSmartSearch}
            title={phase.kind === 'error'
              ? undefined
              : `Find notes by meaning, privately on this device (${SMART_SEARCH_SIZE})`}
            className="btn btn-ghost universal-search-hint hidden sm:inline-flex"
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>{phase.kind === 'error' ? 'Retry smart search' : 'Turn on smart search'}</span>
          </button>
        ) : (
          <span className="universal-search-hint hidden sm:inline-flex">
            {smart && <Sparkles size={13} aria-hidden="true" />}
            <span>{badge}</span>
          </span>
        )}
      </div>

      {hasQuery && (
        <div className="universal-search-results" role="region" aria-label="Search results">
          {totalCount === 0 ? (
            <div className="empty">
              {phase.kind === 'looking' ? 'Nothing yet for' : 'No matching notes or reminders for'} &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <div className="universal-search-columns">
              <div className="universal-search-group">
                <div className="section-label">Reminders ({results.reminders.length})</div>
                {results.reminders.length === 0 ? (
                  <div className="hint">No matching reminders</div>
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
                          <span className={`universal-result-title${rem.completed ? ' is-done' : ''}`}>
                            <HighlightedText text={rem.title} terms={rem.matchedTerms} />
                          </span>
                          {(rem.subMatch || rem.scheduleLabel || rem.tag !== 'General') && (
                            <span className="universal-result-sub">
                              {rem.subMatch && (
                                <HighlightedText text={rem.subMatch} terms={rem.matchedTerms} />
                              )}
                              {rem.subMatch && rem.scheduleLabel ? ' · ' : ''}
                              {rem.scheduleLabel}
                              {rem.tag !== 'General' &&
                                `${rem.subMatch || rem.scheduleLabel ? ' · ' : ''}${rem.tag}`}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="universal-search-group">
                <div className="section-label">Notes ({results.notes.length})</div>
                {results.notes.length === 0 ? (
                  <div className="hint">No matching notes</div>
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
                            if (note.privateOriginal && sharedWorkspace?.openOriginal) {
                              sharedWorkspace.openOriginal(note.id);
                              return;
                            }
                            setPendingHighlightTarget('notes', note.id);
                            onNavigate('notes');
                          }}
                          className="universal-result-btn"
                        >
                          <span className="universal-result-title">
                            <HighlightedText text={note.title} terms={note.matchedTerms} />
                          </span>
                          {note.shared && (
                            <span className="universal-result-sub">
                              Shared{note.sharedPeer ? ` · @${note.sharedPeer}` : ''}
                            </span>
                          )}
                          {note.privateOriginal && (
                            <span className="universal-result-sub" title="Only you can see this version">
                              Private original
                            </span>
                          )}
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
          {query.trim().length >= 3 && (
            <SmartSearchStatus
              phase={results.phase} onEnable={results.enableSmartSearch} onDecline={results.declineSmartSearch}
            />
          )}
        </div>
      )}
    </div>
  );
}
