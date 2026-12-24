import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import { useSpeechToText } from '../../../core/voice/useSpeechToText';
import { cleanSpokenNoteText } from '../../../core/voice/voiceCleaner';
import { markdownToTipTapHtml } from '../utils/noteImporter';

/** Writes what somebody says into the note, where the cursor is. It listens only while they write. */
export function useDictation(editor: Editor | null, isWriting: boolean) {
  const voice = useSpeechToText({
    continuous: true,
    onFinal: (spoken) => {
      const cleaned = cleanSpokenNoteText(spoken);
      if (!editor || editor.isDestroyed || !cleaned) return;
      if (cleaned.includes('\n')) {
        editor.chain().focus().insertContent(markdownToTipTapHtml(cleaned)).run();
        return;
      }
      const { $from } = editor.state.selection;
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
      editor.chain().focus().insertContent(`${/\S$/.test(before) ? ' ' : ''}${cleaned}`).run();
    }
  });

  const { stop, clearError } = voice;
  useEffect(() => {
    if (isWriting) return;
    stop();
    clearError();
  }, [isWriting, stop, clearError]);

  return voice;
}
