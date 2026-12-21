import { useState, useEffect, useRef } from 'react';

const key = 'workspace.sidebar.mode';
type Mode = 'auto' | 'pinned' | 'hidden';
export function useSidebar() {
  const [mode, setMode] = useState<Mode>(() => {
    try {
      const stored = localStorage.getItem(key);
      if (stored === 'auto' || stored === 'pinned' || stored === 'hidden') return stored;
    } catch {
      /* Private browsing. */
    }
    return 'auto';
  });
  const [opened, setOpen] = useState(false);
  const [compact, setCompact] = useState(
    () => window.matchMedia?.('(max-width:959px)').matches ?? false,
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const pinned = !compact && mode === 'pinned';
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
    const media = window.matchMedia?.('(max-width:959px)');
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
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setOpen(false);
        requestAnimationFrame(() => trigger.current?.focus());
      }
    }
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [opened]);
  return { mode, choose, opened, setOpen, compact, pinned, trigger, panel };
}
