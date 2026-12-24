import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { theWord, type Word } from './useSay';
import './said.css';

const LEAVING_MS = 260;
/** Long enough to read it, and to reach for a button if there is one. */
const stays = ({ undo, also }: Word) => (also ? 9000 : undo ? 5200 : 2600);

/** Typing has an undo of its own. */
const isTyping = (place: Element | null) =>
  place instanceof HTMLElement && (place.isContentEditable || place.matches('input:not([type=checkbox], [type=radio]), textarea, select'));

/**
 * The quiet line at the bottom. It says what happened and how to take it back, never asks, and goes
 * by itself. It waits as long as the mouse or the keyboard is on it.
 *
 * The frame has one, and `Dialog` brings one along. A window of another kind needs its own as well: put
 * `<Said />` last in it. The one of the page lies behind an open window and cannot be pressed there.
 */
export function Said() {
  const own = useRef({}).current;
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => theWord.addLine(own, Boolean(place.current?.closest('dialog, [role="dialog"]'))), [own]);
  const said = useSyncExternalStore(theWord.listen, theWord.now);
  const word = said?.line === own ? said : null;
  // Which word is held or on its way out. A new one is neither, from its first moment.
  const [heldId, setHeldId] = useState(0);
  const [leavingId, setLeavingId] = useState(0);
  const line = useRef<HTMLDivElement>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  const held = word?.id === heldId;
  const leaving = word?.id === leavingId;

  useEffect(() => {
    if (!word || held) return;
    const timer = window.setTimeout(leaving ? theWord.clear : () => setLeavingId(word.id), leaving ? LEAVING_MS : stays(word));
    return () => window.clearTimeout(timer);
  }, [word, held, leaving]);

  const press = (run: () => void) => {
    if (line.current?.contains(document.activeElement)) cameFrom.current?.focus({ preventScroll: true });
    theWord.clear();
    run();
  };

  const undo = leaving ? undefined : word?.undo;
  useEffect(() => {
    if (!undo) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'z' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      if (event.defaultPrevented || isTyping(document.activeElement)) return;
      event.preventDefault();
      theWord.clear();
      undo();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [undo]);

  // F6 is the key for the next part of a window. It takes the keyboard here from anywhere, however long
  // the list between is, and a second press takes it back. With nothing to press it stays the browser's.
  const offers = !leaving && Boolean(word?.undo || word?.also);
  useEffect(() => {
    if (!offers) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F6' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      // Somebody who types Japanese changes the letters with it.
      if (event.defaultPrevented || event.isComposing) return;
      const inFront = [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].at(-1);
      if (inFront && !inFront.contains(line.current)) return;
      event.preventDefault();
      if (event.repeat) return;
      const here = document.activeElement;
      if (!line.current?.contains(here)) {
        cameFrom.current = null;
        line.current?.querySelector('button')?.focus();
      } else if (cameFrom.current?.isConnected) cameFrom.current.focus({ preventScroll: true });
      else if (here instanceof HTMLElement) here.blur();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [offers]);

  return (
    // Always there, so a screen reader notices when words come in.
    <div ref={place} role="status" className="said-place">
      {word && (
        <div
          key={word.id}
          ref={line}
          className={`said${word.also ? ' has-more' : ''}${leaving ? ' is-leaving' : ''}`}
          inert={leaving}
          onPointerEnter={(event) => event.pointerType === 'mouse' && setHeldId(word.id)}
          onPointerLeave={(event) => {
            if (!event.currentTarget.contains(document.activeElement)) setHeldId(0);
          }}
          onFocus={(event) => {
            const from = event.relatedTarget;
            if (from instanceof HTMLElement && !event.currentTarget.contains(from)) cameFrom.current = from;
            setHeldId(word.id);
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(':hover')) setHeldId(0);
          }}
        >
          <span className="said-words">{word.words}</span>
          {word.also && (
            <button type="button" className="btn plain is-strong said-more" onClick={() => press(word.also!.run)}>
              {word.also.label}
            </button>
          )}
          {word.undo && (
            <button type="button" className="btn plain is-strong" onClick={() => press(word.undo!)}>
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
