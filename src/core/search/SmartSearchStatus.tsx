import type { SmartSearchPhase } from './smartSearchPhase';

export const SMART_SEARCH_SIZE = 'about 26 MB, one time';

function describe(phase: SmartSearchPhase): { text: string; detail?: string; action?: string } | null {
  switch (phase.kind) {
    case 'off':
      return {
        text: `Matching exact words only. Smart search finds related ideas, privately on this device (${SMART_SEARCH_SIZE}).`,
        action: 'Turn on smart search'
      };
    case 'unfinished':
      return {
        text: `Matching exact words only. Smart search needs to finish setting up on this device (up to ${SMART_SEARCH_SIZE}).`,
        action: 'Finish setup'
      };
    case 'downloading':
      return { text: 'Downloading smart search…', detail: `${phase.percent}%` };
    case 'starting':
      return { text: 'Starting smart search…' };
    case 'reading':
      return {
        text: 'Still reading your notes. More results may appear.',
        // Long notes are read in pieces, so a count would not match the number of notes.
        detail: phase.total > 0 ? `${Math.floor((phase.done / phase.total) * 100)}%` : undefined
      };
    case 'error':
      return { text: 'Smart search had a problem. Exact word search still works.', action: 'Try again' };
    default:
      return null;
  }
}

/** Footer under search results. Renders nothing once smart search is ready. */
export function SmartSearchStatus({
  phase,
  onEnable
}: {
  phase: SmartSearchPhase;
  onEnable: () => void;
}) {
  const info = describe(phase);
  if (!info) return null;
  return (
    <div className="notice smart-search-status">
      <span>
        <span role="status">{info.text}</span>
        {/* Kept out of the live region so screen readers don't announce every step. */}
        {info.detail && <span className="tabular-nums"> {info.detail}</span>}
      </span>
      {info.action && (
        <button type="button" onClick={onEnable} className="link-btn smart-search-status-btn">
          {info.action}
        </button>
      )}
    </div>
  );
}
