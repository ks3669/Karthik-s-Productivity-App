import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { getActiveUserScopeId } from '../../core/storage/scope';

/**
 * Words in a small field that are saved when somebody is done with it: with Enter, when they go on to something else,
 * when the row or the page goes away, and in the last moment before the vault locks. What is saved elsewhere meanwhile
 * shows up, but never over their own words. `save` gives false when it could not be saved.
 */
export function useDraft(saved: string, save: (words: string) => Promise<boolean>, { canBeEmpty = false } = {}) {
  const [draft, setDraft] = useState<{ words: string; isDone: boolean } | null>(null);
  const [owner] = useState(getActiveUserScopeId);
  // Leaving a field and leaving the page can come together, so what was typed is taken only once.
  const waiting = useRef<string | null>(null);

  // Their words stay in the field until they are saved. After that the field shows what is saved again.
  const [before, setBefore] = useState(saved);
  if (saved !== before) {
    setBefore(saved);
    if (draft?.isDone) setDraft(null);
  }

  const done = () => {
    const words = waiting.current?.trim() ?? null;
    waiting.current = null;
    if (words === null) return;
    // Another person may be signed in by now. These words are not for their data.
    const isNew = words !== saved && (words !== '' || canBeEmpty) && getActiveUserScopeId() === owner;
    setDraft(isNew ? { words, isDone: true } : null);
    if (!isNew) return;
    void save(words).then((isSaved) => {
      if (isSaved || waiting.current !== null) return;
      // The words stay in the field, and leaving it again tries again.
      waiting.current = words;
      setDraft({ words, isDone: false });
    });
  };
  const atEnd = useEffectEvent(done);
  useEffect(() => {
    // The page goes away only after the vault has locked, and then nothing can be saved any more.
    const onLock = () => atEnd();
    window.addEventListener('playground:before-vault-lock', onLock);
    return () => {
      window.removeEventListener('playground:before-vault-lock', onLock);
      atEnd();
    };
  }, []);

  const change = (words: string) => {
    waiting.current = words;
    setDraft({ words, isDone: false });
  };
  return { value: draft?.words ?? saved, change, done };
}
