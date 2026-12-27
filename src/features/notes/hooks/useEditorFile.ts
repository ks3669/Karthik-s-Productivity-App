import { useEffect, useSyncExternalStore } from 'react';
import { askAgain } from '../../../core/utils/askAgain';

interface EditorFile {
  /** Null while it is on its way. */
  file: typeof import('../components/NoteEditing') | null;
  /** It was asked for several times and did not arrive. */
  isLost: boolean;
  isComing: boolean;
}

let now: EditorFile = { file: null, isLost: false, isComing: false };
const listeners = new Set<() => void>();

function set(next: Partial<EditorFile>) {
  now = { ...now, ...next };
  for (const tell of listeners) tell();
}

/**
 * The editor is larger than the rest of this page, and the list does not need it. So it is a file of its own, which
 * is asked for once and then stays. This never fails: `useEditorFile` says when it did not arrive.
 */
export async function loadEditor(): Promise<void> {
  if (now.file || now.isComing) return;
  set({ isComing: true });
  await askAgain(() => import('../components/NoteEditing')).then(
    (file) => set({ file, isLost: false, isComing: false }),
    () => set({ isLost: true, isComing: false })
  );
}

const follow = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};

export const useEditorFile = (): EditorFile => useSyncExternalStore(follow, () => now);

/** Starts to load it as soon as the page is drawn, and again when the connection is back. */
export function useLoadEditor() {
  useEffect(() => {
    const load = () => void loadEditor();
    load();
    window.addEventListener('online', load);
    return () => window.removeEventListener('online', load);
  }, []);
}
