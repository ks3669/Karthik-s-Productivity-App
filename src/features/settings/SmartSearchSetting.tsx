import { Search } from 'lucide-react';
import { useServerSearch } from '../../core/search/useServerSearch';

/** Turns smart search on our own server on or off. Not shown to accounts that cannot use it. */
export function SmartSearchSetting() {
  const { state, choose, retry } = useServerSearch();
  if (state === 'none' || state === 'checking') return null;
  const failed = state === 'failed';
  const on = state === 'on' || state === 'resting';
  return (
    <div className="settings-row">
      <div className="flex items-center gap-2">
        <Search size={15} className="shrink-0" aria-hidden="true" />
        <div>
          <div className="text-[0.85rem] font-bold">Smart Search</div>
          <div className="text-[0.76rem] opacity-75">
            {failed
              ? 'We could not reach the server, so your choice may not be saved.'
              : 'Finds what you mean. For this, our own server reads your notes, reminders and searches. ' +
                'No AI company sees them. Turning it off deletes what our server made for search.'}
          </div>
        </div>
      </div>
      {failed ? (
        <button type="button" onClick={retry} className="doc-tool-btn">Try again</button>
      ) : (
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Smart Search"
          onClick={() => void choose(!on)}
          className="doc-tool-btn"
        >
          {on ? 'On' : 'Off'}
        </button>
      )}
    </div>
  );
}
