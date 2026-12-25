import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface UnfoldProps {
  open: boolean;
  className?: string;
  id?: string;
  children: ReactNode;
}

/**
 * Opens a part of the page right where it belongs, and what is below makes room. What is closed is
 * not there at all, so nobody can reach it with the keyboard, and a long list costs nothing.
 */
export function Unfold({ open, className = '', id, children }: UnfoldProps) {
  const box = useRef<HTMLDivElement>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  // It stays until it has closed, or it would be gone before anything has moved.
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);

  // The keyboard goes back to where it came from, usually the button that opened this.
  useLayoutEffect(() => {
    if (!open && box.current?.contains(document.activeElement)) cameFrom.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (open || !drawn) return;
    const moving = box.current?.getAnimations?.() ?? [];
    if (!moving.length) return setDrawn(false);
    let opened = false;
    void Promise.allSettled(moving.map((movement) => movement.finished)).then(() => {
      if (!opened) setDrawn(false);
    });
    return () => {
      opened = true;
    };
  }, [open, drawn]);

  return (
    <div
      ref={box}
      id={id}
      className={`unfold${open ? ' is-on' : ''} ${className}`}
      inert={!open}
      onFocus={(event) => {
        const from = event.relatedTarget;
        if (!(from instanceof HTMLElement) || event.currentTarget.contains(from)) return;
        // A date field names a part of itself, like its month. That is no way in, and nobody can go back to it.
        if (document.contains(from)) cameFrom.current = from;
      }}
    >
      <div>{drawn && children}</div>
    </div>
  );
}
