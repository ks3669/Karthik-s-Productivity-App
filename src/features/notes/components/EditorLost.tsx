import { Notice } from '../../../core/ui/Notice';
import { loadEditor, useEditorFile } from '../hooks/useEditorFile';

/** One quiet line when the editor could not be loaded. It says what still works, and asks for it again. */
export function EditorLost({ children }: { children: string }) {
  const { isLost, isComing } = useEditorFile();
  if (!isLost) return null;
  return (
    <Notice
      className="editor-lost"
      actions={
        <button type="button" className="btn" aria-disabled={isComing} onClick={() => void loadEditor()}>
          {isComing ? 'Trying…' : 'Try again'}
        </button>
      }
    >
      The editor did not arrive. {children}
    </Notice>
  );
}
