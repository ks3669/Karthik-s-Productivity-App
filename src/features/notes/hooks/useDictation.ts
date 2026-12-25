import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import { useSpeechToText } from '../../../core/voice/useSpeechToText';
import { cleanSpokenNoteText } from '../../../core/voice/voiceCleaner';
import { asSpoken } from '../diary/useRecordedNotes';
import { markdownToTipTapHtml } from '../utils/noteImporter';

/** The line with the words that are heard covers this much of the page at its bottom, also in two lines. */
const HEARD = 76;

/** Writes what somebody says into the note, where the cursor is. It listens only while they write. */
export function useDictation(editor: Editor | null, isWriting: boolean) {
  const voice = useSpeechToText({
    continuous: true,
    onFinal: (spoken) => {
      const cleaned = cleanSpokenNoteText(spoken);
      if (!editor || editor.isDestroyed || !cleaned) return;
      const write = asSpoken((words) => editor.chain().focus().insertContent(words).scrollIntoView().run());
      if (cleaned.includes('\n')) return write(markdownToTipTapHtml(cleaned));
      const { $from } = editor.state.selection;
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
      write(`${/\S$/.test(before) ? ' ' : ''}${cleaned}`);
    }
  });

  const { listening, stop, clearError } = voice;
  // The cursor stays above that line, or the new words would be written behind it.
  useEffect(() => {
    if (!editor || !listening) return;
    const above = { top: 5, right: 5, bottom: HEARD, left: 5 };
    editor.view.setProps({ scrollMargin: above, scrollThreshold: above });
    editor.commands.scrollIntoView();
    return () => {
      if (!editor.isDestroyed) editor.view.setProps({ scrollMargin: 5, scrollThreshold: 0 });
    };
  }, [editor, listening]);

  useEffect(() => {
    if (isWriting) return;
    stop();
    clearError();
  }, [isWriting, stop, clearError]);

  return voice;
}
