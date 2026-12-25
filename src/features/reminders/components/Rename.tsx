import { useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react';
import { pressable } from '../../../core/ui/pressable';

interface RenameProps {
  words: string;
  /** What a screen reader calls the field, for example "Edit reminder title". */
  label: string;
  /** More letters than this cannot be typed. */
  max: number;
  className?: string;
  /** What else the keyboard can do on these words, as in `aria-keyshortcuts`. */
  keys?: string;
  /** Left out when the words cannot be changed. */
  onSave?: (words: string) => void;
  /** A row that can be dragged holds still while somebody writes in it. */
  onEditing?: (editing: boolean) => void;
}

type Spot = { x: number; y: number } | null;

/** Words that can be changed where they stand. Nothing around them moves when that begins. */
export function Rename({ words, label, max, className = 'row-title', keys, onSave, onEditing }: RenameProps) {
  const [pressed, setPressed] = useState<{ at: Spot } | null>(null);
  const title = useRef<HTMLSpanElement>(null);
  const byKey = useRef(false);

  // After Enter or Escape the keyboard is on the words again and not at the top of the page.
  useEffect(() => {
    if (pressed || !byKey.current) return;
    byKey.current = false;
    title.current?.focus({ preventScroll: true });
  }, [pressed]);

  if (!onSave) return <span className={className}>{words}</span>;

  const begin = ({ nativeEvent: press }: SyntheticEvent<HTMLElement>) => {
    const isMouse = press instanceof MouseEvent && press.detail > 0;
    setPressed({ at: isMouse ? { x: press.clientX, y: press.clientY } : null });
    onEditing?.(true);
  };

  if (!pressed) {
    return (
      <span ref={title} className={className} aria-description={label} aria-keyshortcuts={keys} {...pressable(begin)}>
        {words}
      </span>
    );
  }
  return (
    <Field
      key="field"
      words={words}
      label={label}
      max={max}
      className={className}
      at={pressed.at}
      onDone={(next, withKey) => {
        byKey.current = withKey;
        setPressed(null);
        onEditing?.(false);
        if (next) onSave(next);
      }}
    />
  );
}

interface FieldProps {
  words: string;
  label: string;
  max: number;
  className: string;
  /** Where the mouse was pressed: the writing goes on there. */
  at: Spot;
  onDone: (next: string | null, withKey: boolean) => void;
}

function Field({ words, label, max, className, at, onDone }: FieldProps) {
  const field = useRef<HTMLSpanElement>(null);
  const ended = useRef(false);
  // Drawn once. From then on they belong to the person who types, also if the title is changed elsewhere.
  const [first] = useState(words);

  useLayoutEffect(() => {
    const box = field.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    const chosen = window.getSelection();
    const place = at && document.caretPositionFromPoint?.(at.x, at.y);
    if (place && box.contains(place.offsetNode)) {
      chosen?.collapse(place.offsetNode, place.offset);
    } else {
      chosen?.selectAllChildren(box);
      chosen?.collapseToEnd();
    }

    // What would be too long is cut, as a normal field does it.
    const limit = (event: InputEvent) => {
      if (!event.inputType.startsWith('insert') || event.isComposing) return;
      const more = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
      const room = max - (box.textContent ?? '').length + String(window.getSelection() ?? '').length;
      if (more.length <= room) return;
      event.preventDefault();
      if (room > 0) document.execCommand('insertText', false, more.replace(/\s+/g, ' ').slice(0, room));
    };
    box.addEventListener('beforeinput', limit);
    return () => box.removeEventListener('beforeinput', limit);
  }, [at, max]);

  const end = (keep: boolean, withKey = false) => {
    if (ended.current) return;
    ended.current = true;
    const next = (field.current?.textContent ?? '').replace(/\s+/g, ' ').trim();
    onDone(keep && next && next !== first ? next : null, withKey);
  };

  return (
    <span
      ref={field}
      role="textbox"
      aria-label={label}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      className={`${className} is-edited`}
      onBlur={() => end(true)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        end(event.key === 'Enter', true);
      }}
    >
      {first}
    </span>
  );
}
