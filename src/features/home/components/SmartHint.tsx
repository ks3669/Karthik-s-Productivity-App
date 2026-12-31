import { SMART_SEARCH_SIZE } from '../../../core/search/SmartSearchStatus';
import type { SmartSearchPhase } from '../../../core/search/smartSearchPhase';
import { Ai, Stars } from '../../../core/ui/Ai';

/** At the end of the empty line: how well it can search, or the offer to make it better. Not on phones. */
export function SmartHint({ phase, smart, onEnable }: { phase: SmartSearchPhase; smart: boolean; onEnable: () => void }) {
  if (phase.kind === 'off' || phase.kind === 'unfinished' || phase.kind === 'error') {
    return (
      <button
        type="button"
        className="ai universal-search-hint"
        title={phase.kind === 'error' ? undefined : `Find notes by meaning, privately on this device (${SMART_SEARCH_SIZE})`}
        onClick={onEnable}
      >
        <Stars />
        <span>{phase.kind === 'error' ? 'Retry smart search' : 'Turn on smart search'}</span>
      </button>
    );
  }
  // Said only when it is known, so that nothing changes under the eyes while the page opens.
  if (phase.kind === 'checking') return null;
  return (
    <span className="universal-search-hint">
      {phase.kind === 'downloading' ? (
        `Downloading ${phase.percent}%`
      ) : phase.kind === 'starting' ? (
        'Starting…'
      ) : smart ? (
        <Ai>Smart search</Ai>
      ) : (
        'Keyword search'
      )}
    </span>
  );
}
