import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import type { Line, Person } from './api';
import { moveCursor } from './document';

interface Props {
  lines: Line[];
  people?: Person[];
  patch?: (number | string)[];
  value: string;
  onChange: (text: string) => void;
  onCompose: (active: boolean) => void;
}

// Native textarea for selection, clipboard, mobile keyboards and undo.
// Only the translucent backgrounds are painted by the non-interactive mirror.
export function DocumentEditor({ lines, people, patch, value, onChange, onCompose }: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
  const previous = useRef(value);
  const selection = useRef<[number, number]>([0, 0]);
  useLayoutEffect(() => {
    const field = input.current!;
    const old = previous.current;
    previous.current = value;
    if (old === value || document.activeElement !== field) return;
    const start = moveCursor(old, value, selection.current[0]);
    const end = Math.max(start, moveCursor(old, value, selection.current[1]));
    selection.current = [start, end];
    field.setSelectionRange(start, end);
  }, [value]);
  // A field that goes in the middle of a word does not say that the word has ended.
  const finishComposition = useEffectEvent(() => onCompose(false));
  useEffect(() => () => finishComposition(), []);
  return (
    <div className="paper-editor">
      <div className="paper-mirror" aria-hidden="true">
        {value.split('\n').map((body, index) => {
          const source = patch?.[index];
          const line = typeof source === 'number' ? lines[source - 1] : undefined;
          const mine = !line || line.mine;
          const writer = mine ? -1 : people?.findIndex(({ key }) => key === line.by) ?? -1;
          return <div key={index}><span className={mine ? 'mine' : 'theirs' + (writer < 0 ? '' : ' hue-' + writer % 4)}>{body || ' '}</span></div>;
        })}
      </div>
      <textarea
        ref={input}
        autoFocus
        aria-label="Shared note text"
        aria-describedby="paper-hint"
        value={value}
        onCompositionStart={() => onCompose(true)}
        onCompositionEnd={() => onCompose(false)}
        onSelect={({ currentTarget }) => {
          selection.current = [currentTarget.selectionStart, currentTarget.selectionEnd];
        }}
        onChange={({ currentTarget }) => {
          previous.current = currentTarget.value;
          selection.current = [currentTarget.selectionStart, currentTarget.selectionEnd];
          onChange(currentTarget.value);
        }}
      />
    </div>
  );
}
