import { useState, useEffect, useRef } from 'react';

// Large touch tablets need explicit navigation even in landscape orientation.
const drawerQuery = '(max-width: 959px), (hover: none), (pointer: coarse)';
const key = 'workspace.sidebar.mode';
/** From this width the open sidebar leaves the page all the room it uses. */
const ROOMY = 1280;
type Mode = 'auto' | 'pinned' | 'hidden';
export function useSidebar() {
  const [mode, setMode] = useState<Mode>(() => {
    try {
      const stored = localStorage.getItem(key);
      if (stored === 'auto' || stored === 'pinned' || stored === 'hidden') return stored;
    } catch {
      /* Private browsing. */
    }
    return window.innerWidth >= ROOMY ? 'pinned' : 'auto';
  });
  const [opened, setOpen] = useState(false);
  const [compact, setCompact] = useState(
    () => window.matchMedia?.(drawerQuery).matches ?? false,
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const pinned = !compact && mode === 'pinned';
  /** Puts it away again. The keyboard goes back to the button that opened it. */
  function close() {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function choose(value: Mode) {
    setMode(value);
    setOpen(false);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Session only. */
    }
    if (value === 'hidden') requestAnimationFrame(() => trigger.current?.focus());
  }
  useEffect(() => {
    const media = window.matchMedia?.(drawerQuery);
    if (!media) return;
    const resized = () => {
      setCompact(media.matches);
      setOpen(false);
    };
    media.addEventListener('change', resized);
    return () => media.removeEventListener('change', resized);
  }, []);
  useEffect(() => {
    if (!opened) return;
    panel.current?.querySelector('button')?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close();
    }
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [opened]);
  return { mode, choose, opened, setOpen, close, compact, pinned, trigger, panel };
}
