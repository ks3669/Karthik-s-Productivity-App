import type { ModelLoadState } from '../ml/embeddings';

/** Can this device match by meaning? `checking` covers the moment before we know. */
export type WorkspaceSearchMode = 'checking' | 'hybrid' | 'disabled' | 'not-cached';

/** Progress of reading notes and reminders for the current search session. */
export interface SemanticProgress {
  status: 'idle' | 'reading' | 'ready' | 'failed';
  done: number;
  total: number;
}

export type SmartSearchPhase =
  | { kind: 'checking' | 'off' | 'unfinished' | 'starting' | 'error' | 'ready' }
  | { kind: 'downloading'; percent: number }
  | { kind: 'reading'; done: number; total: number };

/** One plain answer to "what is smart search doing?", shared by every search surface. */
export function smartSearchPhase(
  mode: WorkspaceSearchMode,
  model: ModelLoadState,
  progress: SemanticProgress
): SmartSearchPhase {
  if (mode === 'hybrid') {
    // A usable model also reports "downloading" while it opens from this device's cache.
    if (progress.status === 'failed') return { kind: model.status === 'downloading' ? 'starting' : 'error' };
    if (progress.status === 'reading') return { kind: 'reading', done: progress.done, total: progress.total };
    return { kind: 'ready' };
  }
  if (model.status === 'downloading') {
    return model.progress >= 99 ? { kind: 'starting' } : { kind: 'downloading', percent: model.progress };
  }
  if (model.status === 'error') return { kind: 'error' };
  if (mode === 'checking') return { kind: 'checking' };
  return { kind: mode === 'disabled' ? 'off' : 'unfinished' };
}
