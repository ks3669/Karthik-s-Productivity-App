import type { ModelLoadState } from '../ml/embeddings';
import type { ServerSearchState } from './serverSearch';

/** Can this device match by meaning? `checking` covers the moment before we know. */
export type WorkspaceSearchMode = 'checking' | 'hybrid' | 'disabled' | 'not-cached';

/** Progress of reading notes and reminders for the current search session. `looking` waits for a slow answer. */
export interface SemanticProgress {
  status: 'idle' | 'reading' | 'ready' | 'looking' | 'failed';
  done: number;
  total: number;
}

export type SmartSearchPhase =
  | { kind: 'checking' | 'ask' | 'off' | 'unfinished' | 'starting' | 'looking' | 'resting' | 'error' | 'ready' }
  | { kind: 'downloading'; percent: number }
  | { kind: 'reading'; done: number; total: number };

/**
 * One plain answer to "what is smart search doing?", shared by every search surface.
 * `server` tells where our own server stands. Without it, the model on this device does the work.
 */
export function smartSearchPhase(
  mode: WorkspaceSearchMode,
  model: ModelLoadState,
  progress: SemanticProgress,
  server: ServerSearchState = 'none'
): SmartSearchPhase {
  if (server === 'ask') return { kind: 'ask' };
  if (server === 'on' || mode === 'hybrid') {
    // A usable model also reports "downloading" while it opens from this device's cache.
    const opening = server !== 'on' && model.status === 'downloading';
    if (progress.status === 'failed') return { kind: opening ? 'starting' : 'error' };
    if (progress.status === 'reading') return { kind: 'reading', done: progress.done, total: progress.total };
    return { kind: progress.status === 'looking' ? 'looking' : 'ready' };
  }
  if (server === 'checking' || server === 'resting') return { kind: server };
  if (server === 'failed') return { kind: 'error' };
  if (model.status === 'downloading') {
    return model.progress >= 99 ? { kind: 'starting' } : { kind: 'downloading', percent: model.progress };
  }
  if (model.status === 'error') return { kind: 'error' };
  if (mode === 'checking') return { kind: 'checking' };
  return { kind: mode === 'disabled' ? 'off' : 'unfinished' };
}
