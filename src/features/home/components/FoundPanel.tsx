import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FileText, Plus } from 'lucide-react';
import { HighlightedText } from '../../../core/search/HighlightedText';
import { WORKSPACE_SERVICE_ICONS } from '../../../core/theme/workspaceServices';
import { Ai } from '../../../core/ui/Ai';
import { needsDone, type FoundLine } from '../foundLines';

const ICONS = { reminder: WORKSPACE_SERVICE_ICONS.reminder, note: WORKSPACE_SERVICE_ICONS.notes, add: Plus, write: FileText };

/**
 * What falls open below the white line. When it closes it keeps its last lines until it has faded away,
 * and for a moment it still catches a second press, which would land on the page below.
 */
export function FoundPanel({ open, words, children }: { open: boolean; words: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState<ReactNode>(null);
  const [wasOpen, setWasOpen] = useState(open);
  const latest = useRef(children);
  if (open !== wasOpen) {
    setWasOpen(open);
    setLast(open ? null : latest.current);
  }
  useEffect(() => {
    if (open) latest.current = children;
  });
  // Other words have other lines, and Enter does the first one. So that one has to be in sight again.
  useEffect(() => {
    if (words && box.current) box.current.scrollTop = 0;
  }, [words]);

  useEffect(() => {
    if (open || !last) return;
    let opened = false;
    const fading = box.current?.getAnimations?.() ?? [];
    void Promise.allSettled(fading.map((one) => one.finished)).then(() => {
      if (!opened) setLast(null);
    });
    return () => {
      opened = true;
    };
  }, [open, last]);

  return (
    <div
      ref={box}
      className={`panel universal-search-results${open ? ' is-on' : ''}`}
      role="region"
      aria-label="Search results"
      // The keyboard stays in the line, also in browsers where a pressed button does not get it.
      onMouseDown={(event) => event.preventDefault()}
    >
      {open ? children : last}
    </div>
  );
}

interface FoundButtonProps {
  line: FoundLine;
  isActive: boolean;
  onPick: () => void;
  onRun: () => void;
}

export function FoundButton({ line, isActive, onPick, onRun }: FoundButtonProps) {
  const Icon = ICONS[line.kind];
  return (
    <button
      type="button"
      className={`hit universal-result-btn${isActive ? ' is-active' : ''}`}
      onClick={onRun}
      // A finger only moves the list. That chooses nothing.
      onPointerMove={({ pointerType }) => pointerType === 'mouse' && onPick()}
      onFocus={onPick}
    >
      <Icon size={17} aria-hidden="true" />
      <span>
        <span className="found-line">
          <span className={`found-title${line.isDone ? ' is-done' : ''}`}>
            <HighlightedText text={line.title} terms={line.terms} />
          </span>
          {line.side && (
            <small title={line.sideHint}>
              {needsDone(line) && <span className="sr-only">Done, </span>}
              {line.side}
            </small>
          )}
          {line.related && (
            <small>
              <Ai>{line.related}</Ai>
            </small>
          )}
        </span>
        {line.below && (
          <small className="found-below">
            <HighlightedText text={line.below} terms={line.terms} />
          </small>
        )}
      </span>
    </button>
  );
}
